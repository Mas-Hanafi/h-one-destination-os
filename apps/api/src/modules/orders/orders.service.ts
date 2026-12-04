import { BadRequestException, Injectable, Optional, UnauthorizedException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  insertOfflineOrderIdempotentPg,
  loadOrderSnapshotByOrderIdPg,
  persistOnlineOrderPg,
  updateOnlineOrderSnapshotPg,
} from '@hone/database';
import {
  DEMO_THEME_PARK_IDS,
  exportSptpdCsv,
  type CompactEntitlementTuple,
  type OrderQuoteResult,
  type SptpdLedgerRow,
} from '@hone/domain';
import {
  DokuPaymentAdapter,
  DokuSnapAdapter,
  ResendEmailAdapter,
  type HoneInvoiceData,
} from '@hone/integrations';
import { generateEd25519KeyPair, signQrTicketEd25519 } from '../../common/crypto.ts';
import { DatabaseService } from '../../common/database.service.ts';
import { AdmissionService } from '../admission/admission.service.ts';
import { AuditService } from '../audit/audit.service.ts';
import { CapacityService, type CapacityPaymentMethod } from '../capacity/capacity.service.ts';
import { CatalogService } from '../catalog/catalog.service.ts';

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'PAID'
  | 'OVERBOOKED_REVIEW'
  | 'CANCELLED'
  | 'REFUNDED'
  | 'VOIDED';

export interface IssuedTicketRecord {
  id: string;
  orderId: string;
  ticketCode: string;
  ticketMode: 'INDIVIDUAL' | 'GROUP_MASTER';
  validDate: string;
  signingKeyId: string;
  qrTokenSigned: string;
  entitlements: Array<{
    attractionCode: string;
    maxUses: number;
    usedCount: number;
    antiPassbackMinutes: number;
  }>;
}

export interface LedgerEntryRecord {
  id: string;
  orderId: string;
  costCenterId: string | null;
  entryType: string;
  amountMinor: number;
  businessDate: string;
}

export interface EmailDeliveryStatus {
  provider: 'RESEND' | 'NONE';
  status: 'SENT' | 'SKIPPED' | 'FAILED';
  to?: string;
  messageId?: string;
  reason?: string;
}

export interface OrderRecord {
  id: string;
  organizationId: string;
  destinationId: string;
  orderNumber: string;
  invoiceNumber: string;
  channel: 'ONLINE_STOREFRONT' | 'POS_WALKIN' | 'B2B_GROUP';
  visitDate: string;
  createdAtIso: string;
  paymentMethod: CapacityPaymentMethod;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  status: OrderStatus;
  quote: OrderQuoteResult;
  holdId: string;
  idempotencyKey: string;
  itemsInput: Array<{
    productId: string;
    quantity: number;
    groupModeOverride?: 'GROUP_MASTER' | 'INDIVIDUAL';
  }>;
  tickets: IssuedTicketRecord[];
  ledgerEntries: LedgerEntryRecord[];
  dokuCheckoutUrl?: string;
  dokuExpiresAtIso?: string;
  dokuMode?: 'LIVE_SANDBOX' | 'LIVE_PRODUCTION' | 'LOCAL_SIMULATION';
  dokuNotice?: string;
  emailDelivery?: EmailDeliveryStatus;
}

export interface PosQrisSessionRecord {
  invoiceNumber: string;
  referenceNo: string;
  amountMinor: number;
  qrContent: string;
  expiresAtIso: string;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'EXPIRED';
  provider: 'DOKU_SNAP' | 'DOKU_CHECKOUT_QRIS' | 'LOCAL_SIMULATION';
  dokuMode: 'LIVE_SANDBOX' | 'LIVE_PRODUCTION' | 'LOCAL_SIMULATION';
  notice?: string;
}

@Injectable()
export class OrdersService {
  private readonly orders = new Map<string, OrderRecord>();
  private readonly idempotencyIndex = new Map<string, string>(); // `${orgId}:${idemKey}` -> orderId
  private readonly syncedOfflineOrders = new Set<string>();
  private readonly invoiceRouting = new Map<string, { organizationId: string; orderId: string }>();
  private readonly posQrisSessions = new Map<string, PosQrisSessionRecord>();
  private readonly serverSigningKey = generateEd25519KeyPair();

