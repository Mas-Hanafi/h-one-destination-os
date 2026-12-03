import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateWebCryptoEd25519KeyPair,
  signQrPayloadWebCrypto,
} from '@hone/domain';
import {
  generateEd25519KeyPair,
  hashSecret,
  signQrTicketEd25519,
} from '../../common/crypto.ts';
import { AuditService } from '../audit/audit.service.ts';
import { AuthService } from '../auth/auth.service.ts';
import type { ScopedRoleAssignment } from '../auth/rbac.types.ts';
import { DEMO_THEME_PARK_IDS } from '../catalog/catalog.service.ts';
import { ShiftsService } from '../shifts/shifts.service.ts';
import { AdmissionService } from './admission.service.ts';

test('AC-04 & AC-05: Offline POS Ed25519 multi-entitlement QR validates across attractions, enforces anti-passback & Group Master 40 pax', () => {
  const auth = new AuthService();
  const audit = new AuditService();
  const admission = new AdmissionService(auth, audit);

  // Paired POS Loket 1 generates its own Ed25519 keypair and syncs public key to Gate Scanner
  const posDeviceKey = generateEd25519KeyPair();
  admission.registerVenueSigningKey({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    keyId: posDeviceKey.keyId,
    publicKeyPem: posDeviceKey.publicKeyPem,
    deviceId: 'pos-loket-01',
    status: 'ACTIVE',
  });

  // 1. Offline POS mints Paket Terusan Seru (3 entitlements, Aqua Splash has 5m anti-passback & 2 uses)
  const terusanQr = signQrTicketEd25519(
    {
      v: 1,
      tid: '0195f001-0000-7000-8000-000000000001',
      oid: DEMO_THEME_PARK_IDS.organizationId,
      did: DEMO_THEME_PARK_IDS.destinationId,
      kid: posDeviceKey.keyId,
      d: '2026-12-05',
      m: 'I',
      e: [
        ['GATE_MAIN', 1, 0],
        ['SKY_COASTER', 1, 0],
        ['AQUA_SPLASH', 2, 5],
      ],
      iat: 1796285400,
    },
    posDeviceKey.privateKeyPem,
  );

  const t0 = Date.UTC(2026, 11, 5, 9, 0, 0);

  // Scan at Gerbang Utama -> ACCEPTED
  const gate1 = admission.validateAndAdmitQr({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    attractionCode: 'GATE_MAIN',
    qrToken: terusanQr,
    currentDateYmd: '2026-12-05',
    idempotencyKey: 'scan-gate-1',
    nowMs: t0,
  });
  assert.equal(gate1.admitted, true);
  assert.equal(gate1.code, 'ACCEPTED');

  // Re-scan at Gerbang Utama with new scan event -> REJECTED_ALREADY_USED
  const gateDup = admission.validateAndAdmitQr({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    attractionCode: 'GATE_MAIN',
    qrToken: terusanQr,
    currentDateYmd: '2026-12-05',
    idempotencyKey: 'scan-gate-2',
    nowMs: t0 + 10_000,
  });
  assert.equal(gateDup.admitted, false);
  assert.equal(gateDup.code, 'REJECTED_ALREADY_USED');

  // Scan at Sky Coaster -> ACCEPTED independently!
  const sky1 = admission.validateAndAdmitQr({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    attractionCode: 'SKY_COASTER',
    qrToken: terusanQr,
    currentDateYmd: '2026-12-05',
    nowMs: t0 + 60_000,
  });
  assert.equal(sky1.admitted, true);

  // Scan Aqua Splash twice within 1 minute -> 2nd blocked by 5-minute Anti-Passback
  const w1 = admission.validateAndAdmitQr({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    attractionCode: 'AQUA_SPLASH',
    qrToken: terusanQr,
    currentDateYmd: '2026-12-05',
    nowMs: t0 + 120_000,
  });
  assert.equal(w1.admitted, true);

  const wTooSoon = admission.validateAndAdmitQr({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    attractionCode: 'AQUA_SPLASH',
    qrToken: terusanQr,
    currentDateYmd: '2026-12-05',
    nowMs: t0 + 180_000, // only 1 minute later
  });
  assert.equal(wTooSoon.admitted, false);
  assert.equal(wTooSoon.code, 'REJECTED_ANTIPASSBACK');

  // 2. Group Master QR (40 pax): admits 25 + 15, rejects pax #41
  const groupQr = signQrTicketEd25519(
    {
      v: 1,
      tid: '0195f001-0000-7000-8000-000000000040',
      oid: DEMO_THEME_PARK_IDS.organizationId,
      did: DEMO_THEME_PARK_IDS.destinationId,
      kid: posDeviceKey.keyId,
      d: '2026-12-05',
      m: 'G',
      e: [['GATE_MAIN', 40, 0]],
      iat: 1796285400,
    },
    posDeviceKey.privateKeyPem,
  );

  assert.equal(
    admission.validateAndAdmitQr({
      organizationId: DEMO_THEME_PARK_IDS.organizationId,
      destinationId: DEMO_THEME_PARK_IDS.destinationId,
      attractionCode: 'GATE_MAIN',
      qrToken: groupQr,
      currentDateYmd: '2026-12-05',
      paxCount: 25,
    }).admitted,
    true,
  );
  assert.equal(
    admission.validateAndAdmitQr({
      organizationId: DEMO_THEME_PARK_IDS.organizationId,
      destinationId: DEMO_THEME_PARK_IDS.destinationId,
      attractionCode: 'GATE_MAIN',
      qrToken: groupQr,
      currentDateYmd: '2026-12-05',
      paxCount: 15,
    }).admitted,
    true,
  );
  const pax41 = admission.validateAndAdmitQr({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    attractionCode: 'GATE_MAIN',
    qrToken: groupQr,
    currentDateYmd: '2026-12-05',
    paxCount: 1,
  });
  assert.equal(pax41.admitted, false);
  assert.equal(pax41.code, 'REJECTED_ALREADY_USED');
});

