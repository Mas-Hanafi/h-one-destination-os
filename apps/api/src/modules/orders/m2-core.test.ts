import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DokuPaymentAdapter,
  DokuSnapAdapter,
  buildDokuComponentSignature,
  computeDokuDigest,
  signDokuRequest,
  signSnapSymmetricTransaction,
} from '@hone/integrations';
import { verifyQrTicketEd25519 } from '../../common/crypto.ts';
import { AuditService } from '../audit/audit.service.ts';
import { CapacityService } from '../capacity/capacity.service.ts';
import { CatalogService, DEMO_THEME_PARK_IDS } from '../catalog/catalog.service.ts';
import { OrdersService } from './orders.service.ts';

function makeSignedDokuWebhook(
  invoiceNumber: string,
  amount: number,
  clientId: string,
  secretKey: string,
  targetPath: string,
) {
  const rawBody = JSON.stringify({
    order: { invoice_number: invoiceNumber, amount },
    transaction: { status: 'SUCCESS' },
  });
  const digest = computeDokuDigest(rawBody);
  const requestId = `req-${invoiceNumber}`;
  const requestTimestamp = '2026-12-03T08:30:00Z';
  const signature = signDokuRequest(
    buildDokuComponentSignature({
      clientId,
      requestId,
      requestTimestamp,
      requestTarget: targetPath,
      digestBase64: digest,
    }),
    secretKey,
  );
  return {
    rawBody,
    headers: {
      'Client-Id': clientId,
      'Request-Id': requestId,
      'Request-Timestamp': requestTimestamp,
      Signature: signature,
    },
  };
}

test('AC-01: 50 concurrent checkout requests on remaining quota 10 yields exact 10 holds & 0 overselling', async () => {
  const capacity = new CapacityService();
  capacity.setQuota({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    scopeType: 'DESTINATION',
    scopeId: DEMO_THEME_PARK_IDS.destinationId,
    visitDate: '2026-12-05',
    totalCapacity: 10,
  });

  const results = await Promise.allSettled(
    Array.from({ length: 50 }, (_, idx) =>
      capacity.acquireHold({
        organizationId: DEMO_THEME_PARK_IDS.organizationId,
        destinationId: DEMO_THEME_PARK_IDS.destinationId,
        scopeType: 'DESTINATION',
        scopeId: DEMO_THEME_PARK_IDS.destinationId,
        visitDate: '2026-12-05',
        orderId: `ord-${idx}`,
        quantity: 1,
        paymentMethod: 'QRIS',
      }),
    ),
  );

  const succeeded = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  const availability = capacity.getAvailability({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    scopeType: 'DESTINATION',
    scopeId: DEMO_THEME_PARK_IDS.destinationId,
    visitDate: '2026-12-05',
  });

  assert.equal(succeeded.length, 10);
  assert.equal(rejected.length, 40);
  assert.equal(availability.heldCount, 10);
  assert.equal(availability.remaining, 0);
});

test('AC-02 & AC-04: DOKU webhook 5x replay is idempotent, issues Ed25519 multi-entitlement & balanced PBJT ledger', async () => {
  const catalog = new CatalogService();
  const capacity = new CapacityService();
  const audit = new AuditService();
  const orders = new OrdersService(catalog, capacity, audit);

  capacity.setQuota({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    scopeType: 'DESTINATION',
    scopeId: DEMO_THEME_PARK_IDS.destinationId,
    visitDate: '2026-12-05',
    totalCapacity: 100,
  });

  const order = await orders.createOnlineOrder({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    visitDate: '2026-12-05',
    items: [{ productId: 'prod-htp-allin', quantity: 2 }],
    paymentMethod: 'QRIS',
    idempotencyKey: 'idem-htp-001',
    onlineAdminFeeMode: 'BUYER_PAID',
    onlineAdminFeeMinor: 3_500,
  });

  const clientId = 'BRN-DEMO-TEST';
  const secretKey = 'SK-DEMO-TEST';
  const targetPath = '/api/v1/webhooks/payments/doku';
  const dokuAdapter = new DokuPaymentAdapter({
    clientId,
    secretKey,
    baseUrl: 'https://api-sandbox.doku.com',
  });

  const webhook = makeSignedDokuWebhook(
    order.invoiceNumber,
    order.quote.payableTotalMinor,
    clientId,
    secretKey,
    targetPath,
  );

  // Replay 5 times
  for (let i = 0; i < 5; i++) {
    const res = await orders.processDokuWebhook({
      headers: webhook.headers,
      rawBody: webhook.rawBody,
      requestTargetPath: targetPath,
      dokuAdapter,
    });
    assert.equal(res.status, 'PAID');
    assert.equal(res.idempotentReplay, i > 0);
  }

  const paid = orders.getOrder(order.id, DEMO_THEME_PARK_IDS.organizationId)!;
  assert.equal(paid.tickets.length, 2);
  assert.equal(paid.tickets[0]!.entitlements.length, 31); // GATE_MAIN + all 30 rides (Paket All-In)

  // Verify Ed25519 QR signature with server public key
  const { publicKeyPem } = orders.getServerPublicKey();
  const verified = verifyQrTicketEd25519(paid.tickets[0]!.qrTokenSigned, publicKeyPem);
  assert.equal(verified.valid, true);

  // Verify ledger balances exact payable total (Net Revenue across 3 cost centers + PBJT + Admin Fee)
  const ledgerSum = paid.ledgerEntries.reduce((s, e) => s + e.amountMinor, 0);
  assert.equal(ledgerSum, paid.quote.payableTotalMinor);
});

