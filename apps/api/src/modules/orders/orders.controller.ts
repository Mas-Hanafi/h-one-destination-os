import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Headers,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  DokuPaymentAdapter,
  DokuSnapAdapter,
  generateHoneInvoicePdf,
  renderHoneInvoiceEmailHtml,
} from '@hone/integrations';
import { RequirePermission, ScopedRbacGuard } from '../auth/rbac.guard.ts';
import { DEMO_THEME_PARK_IDS } from '../catalog/catalog.service.ts';
import { OrdersService, type PosQrisSessionRecord } from './orders.service.ts';
import type { CapacityPaymentMethod } from '../capacity/capacity.service.ts';

function isConfiguredValue(val: string | undefined): boolean {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (
    trimmed.includes('XXXX') ||
    trimmed.includes('PASTE_YOUR') ||
    trimmed === 'BRN-DEMO-SANDBOX' ||
    trimmed === 'SK-DEMO-SANDBOX'
  ) {
    return false;
  }
  return true;
}

function loadSnapPrivateKeyPem(): string | null {
  const inline = process.env.DOKU_SNAP_PRIVATE_KEY_PEM?.trim();
  if (inline && inline.includes('PRIVATE KEY')) {
    return inline.replace(/\\n/g, '\n');
  }
  const relPath = process.env.DOKU_SNAP_PRIVATE_KEY_PATH ?? './secrets/doku-snap-private.pem';
  const candidates = [
    resolve(process.cwd(), relPath),
    resolve(process.cwd(), '../..', relPath),
  ];
  for (const p of candidates) {
    if (existsSync(p)) {
      const content = readFileSync(p, 'utf8').trim();
      if (content.includes('PRIVATE KEY')) return content;
    }
  }
  return null;
}

@ApiTags('Orders & DOKU Webhooks')
@Controller()
export class OrdersController {
  private snapAdapterCache: { key: string; adapter: DokuSnapAdapter } | null = null;

  constructor(private readonly ordersService: OrdersService) {}

  private getDokuRuntime() {
    const env = (process.env.DOKU_ENV ?? 'sandbox').toLowerCase() === 'production'
      ? ('production' as const)
      : ('sandbox' as const);
    const baseUrl =
      process.env.DOKU_BASE_URL ??
      (env === 'production' ? 'https://api.doku.com' : 'https://api-sandbox.doku.com');
    const clientId = process.env.DOKU_CLIENT_ID ?? 'BRN-DEMO-SANDBOX';
    const secretKey = process.env.DOKU_SECRET_KEY ?? 'SK-DEMO-SANDBOX';
    const privateKeyPem = loadSnapPrivateKeyPem();

    const checkoutReady = isConfiguredValue(process.env.DOKU_CLIENT_ID) && isConfiguredValue(process.env.DOKU_SECRET_KEY);
    const snapReady = checkoutReady && privateKeyPem !== null;

    return {
      env,
      baseUrl,
      clientId,
      secretKey,
      privateKeyPem,
      merchantId: process.env.DOKU_SNAP_MERCHANT_ID || clientId,
      channelId: process.env.DOKU_SNAP_CHANNEL_ID || 'H2H',
      storefrontPublicUrl: (process.env.STOREFRONT_PUBLIC_URL ?? 'http://localhost:3011').replace(/\/+$/, ''),
      checkoutWebhookPath: process.env.DOKU_WEBHOOK_PATH ?? '/api/v1/webhooks/payments/doku',
      snapWebhookPath: process.env.DOKU_SNAP_WEBHOOK_PATH ?? '/api/v1/webhooks/payments/doku-snap',
      checkoutReady,
      snapReady,
    };
  }

  private createCheckoutAdapter(): DokuPaymentAdapter {
    const cfg = this.getDokuRuntime();
    return new DokuPaymentAdapter({
      clientId: cfg.clientId,
      secretKey: cfg.secretKey,
      baseUrl: cfg.baseUrl,
    });
  }