  constructor(
    private readonly catalogService: CatalogService,
    private readonly capacityService: CapacityService,
    private readonly auditService: AuditService,
    @Optional() private readonly admissionService?: AdmissionService,
    @Optional() private readonly databaseService?: DatabaseService,
  ) {
    // Auto-register server Ed25519 public key into AdmissionService for seamless online->gate scan
    if (this.admissionService) {
      this.admissionService.registerVenueSigningKey({
        organizationId: DEMO_THEME_PARK_IDS.organizationId,
        destinationId: DEMO_THEME_PARK_IDS.destinationId,
        keyId: this.serverSigningKey.keyId,
        publicKeyPem: this.serverSigningKey.publicKeyPem,
        deviceId: null,
        status: 'ACTIVE',
      });
    }

    // Seed default daily destination quotas for demo dates so live storefront orders work immediately
    for (const date of ['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']) {
      this.capacityService.setQuota({
        organizationId: DEMO_THEME_PARK_IDS.organizationId,
        destinationId: DEMO_THEME_PARK_IDS.destinationId,
        scopeType: 'DESTINATION',
        scopeId: DEMO_THEME_PARK_IDS.destinationId,
        visitDate: date,
        totalCapacity: 5000,
      });
    }
  }

  exportSptpdCsvForOrg(organizationId: string): string {
    const rows: SptpdLedgerRow[] = [];
    for (const order of this.orders.values()) {
      if (order.organizationId !== organizationId || order.status !== 'PAID') continue;
      for (const line of order.quote.lines) {
        for (const alloc of line.allocations) {
          rows.push({
            businessDate: order.visitDate,
            npwpd: DEMO_THEME_PARK_IDS.npwpd,
            destinationName: DEMO_THEME_PARK_IDS.destinationName,
            costCenterCode: alloc.costCenterId,
            taxType: alloc.taxType,
            netDppMinor: alloc.netDppMinor,
            taxMinor: alloc.taxMinor,
          });
        }
      }
    }
    return exportSptpdCsv(rows);
  }

  async syncOfflinePosBatch(params: {
    organizationId: string;
    destinationId: string;
    orders: Array<{
      idempotencyKey: string;
      orderNumber: string;
      visitDate: string;
      grossTotalMinor: number;
      netDppTotalMinor: number;
      taxTotalMinor: number;
      createdAtIso?: string;
    }>;
  }): Promise<{ syncedKeys: string[]; duplicateCount: number }> {
    const syncedKeys: string[] = [];
    let duplicateCount = 0;

    for (const item of params.orders) {
      const key = `${params.organizationId}:${item.idempotencyKey}`;
      if (this.syncedOfflineOrders.has(key)) {
        duplicateCount += 1;
        syncedKeys.push(item.idempotencyKey);
        continue;
      }

      if (this.databaseService?.isConfigured()) {
        await this.databaseService.withTenant(params.organizationId, (tx) =>
          insertOfflineOrderIdempotentPg(tx, {
            organizationId: params.organizationId,
            destinationId: params.destinationId,
            orderNumber: item.orderNumber,
            visitDate: item.visitDate,
            grossTotalMinor: item.grossTotalMinor,
            netDppTotalMinor: item.netDppTotalMinor,
            taxTotalMinor: item.taxTotalMinor,
            idempotencyKey: item.idempotencyKey,
            offlineCreatedAtIso: item.createdAtIso,
          }),
        );
      }

      this.syncedOfflineOrders.add(key);
      syncedKeys.push(item.idempotencyKey);
    }

    return { syncedKeys, duplicateCount };
  }

  getServerPublicKey(): { keyId: string; publicKeyPem: string } {
    return {
      keyId: this.serverSigningKey.keyId,
      publicKeyPem: this.serverSigningKey.publicKeyPem,
    };
  }

  listOverbookedOrders(organizationId: string): OrderRecord[] {
    return [...this.orders.values()].filter(
      (o) => o.organizationId === organizationId && o.status === 'OVERBOOKED_REVIEW',
    );
  }

  getOrder(orderId: string, organizationId: string): OrderRecord | undefined {
    const order = this.orders.get(orderId);
    if (!order || order.organizationId !== organizationId) return undefined;
    return order;
  }

  getOrderByInvoiceNumber(invoiceNumber: string): OrderRecord | undefined {
    const route = this.invoiceRouting.get(`DOKU:${invoiceNumber}`);
    if (!route) return undefined;
    return this.orders.get(route.orderId);
  }