test('AC-07: Partially-used ticket rejects full refund, issues Rain-Check, enforces Reprint #1 watermark, and Blind Shift hides expected cash', () => {
  const auth = new AuthService();
  const audit = new AuditService();
  const admission = new AdmissionService(auth, audit);
  const shifts = new ShiftsService(audit);

  const key = generateEd25519KeyPair();
  admission.registerVenueSigningKey({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    keyId: key.keyId,
    publicKeyPem: key.publicKeyPem,
    status: 'ACTIVE',
  });

  const ticketId = '0195f001-0000-7000-8000-000000000077';
  const qr = signQrTicketEd25519(
    {
      v: 1,
      tid: ticketId,
      oid: DEMO_THEME_PARK_IDS.organizationId,
      did: DEMO_THEME_PARK_IDS.destinationId,
      kid: key.keyId,
      d: '2026-12-05',
      m: 'I',
      e: [
        ['GATE_MAIN', 1, 0],
        ['AQUA_SPLASH', 1, 0],
      ],
      iat: 1796285400,
    },
    key.privateKeyPem,
  );

  // Visitor enters Main Gate, then rain closes Aqua Splash
  admission.validateAndAdmitQr({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    attractionCode: 'GATE_MAIN',
    qrToken: qr,
    currentDateYmd: '2026-12-05',
  });

  const supPinHash = hashSecret('778899');
  const supAssignments: ScopedRoleAssignment[] = [
    {
      organizationId: DEMO_THEME_PARK_IDS.organizationId,
      destinationId: DEMO_THEME_PARK_IDS.destinationId,
      roleCode: 'OPERATIONS_SUPERVISOR',
    },
  ];

  // Full refund MUST be rejected for partially-used ticket
  const refundToken = auth.issueSupervisorOverrideToken({
    supervisorUserId: 'sup-01',
    storedPinHash: supPinHash,
    submittedPin: '778899',
    assignments: supAssignments,
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    action: 'ORDER_REFUND',
    entityId: ticketId,
    reasonCode: 'RAIN_REQUEST',
  }).overrideToken;
  assert.throws(() =>
    admission.refundUnusedTicket({
      organizationId: DEMO_THEME_PARK_IDS.organizationId,
      ticketId,
      supervisorOverrideToken: refundToken,
    }),
  );

  // Rain-Check Voucher succeeds for remaining Aqua Splash entitlement
  const rainCheckToken = auth.issueSupervisorOverrideToken({
    supervisorUserId: 'sup-01',
    storedPinHash: supPinHash,
    submittedPin: '778899',
    assignments: supAssignments,
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    action: 'RAIN_CHECK_ISSUE',
    entityId: ticketId,
    reasonCode: 'HEAVY_RAIN_AQUA_SPLASH_CLOSED',
  }).overrideToken;
  const voucher = admission.issueRainCheckVoucher({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    ticketId,
    supervisorOverrideToken: rainCheckToken,
    validUntilYmd: '2026-12-12',
  });
  assert.equal(voucher.remainingEntitlements.length, 1);
  assert.equal(voucher.remainingEntitlements[0]!.attractionCode, 'AQUA_SPLASH');

  // Reprint fails without supervisor token, succeeds with REPRINT #1 watermark with token
  assert.throws(() =>
    admission.reprintTicket({ organizationId: DEMO_THEME_PARK_IDS.organizationId, ticketId }),
  );
  const reprintToken = auth.issueSupervisorOverrideToken({
    supervisorUserId: 'sup-01',
    storedPinHash: supPinHash,
    submittedPin: '778899',
    assignments: supAssignments,
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    action: 'TICKET_REPRINT',
    entityId: ticketId,
    reasonCode: 'PRINTER_PAPER_JAM',
  }).overrideToken;
  const reprint = admission.reprintTicket({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    ticketId,
    supervisorOverrideToken: reprintToken,
  });
  assert.equal(reprint.watermark, 'REPRINT #1');

  // Blind Shift Closing hides expectedCashMinor from cashier view
  const opened = shifts.openShift({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    outletId: 'loket-01',
    cashierUserId: 'cashier-01',
    openingFloatMinor: 500_000,
  });
  shifts.recordShiftSale(DEMO_THEME_PARK_IDS.organizationId, opened.id, 150_000, true);
  const cashierView = shifts.getCashierView(DEMO_THEME_PARK_IDS.organizationId, opened.id);
  assert.equal('expectedCashMinor' in cashierView, false);

  shifts.submitBlindClosing({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    shiftId: opened.id,
    actualCashMinor: 645_000, // short Rp 5.000
  });
  const mgrView = shifts.getManagerReconciliationView(DEMO_THEME_PARK_IDS.organizationId, opened.id);
  assert.equal(mgrView.expectedCashMinor, 650_000);
  assert.equal(mgrView.varianceMinor, -5_000);
});