  private getSnapAdapter(): DokuSnapAdapter | null {
    const cfg = this.getDokuRuntime();
    if (!cfg.privateKeyPem) return null;
    const cacheKey = `${cfg.baseUrl}|${cfg.clientId}|${cfg.secretKey.slice(0, 6)}|${cfg.merchantId}`;
    if (this.snapAdapterCache?.key === cacheKey) {
      return this.snapAdapterCache.adapter;
    }
    const adapter = new DokuSnapAdapter({
      clientId: cfg.clientId,
      clientSecret: cfg.secretKey,
      privateKeyPem: cfg.privateKeyPem,
      baseUrl: cfg.baseUrl,
      merchantId: cfg.merchantId,
      channelId: cfg.channelId,
    });
    this.snapAdapterCache = { key: cacheKey, adapter };
    return adapter;
  }

  @Get('orders/doku-config-status')
  @ApiOperation({ summary: 'Inspect non-secret DOKU Checkout, SNAP & Resend email readiness' })
  getDokuConfigStatus() {
    const cfg = this.getDokuRuntime();
    const resendReady = isConfiguredValue(process.env.RESEND_API_KEY);
    return {
      env: cfg.env,
      baseUrl: cfg.baseUrl,
      clientId: cfg.clientId,
      checkoutReady: cfg.checkoutReady,
      snapReady: cfg.snapReady,
      snapKeyPresent: cfg.privateKeyPem !== null,
      resendReady,
      resendFrom: process.env.RESEND_FROM_EMAIL ?? 'H ONE SaaS Hospitality <onboarding@resend.dev>',
      webhookPaths: {
        checkout: cfg.checkoutWebhookPath,
        snap: cfg.snapWebhookPath,
      },
    };
  }

  @Post('orders')
  @ApiOperation({ summary: 'Create online order with adaptive capacity hold, PBJT quote & live DOKU Checkout URL' })
  async createOrder(
    @Body()
    body: {
      organizationId?: string;
      destinationId?: string;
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
    },
  ) {
    const order = await this.ordersService.createOnlineOrder({
      organizationId: body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      destinationId: body.destinationId ?? DEMO_THEME_PARK_IDS.destinationId,
      visitDate: body.visitDate,
      items: body.items,
      paymentMethod: body.paymentMethod,
      idempotencyKey: body.idempotencyKey,
      promoCode: body.promoCode,
      customerName: body.customerName,
      customerEmail: body.customerEmail,
      customerPhone: body.customerPhone,
    });

    const cfg = this.getDokuRuntime();
    if (!cfg.checkoutReady) {
      order.dokuMode = 'LOCAL_SIMULATION';
      order.dokuNotice =
        'DOKU_SECRET_KEY belum diisi di .env — aktifkan dengan Secret Key dari DOKU Sandbox Dashboard -> Integrations.';
      await this.ordersService.sendOrderInvoiceEmailIfConfigured(order, cfg.storefrontPublicUrl);
      return order;
    }

    if (!order.dokuCheckoutUrl) {
      const expiryMinutes = body.paymentMethod === 'VIRTUAL_ACCOUNT' ? 120 : 15;
      const baseCheckoutInput = {
        invoiceNumber: order.invoiceNumber,
        amountMinor: order.quote.payableTotalMinor,
        currencyCode: 'IDR' as const,
        customerName: body.customerName?.trim() || 'Pengunjung H One Theme Park',
        customerEmail: body.customerEmail?.trim() || 'guest@h-one-themepark.example',
        customerPhone: body.customerPhone?.trim() || '6281234567890',
        callbackReturnUrl: `${cfg.storefrontPublicUrl}/order/${order.invoiceNumber}`,
        expiryMinutes,
        lineItems: order.quote.lines.map((line) => ({
          name: line.productName,
          priceMinor: Math.max(1, Math.round(line.grossAfterDiscountMinor / line.quantity)),
          quantity: line.quantity,
        })),
      };

      const requestedTypes =
        cfg.env === 'production'
          ? body.paymentMethod === 'QRIS'
            ? ['QRIS']
            : [
                'VIRTUAL_ACCOUNT_BCA',
                'VIRTUAL_ACCOUNT_BANK_MANDIRI',
                'VIRTUAL_ACCOUNT_BRI',
                'VIRTUAL_ACCOUNT_BNI',
                'VIRTUAL_ACCOUNT_BANK_PERMATA',
              ]
          : undefined;

      try {
        const adapter = this.createCheckoutAdapter();
        let session;
        try {
          session = await adapter.createCheckoutSession({
            ...baseCheckoutInput,
            paymentMethodTypes: requestedTypes,
          });
        } catch (channelErr) {
          const msg = channelErr instanceof Error ? channelErr.message : '';
          if (requestedTypes && msg.includes('PAYMENT CHANNEL IS INACTIVE')) {
            session = await adapter.createCheckoutSession(baseCheckoutInput);
          } else {
            throw channelErr;
          }
        }
        order.dokuCheckoutUrl = session.checkoutUrl;
        order.dokuExpiresAtIso = session.expiresAtIso;
        order.dokuMode = cfg.env === 'production' ? 'LIVE_PRODUCTION' : 'LIVE_SANDBOX';
        order.dokuNotice = undefined;
      } catch (err) {
        order.dokuMode = 'LOCAL_SIMULATION';
        order.dokuNotice =
          err instanceof Error
            ? `Fallback lokal (DOKU Sandbox API error: ${err.message})`
            : 'Fallback lokal (DOKU Sandbox API tidak terjangkau)';
      }
    }

    await this.ordersService.sendOrderInvoiceEmailIfConfigured(order, cfg.storefrontPublicUrl);
    await this.ordersService.persistOrderUpdate(order);
    return order;
  }