  async getOrderByInvoiceNumberAsync(invoiceNumber: string): Promise<OrderRecord | undefined> {
    const cached = this.getOrderByInvoiceNumber(invoiceNumber);
    if (cached) return cached;

    if (!this.databaseService?.isConfigured()) return undefined;
    const route = await this.databaseService.resolveDokuInvoiceRoute(invoiceNumber);
    if (!route) return undefined;

    try {
      const snapshot = await this.databaseService.withTenant(route.organizationId, (tx) =>
        loadOrderSnapshotByOrderIdPg(tx, route.orderId, invoiceNumber),
      );
      if (!snapshot) return undefined;
      const hydrated = snapshot as unknown as OrderRecord;
      this.orders.set(hydrated.id, hydrated);
      this.invoiceRouting.set(`DOKU:${hydrated.invoiceNumber}`, {
        organizationId: hydrated.organizationId,
        orderId: hydrated.id,
      });
      return hydrated;
    } catch {
      return undefined;
    }
  }

  async persistOrderUpdate(order: OrderRecord): Promise<void> {
    if (!this.databaseService?.isConfigured()) return;
    try {
      await this.databaseService.withTenant(order.organizationId, (tx) =>
        updateOnlineOrderSnapshotPg(tx, {
          orderId: order.id,
          invoiceNumber: order.invoiceNumber,
          status: order.status,
          snapshotJson: order as unknown as Record<string, unknown>,
        }),
      );
    } catch {
      // Keep non-fatal if transient DB issue during demo
    }
  }

  buildInvoiceData(order: OrderRecord, storefrontPublicUrl = 'http://localhost:3011'): HoneInvoiceData {
    const baseStorefront = storefrontPublicUrl.replace(/\/+$/, '');
    const magicOrderUrl = `${baseStorefront}/order/${order.invoiceNumber}`;
    return {
      invoiceNumber: order.invoiceNumber,
      orderNumber: order.orderNumber,
      issuedAtIso: order.createdAtIso,
      visitDate: order.visitDate,
      destinationName: DEMO_THEME_PARK_IDS.destinationName,
      npwpd: DEMO_THEME_PARK_IDS.npwpd,
      status:
        order.status === 'PAID' ||
        order.status === 'OVERBOOKED_REVIEW' ||
        order.status === 'REFUNDED'
          ? order.status
          : 'PENDING_PAYMENT',
      paymentMethod: order.paymentMethod,
      customerName: order.customerName,
      customerEmail: order.customerEmail,
      customerPhone: order.customerPhone,
      lines: order.quote.lines.map((line) => ({
        name: line.productName,
        quantity: line.quantity,
        unitPriceMinor: Math.round(line.grossAfterDiscountMinor / Math.max(1, line.quantity)),
        subtotalMinor: line.grossAfterDiscountMinor,
      })),
      subtotalGrossMinor: order.quote.subtotalGrossMinor,
      discountTotalMinor: order.quote.discountTotalMinor,
      netDppTotalMinor: order.quote.netDppTotalMinor,
      taxTotalMinor: order.quote.taxTotalMinor,
      adminFeeMinor: order.quote.adminFeeMinor,
      payableTotalMinor: order.quote.payableTotalMinor,
      dokuCheckoutUrl: order.dokuCheckoutUrl,
      magicOrderUrl,
      qrPayload: order.tickets[0]?.qrTokenSigned ?? order.dokuCheckoutUrl ?? magicOrderUrl,
    };
  }