test('AC-03: Late DOKU webhook after hold expiry with 0 quota transitions to OVERBOOKED_REVIEW then Manager overrides', async () => {
  const catalog = new CatalogService();
  const capacity = new CapacityService();
  const audit = new AuditService();
  const orders = new OrdersService(catalog, capacity, audit);

  const t0 = Date.UTC(2026, 11, 3, 8, 0, 0);
  capacity.setQuota({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    scopeType: 'DESTINATION',
    scopeId: DEMO_THEME_PARK_IDS.destinationId,
    visitDate: '2026-12-06',
    totalCapacity: 1,
  });

  // Visitor A holds the last 1 slot via QRIS (15 min TTL)
  const orderA = await orders.createOnlineOrder({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    visitDate: '2026-12-06',
    items: [{ productId: 'prod-htp-entrance', quantity: 1 }],
    paymentMethod: 'QRIS',
    idempotencyKey: 'idem-late-A',
    nowMs: t0,
  });

  // 16 minutes later: Visitor A's hold expires, Visitor B takes and pays for the last slot
  const t16 = t0 + 16 * 60 * 1000;
  const orderB = await orders.createOnlineOrder({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    visitDate: '2026-12-06',
    items: [{ productId: 'prod-htp-entrance', quantity: 1 }],
    paymentMethod: 'QRIS',
    idempotencyKey: 'idem-fast-B',
    nowMs: t16,
  });

  const clientId = 'BRN-DEMO-TEST';
  const secretKey = 'SK-DEMO-TEST';
  const targetPath = '/api/v1/webhooks/payments/doku';
  const dokuAdapter = new DokuPaymentAdapter({
    clientId,
    secretKey,
    baseUrl: 'https://api-sandbox.doku.com',
  });

  // Visitor B pays first
  const whB = makeSignedDokuWebhook(
    orderB.invoiceNumber,
    orderB.quote.payableTotalMinor,
    clientId,
    secretKey,
    targetPath,
  );
  const resB = await orders.processDokuWebhook({
    headers: whB.headers,
    rawBody: whB.rawBody,
    requestTargetPath: targetPath,
    dokuAdapter,
    nowMs: t16 + 1000,
  });
  assert.equal(resB.status, 'PAID');

  // Visitor A's delayed DOKU webhook arrives at t16 + 5s (quota = 0)
  const whA = makeSignedDokuWebhook(
    orderA.invoiceNumber,
    orderA.quote.payableTotalMinor,
    clientId,
    secretKey,
    targetPath,
  );
  const resA = await orders.processDokuWebhook({
    headers: whA.headers,
    rawBody: whA.rawBody,
    requestTargetPath: targetPath,
    dokuAdapter,
    nowMs: t16 + 5000,
  });
  assert.equal(resA.status, 'OVERBOOKED_REVIEW');
  assert.equal(orders.listOverbookedOrders(DEMO_THEME_PARK_IDS.organizationId).length, 1);

  // Destination Manager approves capacity override -> tickets issued cleanly
  const resolved = await orders.resolveOverbookedOrder({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    orderId: orderA.id,
    decision: 'APPROVE_OVERRIDE',
    supervisorUserId: 'mgr-demo-01',
    reasonCode: 'LATE_DOKU_WEBHOOK_APPROVED',
  });
  assert.equal(resolved.status, 'PAID');
  assert.equal(resolved.tickets.length, 1);
});

test('DOKU SNAP webhook verifies BI-SNAP HMAC-SHA512 signature and idempotently settles POS QRIS', async () => {
  const catalog = new CatalogService();
  const capacity = new CapacityService();
  const audit = new AuditService();
  const orders = new OrdersService(catalog, capacity, audit);

  orders.savePosQrisSession({
    invoiceNumber: 'POS-QRIS-20261204-01',
    referenceNo: 'DOKU-SNAP-REF-01',
    amountMinor: 75_000,
    qrContent: '00020101021226610014ID.CO.DOKU.WWW',
    expiresAtIso: '2026-12-04T10:15:00+07:00',
    status: 'PENDING',
    provider: 'DOKU_SNAP',
    dokuMode: 'LIVE_SANDBOX',
  });

  const clientSecret = 'SK-SANDBOX-SNAP-TEST';
  const accessToken = 'snap-b2b-token-123';
  const endpointPath = '/api/v1/webhooks/payments/doku-snap';
  const timestamp = '2026-12-04T10:02:00+07:00';
  const rawBody = JSON.stringify({
    originalPartnerReferenceNo: 'POS-QRIS-20261204-01',
    originalReferenceNo: 'DOKU-SNAP-REF-01',
    latestTransactionStatus: '00',
    amount: { value: '75000.00', currency: 'IDR' },
  });

  const signature = signSnapSymmetricTransaction({
    httpMethod: 'POST',
    endpointUrl: endpointPath,
    accessToken,
    rawMinifiedBody: rawBody,
    timestamp,
    clientSecret,
  });

  const snapAdapter = new DokuSnapAdapter({
    clientId: 'BRN-0207-1790563060322',
    clientSecret,
    privateKeyPem: '',
    baseUrl: 'https://api-sandbox.doku.com',
  });

  const first = await orders.processDokuSnapWebhook({
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'X-TIMESTAMP': timestamp,
      'X-SIGNATURE': signature,
    },
    rawBody,
    endpointPath,
    snapAdapter,
  });
  assert.equal(first.responseCode, '2005200');
  assert.equal(first.status, 'PAID');
  assert.equal(first.idempotentReplay, false);

  const replay = await orders.processDokuSnapWebhook({
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'X-TIMESTAMP': timestamp,
      'X-SIGNATURE': signature,
    },
    rawBody,
    endpointPath,
    snapAdapter,
  });
  assert.equal(replay.status, 'PAID');
  assert.equal(replay.idempotentReplay, true);
});