  @Get('orders/by-invoice/:invoiceNumber')
  @ApiOperation({ summary: 'Retrieve live order & E-Ticket status by DOKU invoice number' })
  async getOrderByInvoice(@Param('invoiceNumber') invoiceNumber: string) {
    const order = await this.ordersService.getOrderByInvoiceNumberAsync(invoiceNumber);
    if (!order) {
      throw new NotFoundException(`Order ${invoiceNumber} not found`);
    }
    return {
      orderNumber: order.orderNumber,
      invoiceNumber: order.invoiceNumber,
      visitDate: order.visitDate,
      status: order.status,
      paymentMethod: order.paymentMethod,
      customerName: order.customerName,
      payableTotalMinor: order.quote.payableTotalMinor,
      dokuCheckoutUrl: order.dokuCheckoutUrl,
      dokuMode: order.dokuMode,
      tickets: order.tickets.map((t) => ({
        ticketCode: t.ticketCode,
        ticketMode: t.ticketMode,
        validDate: t.validDate,
        qrTokenSigned: t.qrTokenSigned,
        entitlementCount: t.entitlements.length,
      })),
    };
  }

  @Get('orders/:invoiceNumber/invoice.pdf')
  @Header('Content-Type', 'application/pdf')
  @ApiOperation({ summary: 'Download official A4 PDF invoice stamped on H ONE SaaS Hospitality letterhead' })
  async downloadInvoicePdf(@Param('invoiceNumber') invoiceNumber: string): Promise<StreamableFile> {
    const order = await this.ordersService.getOrderByInvoiceNumberAsync(invoiceNumber);
    if (!order) {
      throw new NotFoundException(`Invoice ${invoiceNumber} not found`);
    }
    const cfg = this.getDokuRuntime();
    const invoiceData = this.ordersService.buildInvoiceData(order, cfg.storefrontPublicUrl);
    const pdfBytes = await generateHoneInvoicePdf(invoiceData);
    return new StreamableFile(pdfBytes, {
      type: 'application/pdf',
      disposition: `inline; filename="Invoice-${order.invoiceNumber}.pdf"`,
    });
  }