test('Cross-Runtime Crypto: Browser WebCrypto Ed25519 signed QR verifies identically inside NestJS AdmissionService (node:crypto)', async () => {
  const auth = new AuthService();
  const audit = new AuditService();
  const admission = new AdmissionService(auth, audit);

  // Simulate Browser POS Terminal generating non-extractable WebCrypto Ed25519 keypair
  const browserKey = await generateWebCryptoEd25519KeyPair();
  admission.registerVenueSigningKey({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    keyId: browserKey.keyId,
    publicKeyPem: browserKey.publicKeyPem,
    deviceId: 'pos-browser-pwa-01',
    status: 'ACTIVE',
  });

  // Browser POS signs QR offline using WebCrypto
  const qrToken = await signQrPayloadWebCrypto(
    {
      v: 1,
      tid: '0195f001-0000-7000-8000-000000000888',
      oid: DEMO_THEME_PARK_IDS.organizationId,
      did: DEMO_THEME_PARK_IDS.destinationId,
      kid: browserKey.keyId,
      d: '2026-12-05',
      m: 'I',
      e: [
        ['GATE_MAIN', 1, 0],
        ['R01', 1, 0],
      ],
      iat: 1796285400,
    },
    browserKey.privateKey,
  );

  // NestJS API verifies using node:crypto Ed25519
  const scan = admission.validateAndAdmitQr({
    organizationId: DEMO_THEME_PARK_IDS.organizationId,
    destinationId: DEMO_THEME_PARK_IDS.destinationId,
    attractionCode: 'R01',
    qrToken,
    currentDateYmd: '2026-12-05',
  });
  assert.equal(scan.admitted, true);
  assert.equal(scan.code, 'ACCEPTED');
});