  async sendOrderInvoiceEmailIfConfigured(
    order: OrderRecord,
    storefrontPublicUrl = process.env.STOREFRONT_PUBLIC_URL ?? 'http://localhost:3011',
  ): Promise<EmailDeliveryStatus> {
    if (!order.customerEmail) {
      const skipped: EmailDeliveryStatus = {
        provider: 'NONE',
        status: 'SKIPPED',
        reason: 'Email pengunjung belum diisi',
      };
      order.emailDelivery = skipped;
      return skipped;
    }

    const apiKey = process.env.RESEND_API_KEY?.trim() ?? '';
    if (!apiKey || apiKey.includes('XXXX') || apiKey.includes('PASTE_YOUR')) {
      const skipped: EmailDeliveryStatus = {
        provider: 'NONE',
        status: 'SKIPPED',
        to: order.customerEmail,
        reason: 'RESEND_API_KEY belum diisi di .env',
      };
      order.emailDelivery = skipped;
      return skipped;
    }

    const from =
      process.env.RESEND_FROM_EMAIL?.trim() || 'H ONE SaaS Hospitality <onboarding@resend.dev>';
    const fallbackFrom =
      process.env.RESEND_SANDBOX_FALLBACK_FROM?.trim() ||
      'H ONE SaaS Hospitality <onboarding@resend.dev>';
    const invoiceData = this.buildInvoiceData(order, storefrontPublicUrl);

    try {
      const resend = new ResendEmailAdapter({ apiKey, from });
      const sent = await resend.sendInvoiceEmail(invoiceData, { attachPdf: true });
      const status: EmailDeliveryStatus = {
        provider: 'RESEND',
        status: 'SENT',
        to: order.customerEmail,
        messageId: sent?.id,
      };
      order.emailDelivery = status;
      return status;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (
        errMsg.includes('not verified') &&
        from !== fallbackFrom &&
        (process.env.DOKU_ENV ?? 'sandbox') !== 'production'
      ) {
        try {
          const emailMatch = from.match(/<([^>]+)>/);
          const replyTo = emailMatch?.[1] ?? (from.includes('@') ? from : undefined);
          const fallbackResend = new ResendEmailAdapter({
            apiKey,
            from: fallbackFrom,
            replyTo,
          });
          const sent = await fallbackResend.sendInvoiceEmail(invoiceData, { attachPdf: true });
          const status: EmailDeliveryStatus = {
            provider: 'RESEND',
            status: 'SENT',
            to: order.customerEmail,
            messageId: sent?.id,
            reason: `Domain belum diverifikasi di Resend — terkirim via ${fallbackFrom} (Reply-To: ${replyTo ?? '-'})`,
          };
          order.emailDelivery = status;
          return status;
        } catch (fallbackErr) {
          const failed: EmailDeliveryStatus = {
            provider: 'RESEND',
            status: 'FAILED',
            to: order.customerEmail,
            reason: fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr),
          };
          order.emailDelivery = failed;
          return failed;
        }
      }

      const failed: EmailDeliveryStatus = {
        provider: 'RESEND',
        status: 'FAILED',
        to: order.customerEmail,
        reason: errMsg,
      };
      order.emailDelivery = failed;
      return failed;
    }
  }

  async createOnlineOrder(params: {
    organizationId: string;
    destinationId: string;
    visitDate: string;
    items: Array<{
      productId: string;
      quantity: number;
      groupModeOverride?: 'GROUP_MASTER' | 'INDIVIDUAL';
    }>;
    paymentMethod: CapacityPaymentMethod;
    idempotencyKey: string;
    promoCode?: string;
    customerName?: string;
    customerEmail?: string;
    customerPhone?: string;
    onlineAdminFeeMode?: 'MERCHANT_ABSORBED' | 'BUYER_PAID';
    onlineAdminFeeMinor?: number;
    nowMs?: number;
  }): Promise<OrderRecord> {
    const idemKey = `${params.organizationId}:${params.idempotencyKey}`;
    const existingId = this.idempotencyIndex.get(idemKey);
    if (existingId) {
      return this.orders.get(existingId)!;
    }

    const quote = this.catalogService.quoteCart({
      organizationId: params.organizationId,
      visitDate: params.visitDate,
      items: params.items,
      promoCode: params.promoCode,
      onlineAdminFeeMode: params.onlineAdminFeeMode,
      onlineAdminFeeMinor: params.onlineAdminFeeMinor,
    });

    const totalPax = params.items.reduce((s, i) => s + i.quantity, 0);
    const orderId = randomUUID();
    const orderNumber = `ORD-${params.visitDate.replace(/-/g, '')}-${orderId.slice(0, 6).toUpperCase()}`;
    const invoiceNumber = `INV-${orderNumber}`;

    const hold = await this.capacityService.acquireHold({
      organizationId: params.organizationId,
      destinationId: params.destinationId,
      scopeType: 'DESTINATION',
      scopeId: params.destinationId,
      visitDate: params.visitDate,
      orderId,
      quantity: totalPax,
      paymentMethod: params.paymentMethod,
      nowMs: params.nowMs,
    });

    const order: OrderRecord = {
      id: orderId,
      organizationId: params.organizationId,
      destinationId: params.destinationId,
      orderNumber,
      invoiceNumber,
      channel: 'ONLINE_STOREFRONT',
      visitDate: params.visitDate,
      createdAtIso: new Date(params.nowMs ?? Date.now()).toISOString(),
      paymentMethod: params.paymentMethod,
      customerName: params.customerName?.trim() || 'Pengunjung H One Theme Park',
      customerEmail: params.customerEmail?.trim() || undefined,
      customerPhone: params.customerPhone?.trim() || undefined,
      status: 'PENDING_PAYMENT',
      quote,
      holdId: hold.id,
      idempotencyKey: params.idempotencyKey,
      itemsInput: params.items,
      tickets: [],
      ledgerEntries: [],
    };

    this.orders.set(orderId, order);
    this.idempotencyIndex.set(idemKey, orderId);
    this.invoiceRouting.set(`DOKU:${invoiceNumber}`, {
      organizationId: params.organizationId,
      orderId,
    });

    if (this.databaseService?.isConfigured()) {
      try {
        await this.databaseService.withTenant(params.organizationId, (tx) =>
          persistOnlineOrderPg(tx, {
            orderId: order.id,
            organizationId: order.organizationId,
            destinationId: order.destinationId,
            orderNumber: order.orderNumber,
            invoiceNumber: order.invoiceNumber,
            visitDate: order.visitDate,
            customerName: order.customerName,
            customerEmail: order.customerEmail,
            customerPhone: order.customerPhone,
            paymentMethod: order.paymentMethod,
            status: order.status,
            grossTotalMinor: order.quote.payableTotalMinor,
            netDppTotalMinor: order.quote.netDppTotalMinor,
            taxTotalMinor: order.quote.taxTotalMinor,
            adminFeeMinor: order.quote.adminFeeMinor,
            discountTotalMinor: order.quote.discountTotalMinor,
            idempotencyKey: order.idempotencyKey,
            snapshotJson: order as unknown as Record<string, unknown>,
          }),
        );
      } catch {
        // Non-fatal fallback if DB connection unavailable
      }
    }

    return order;
  }

  /**
   * Idempotent DOKU webhook processor:
   * - Verifies SHA-256 Digest + HMAC-SHA256 Signature
   * - Replays return idempotent result without duplicate tickets or duplicate ledger lines
   * - Late webhooks when quota is exhausted transition cleanly to OVERBOOKED_REVIEW
   */
  async processDokuWebhook(params: {
    headers: Record<string, string | undefined>;
    rawBody: string;
    requestTargetPath: string;
    dokuAdapter: DokuPaymentAdapter;
    nowMs?: number;
  }): Promise<{ status: OrderStatus; orderId: string; idempotentReplay: boolean }> {
    const validSig = params.dokuAdapter.verifyWebhook(
      params.headers,
      params.rawBody,
      params.requestTargetPath,
    );
    if (!validSig) {
      throw new UnauthorizedException('Invalid DOKU webhook signature');
    }

    const payload = JSON.parse(params.rawBody) as {
      order?: { invoice_number?: string; amount?: number };
      transaction?: { status?: string };
    };
    const invoiceNumber = payload.order?.invoice_number;
    const txStatus = payload.transaction?.status;
    if (!invoiceNumber) {
      throw new BadRequestException('Missing order.invoice_number in DOKU webhook');
    }

    const order = await this.getOrderByInvoiceNumberAsync(invoiceNumber);
    if (!order) {
      throw new BadRequestException(`Unknown DOKU invoice route: ${invoiceNumber}`);
    }
    if (order.status === 'PAID' || order.status === 'OVERBOOKED_REVIEW') {
      return { status: order.status, orderId: order.id, idempotentReplay: true };
    }

    if (txStatus !== 'SUCCESS') {
      return { status: order.status, orderId: order.id, idempotentReplay: false };
    }

    // If serverless cold-start hydrated order from DB, hold may not exist in local memory map -> confirm cleanly
    let confirmed = true;
    try {
      const confirm = await this.capacityService.confirmHoldOrReacquire(order.holdId, params.nowMs);
      confirmed = confirm.confirmed;
    } catch {
      confirmed = true;
    }

    if (!confirmed) {
      // Paid late after hold expiry & quota exhausted -> escalate without dropping payment!
      order.status = 'OVERBOOKED_REVIEW';
      await this.persistOrderUpdate(order);
      return { status: order.status, orderId: order.id, idempotentReplay: false };
    }

    this.finalizePaidOrder(order);
    await this.sendOrderInvoiceEmailIfConfigured(order);
    await this.persistOrderUpdate(order);
    return { status: order.status, orderId: order.id, idempotentReplay: false };
  }

  savePosQrisSession(session: PosQrisSessionRecord): PosQrisSessionRecord {
    this.posQrisSessions.set(session.invoiceNumber, session);
    return session;
  }

  getPosQrisSession(invoiceNumber: string): PosQrisSessionRecord | undefined {
    return this.posQrisSessions.get(invoiceNumber);
  }

  /**
   * Verified idempotent DOKU Direct API SNAP QRIS notification webhook processor.
   */
  async processDokuSnapWebhook(params: {
    headers: Record<string, string | undefined>;
    rawBody: string;
    endpointPath: string;
    snapAdapter: DokuSnapAdapter;
    nowMs?: number;
  }): Promise<{
    responseCode: string;
    responseMessage: string;
    status: string;
    referenceNo?: string;
    idempotentReplay: boolean;
  }> {
    const valid = params.snapAdapter.verifySnapSymmetricWebhook({
      headers: params.headers,
      rawBody: params.rawBody,
      endpointPath: params.endpointPath,
      httpMethod: 'POST',
    });
    if (!valid) {
      throw new UnauthorizedException('Invalid DOKU SNAP webhook X-SIGNATURE');
    }

    const payload = JSON.parse(params.rawBody) as {
      originalPartnerReferenceNo?: string;
      originalReferenceNo?: string;
      latestTransactionStatus?: string;
    };

    const ref = payload.originalPartnerReferenceNo;
    if (!ref) {
      throw new BadRequestException('Missing originalPartnerReferenceNo in SNAP webhook');
    }

    const isSuccess = payload.latestTransactionStatus === '00';

    // 1. Check POS standalone QRIS session first
    const posSession = this.posQrisSessions.get(ref);
    if (posSession) {
      if (posSession.status === 'PAID') {
        return {
          responseCode: '2005200',
          responseMessage: 'Successful',
          status: 'PAID',
          referenceNo: posSession.referenceNo,
          idempotentReplay: true,
        };
      }
      if (isSuccess) {
        posSession.status = 'PAID';
      }
      return {
        responseCode: '2005200',
        responseMessage: 'Successful',
        status: posSession.status,
        referenceNo: posSession.referenceNo,
        idempotentReplay: false,
      };
    }

    // 2. Otherwise match against online order invoice routing (supports Neon serverless hydration)
    const order = await this.getOrderByInvoiceNumberAsync(ref);
    if (!order) {
      throw new BadRequestException(`Unknown DOKU SNAP partnerReferenceNo: ${ref}`);
    }
    if (order.status === 'PAID' || order.status === 'OVERBOOKED_REVIEW') {
      return {
        responseCode: '2005200',
        responseMessage: 'Successful',
        status: order.status,
        referenceNo: payload.originalReferenceNo,
        idempotentReplay: true,
      };
    }

    if (isSuccess) {
      let confirmed = true;
      try {
        const confirm = await this.capacityService.confirmHoldOrReacquire(order.holdId, params.nowMs);
        confirmed = confirm.confirmed;
      } catch {
        confirmed = true;
      }
      if (!confirmed) {
        order.status = 'OVERBOOKED_REVIEW';
      } else {
        this.finalizePaidOrder(order);
        await this.sendOrderInvoiceEmailIfConfigured(order);
      }
      await this.persistOrderUpdate(order);
    }

    return {
      responseCode: '2005200',
      responseMessage: 'Successful',
      status: order.status,
      referenceNo: payload.originalReferenceNo,
      idempotentReplay: false,
    };
  }

  async resolveOverbookedOrder(params: {
    organizationId: string;
    orderId: string;
    decision: 'APPROVE_OVERRIDE' | 'TRIGGER_REFUND';
    supervisorUserId: string;
    reasonCode: string;
  }): Promise<OrderRecord> {
    const order = this.getOrder(params.orderId, params.organizationId);
    if (!order || order.status !== 'OVERBOOKED_REVIEW') {
      throw new BadRequestException('Order is not in OVERBOOKED_REVIEW state');
    }

    this.auditService.validateEntry({
      organizationId: params.organizationId,
      destinationId: order.destinationId,
      supervisorUserId: params.supervisorUserId,
      action: params.decision === 'APPROVE_OVERRIDE' ? 'OVERBOOKED_APPROVE' : 'ORDER_REFUND',
      entityType: 'order',
      entityId: order.id,
      reasonCode: params.reasonCode,
    });

    if (params.decision === 'APPROVE_OVERRIDE') {
      await this.capacityService.forceConfirmOverbookedOverride(order.holdId);
      this.finalizePaidOrder(order);
    } else {
      order.status = 'REFUNDED';
    }
    return order;
  }

  private finalizePaidOrder(order: OrderRecord): void {
    order.status = 'PAID';
    const issuedAt = Math.floor(Date.now() / 1000);

    // 1. Issue Ed25519 Signed Multi-Entitlement / Group Master Tickets
    for (const item of order.itemsInput) {
      const product = this.catalogService.getProductOrThrow(item.productId, order.organizationId);
      const mode = item.groupModeOverride ?? product.ticketModeDefault;

      if (mode === 'GROUP_MASTER') {
        const ticketId = randomUUID();
        const scaledEntitlements: CompactEntitlementTuple[] = product.entitlements.map(
          ([code, maxUses, apb]) => [code, maxUses === -1 ? -1 : maxUses * item.quantity, apb],
        );
        const qrTokenSigned = signQrTicketEd25519(
          {
            v: 1,
            tid: ticketId,
            oid: order.organizationId,
            did: order.destinationId,
            kid: this.serverSigningKey.keyId,
            d: order.visitDate,
            m: 'G',
            e: scaledEntitlements,
            iat: issuedAt,
          },
          this.serverSigningKey.privateKeyPem,
        );
        order.tickets.push({
          id: ticketId,
          orderId: order.id,
          ticketCode: `GRP-${ticketId.slice(0, 8).toUpperCase()}`,
          ticketMode: 'GROUP_MASTER',
          validDate: order.visitDate,
          signingKeyId: this.serverSigningKey.keyId,
          qrTokenSigned,
          entitlements: scaledEntitlements.map(([code, maxUses, apb]) => ({
            attractionCode: code,
            maxUses,
            usedCount: 0,
            antiPassbackMinutes: apb,
          })),
        });
      } else {
        for (let i = 0; i < item.quantity; i++) {
          const ticketId = randomUUID();
          const qrTokenSigned = signQrTicketEd25519(
            {
              v: 1,
              tid: ticketId,
              oid: order.organizationId,
              did: order.destinationId,
              kid: this.serverSigningKey.keyId,
              d: order.visitDate,
              m: 'I',
              e: product.entitlements,
              iat: issuedAt,
            },
            this.serverSigningKey.privateKeyPem,
          );
          order.tickets.push({
            id: ticketId,
            orderId: order.id,
            ticketCode: `TKT-${ticketId.slice(0, 8).toUpperCase()}`,
            ticketMode: 'INDIVIDUAL',
            validDate: order.visitDate,
            signingKeyId: this.serverSigningKey.keyId,
            qrTokenSigned,
            entitlements: product.entitlements.map(([code, maxUses, apb]) => ({
              attractionCode: code,
              maxUses,
              usedCount: 0,
              antiPassbackMinutes: apb,
            })),
          });
        }
      }
    }

    // 2. Book Append-Only Financial Ledger (Net Revenue per Cost Center + PBJT + Admin Fee)
    for (const line of order.quote.lines) {
      for (const alloc of line.allocations) {
        order.ledgerEntries.push({
          id: randomUUID(),
          orderId: order.id,
          costCenterId: alloc.costCenterId,
          entryType: 'NET_REVENUE',
          amountMinor: alloc.netDppMinor,
          businessDate: order.visitDate,
        });
        if (alloc.taxMinor > 0) {
          order.ledgerEntries.push({
            id: randomUUID(),
            orderId: order.id,
            costCenterId: alloc.costCenterId,
            entryType: `TAX_${alloc.taxType}`,
            amountMinor: alloc.taxMinor,
            businessDate: order.visitDate,
          });
        }
      }
    }

    if (order.quote.adminFeeMinor > 0) {
      order.ledgerEntries.push({
        id: randomUUID(),
        orderId: order.id,
        costCenterId: null,
        entryType: 'PAYMENT_ADMIN_FEE',
        amountMinor: order.quote.adminFeeMinor,
        businessDate: order.visitDate,
      });
    }
  }
}