  @Get('orders/:invoiceNumber/invoice.html')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @ApiOperation({ summary: 'Preview branded H ONE SaaS Hospitality HTML invoice' })
  async previewInvoiceHtml(@Param('invoiceNumber') invoiceNumber: string): Promise<string> {
    const order = await this.ordersService.getOrderByInvoiceNumberAsync(invoiceNumber);
    if (!order) {
      throw new NotFoundException(`Invoice ${invoiceNumber} not found`);
    }
    const cfg = this.getDokuRuntime();
    return renderHoneInvoiceEmailHtml(
      this.ordersService.buildInvoiceData(order, cfg.storefrontPublicUrl),
    );
  }

  @Get('orders/doku-status/:invoiceNumber')
  @ApiOperation({ summary: 'Query live DOKU Checkout order payment status via GET /orders/v1/status/{invoice}' })
  async getDokuOrderStatus(@Param('invoiceNumber') invoiceNumber: string) {
    const cfg = this.getDokuRuntime();
    if (!cfg.checkoutReady) {
      throw new BadRequestException('DOKU_CLIENT_ID / DOKU_SECRET_KEY belum dikonfigurasi di .env');
    }
    return this.createCheckoutAdapter().getTransactionStatus(invoiceNumber);
  }

  @Post('orders/pos-dynamic-qris')
  @ApiOperation({ summary: 'Generate Dynamic QRIS MPM for POS Terminal via DOKU Direct API SNAP (BI-SNAP)' })
  async createPosDynamicQris(
    @Body()
    body: {
      invoiceNumber?: string;
      amountMinor: number;
      terminalId?: string;
      expiryMinutes?: number;
    },
  ): Promise<PosQrisSessionRecord> {
    if (!Number.isFinite(body.amountMinor) || body.amountMinor <= 0) {
      throw new BadRequestException('amountMinor must be a positive integer');
    }

    const invoiceNumber = body.invoiceNumber?.trim() || `POS-QRIS-${Date.now()}`;
    const expiryMinutes = body.expiryMinutes ?? 15;
    const cfg = this.getDokuRuntime();
    const liveMode = cfg.env === 'production' ? 'LIVE_PRODUCTION' : 'LIVE_SANDBOX';

    // 1. Primary path: Production-parity DOKU Direct API SNAP (RSA-2048 B2B + HMAC-SHA512 QRIS MPM)
    let snapFallbackNotice: string | undefined;
    const snapAdapter = this.getSnapAdapter();
    if (cfg.snapReady && snapAdapter) {
      try {
        const res = await snapAdapter.generateDynamicQrisMpm({
          partnerReferenceNo: invoiceNumber,
          amountMinor: body.amountMinor,
          expiryMinutes,
          terminalId: body.terminalId ?? process.env.DOKU_SNAP_TERMINAL_ID ?? 'A01',
        });
        return this.ordersService.savePosQrisSession({
          invoiceNumber,
          referenceNo: res.referenceNo,
          amountMinor: body.amountMinor,
          qrContent: res.qrContent,
          expiresAtIso: res.expiresAtIso,
          status: 'PENDING',
          provider: 'DOKU_SNAP',
          dokuMode: liveMode,
        });
      } catch (err) {
        snapFallbackNotice = err instanceof Error ? err.message : String(err);
      }
    }

    // 2. Secondary path: Live DOKU Checkout QRIS / All-Active-Channels Checkout URL
    if (cfg.checkoutReady) {
      const adapter = this.createCheckoutAdapter();
      try {
        const res = await adapter.createDynamicQris({
          invoiceNumber,
          amountMinor: body.amountMinor,
          expiryMinutes,
        });
        return this.ordersService.savePosQrisSession({
          invoiceNumber,
          referenceNo: res.providerInvoiceId,
          amountMinor: body.amountMinor,
          qrContent: res.qrisPayload,
          expiresAtIso: res.expiresAtIso,
          status: 'PENDING',
          provider: 'DOKU_CHECKOUT_QRIS',
          dokuMode: liveMode,
          notice: snapFallbackNotice
            ? `Menggunakan DOKU Checkout QRIS Live (SNAP MID QRIS belum aktif: ${snapFallbackNotice})`
            : undefined,
        });
      } catch {
        try {
          const checkout = await adapter.createCheckoutSession({
            invoiceNumber,
            amountMinor: body.amountMinor,
            currencyCode: 'IDR',
            customerName: 'POS Walk-In Guest',
            callbackReturnUrl: `${cfg.storefrontPublicUrl}/order/${invoiceNumber}`,
            expiryMinutes,
          });
          return this.ordersService.savePosQrisSession({
            invoiceNumber,
            referenceNo: checkout.providerInvoiceId,
            amountMinor: body.amountMinor,
            qrContent: checkout.checkoutUrl,
            expiresAtIso: checkout.expiresAtIso,
            status: 'PENDING',
            provider: 'DOKU_CHECKOUT_QRIS',
            dokuMode: liveMode,
            notice:
              'QR mengarah ke DOKU Checkout Sandbox Live (channel QRIS khusus belum aktif di Dashboard DOKU)',
          });
        } catch {
          // Fall through to local simulation below
        }
      }
    }

    // 3. Offline/Unconfigured demo fallback
    const amountStr = String(Math.round(body.amountMinor));
    const demoEmvQris = `00020101021226610014ID.CO.DOKU.WWW011893600899000000000152047996530336054${String(amountStr.length).padStart(2, '0')}${amountStr}5802ID5916H ONE THEME PARK6010YOGYAKARTA62200116${invoiceNumber.slice(-16)}6304DEMO`;
    return this.ordersService.savePosQrisSession({
      invoiceNumber,
      referenceNo: `SIM-${invoiceNumber}`,
      amountMinor: body.amountMinor,
      qrContent: demoEmvQris,
      expiresAtIso: new Date(Date.now() + expiryMinutes * 60_000).toISOString(),
      status: 'PENDING',
      provider: 'LOCAL_SIMULATION',
      dokuMode: 'LOCAL_SIMULATION',
      notice:
        'Mode simulasi lokal — isi DOKU_SECRET_KEY di .env & upload secrets/doku-snap-public.pem di DOKU Sandbox Dashboard untuk QRIS SNAP live.',
    });
  }

  @Post('orders/pos-qris-status')
  @ApiOperation({ summary: 'Check POS Dynamic QRIS MPM payment status via DOKU SNAP Query API' })
  async checkPosQrisStatus(
    @Body()
    body: {
      invoiceNumber: string;
      referenceNo?: string;
    },
  ) {
    const session = this.ordersService.getPosQrisSession(body.invoiceNumber);
    const cfg = this.getDokuRuntime();
    const snapAdapter = this.getSnapAdapter();

    if (cfg.snapReady && snapAdapter && session?.provider === 'DOKU_SNAP') {
      const queried = await snapAdapter.queryQrisStatus({
        originalPartnerReferenceNo: body.invoiceNumber,
        originalReferenceNo: body.referenceNo ?? session.referenceNo,
      });
      if (queried.status === 'PAID') {
        session.status = 'PAID';
      }
      return {
        invoiceNumber: body.invoiceNumber,
        referenceNo: queried.originalReferenceNo ?? session.referenceNo,
        status: queried.status,
        latestTransactionStatus: queried.latestTransactionStatus,
        dokuMode: session.dokuMode,
      };
    }

    return {
      invoiceNumber: body.invoiceNumber,
      referenceNo: session?.referenceNo ?? body.referenceNo ?? 'UNKNOWN',
      status: session?.status ?? 'PENDING',
      dokuMode: session?.dokuMode ?? 'LOCAL_SIMULATION',
    };
  }

  @Get('orders/overbooked')
  @ApiOperation({ summary: 'List late-paid DOKU orders awaiting OVERBOOKED_REVIEW escalation' })
  listOverbooked(@Query('organizationId') organizationId = DEMO_THEME_PARK_IDS.organizationId) {
    return this.ordersService.listOverbookedOrders(organizationId);
  }

  @Get('orders/sptpd.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="SPTPD-PBJT-H-One-Theme-Park.csv"')
  @ApiOperation({ summary: 'Download formula-safe Bapenda SPTPD PBJT CSV report' })
  downloadSptpdCsv(@Query('organizationId') organizationId = DEMO_THEME_PARK_IDS.organizationId) {
    return this.ordersService.exportSptpdCsvForOrg(organizationId);
  }

  @Post('orders/sync-offline-batch')
  @ApiOperation({ summary: 'Idempotently sync offline POS Terminal outbox orders upon reconnect' })
  syncOfflineBatch(
    @Body()
    body: {
      organizationId?: string;
      destinationId?: string;
      orders: Array<{
        idempotencyKey: string;
        orderNumber: string;
        visitDate: string;
        grossTotalMinor: number;
        netDppTotalMinor: number;
        taxTotalMinor: number;
        createdAtIso?: string;
      }>;
    },
  ) {
    return this.ordersService.syncOfflinePosBatch({
      organizationId: body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      destinationId: body.destinationId ?? DEMO_THEME_PARK_IDS.destinationId,
      orders: body.orders ?? [],
    });
  }

  @Post('orders/:orderId/resolve-overbooked')
  @ApiBearerAuth()
  @UseGuards(ScopedRbacGuard)
  @RequirePermission('orders:override_overbooked')
  @ApiOperation({ summary: 'Manager resolution for OVERBOOKED_REVIEW order (requires RBAC)' })
  resolveOverbooked(
    @Param('orderId') orderId: string,
    @Body()
    body: {
      organizationId?: string;
      decision: 'APPROVE_OVERRIDE' | 'TRIGGER_REFUND';
      supervisorUserId: string;
      reasonCode: string;
    },
  ) {
    return this.ordersService.resolveOverbookedOrder({
      organizationId: body.organizationId ?? DEMO_THEME_PARK_IDS.organizationId,
      orderId,
      decision: body.decision,
      supervisorUserId: body.supervisorUserId,
      reasonCode: body.reasonCode,
    });
  }

  @Post('webhooks/payments/doku')
  @ApiOperation({ summary: 'Verified idempotent DOKU Checkout payment webhook handler' })
  handleDokuWebhook(
    @Headers() headers: Record<string, string | undefined>,
    @Req() req: { rawBody?: Buffer; body?: unknown },
  ) {
    const cfg = this.getDokuRuntime();
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body ?? {});
    return this.ordersService.processDokuWebhook({
      headers,
      rawBody,
      requestTargetPath: cfg.checkoutWebhookPath,
      dokuAdapter: this.createCheckoutAdapter(),
    });
  }

  @Post('webhooks/payments/doku-snap')
  @ApiOperation({ summary: 'Verified idempotent DOKU Direct API SNAP QRIS notification webhook handler' })
  handleDokuSnapWebhook(
    @Headers() headers: Record<string, string | undefined>,
    @Req() req: { rawBody?: Buffer; body?: unknown },
  ) {
    const cfg = this.getDokuRuntime();
    const rawBody = req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body ?? {});
    const snapAdapter =
      this.getSnapAdapter() ??
      new DokuSnapAdapter({
        clientId: cfg.clientId,
        clientSecret: cfg.secretKey,
        privateKeyPem: '',
        baseUrl: cfg.baseUrl,
      });

    return this.ordersService.processDokuSnapWebhook({
      headers,
      rawBody,
      endpointPath: cfg.snapWebhookPath,
      snapAdapter,
    });
  }
}
