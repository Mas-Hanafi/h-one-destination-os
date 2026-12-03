import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateEd25519KeyPair,
  hashSecret,
  signQrTicketEd25519,
  verifyQrTicketEd25519,
  verifySecret,
} from '../../common/crypto.ts';
import { hasScopedPermission, type ScopedRoleAssignment } from './rbac.types.ts';
import { AuthService } from './auth.service.ts';
import { AuditService } from '../audit/audit.service.ts';

test('Ed25519 offline POS ticket signing verifies cleanly and rejects tampering', () => {
  const { keyId, publicKeyPem, privateKeyPem } = generateEd25519KeyPair();

  const token = signQrTicketEd25519(
    {
      v: 1,
      tid: '0194f0a2-0000-7000-8000-000000000001',
      oid: '0194a001-0000-7000-8000-000000000001',
      did: '0194b001-0000-7000-8000-000000000001',
      kid: keyId,
      d: '2026-12-03',
      m: 'I',
      e: [
        ['GATE_MAIN', 1, 0],
        ['SKY_COASTER', 1, 0],
        ['AQUA_SPLASH', 1, 5],
      ],
      iat: 1796285400,
    },
    privateKeyPem,
  );

  const ok = verifyQrTicketEd25519(token, publicKeyPem);
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.equal(ok.parsed.payload.e.length, 3);
    assert.equal(ok.parsed.payload.kid, keyId);
  }

  // Tamper 1 character in payload segment
  const parts = token.split('.');
  const tamperedPayload =
    parts[1]!.slice(0, -1) + (parts[1]!.endsWith('A') ? 'B' : 'A');
  const tampered = `${parts[0]}.${tamperedPayload}.${parts[2]}`;
  const bad = verifyQrTicketEd25519(tampered, publicKeyPem);
  assert.equal(bad.valid, false);
});

test('Scoped RBAC enforces strict cross-tenant and cross-destination isolation', () => {
  const assignments: ScopedRoleAssignment[] = [
    {
      organizationId: 'org-demo-htp',
      destinationId: 'dest-h-one-theme-park',
      roleCode: 'DESTINATION_MANAGER',
    },
  ];

  // Allowed inside H One - Theme Park
  assert.equal(
    hasScopedPermission(assignments, 'security:supervisor_override', {
      organizationId: 'org-demo-htp',
      destinationId: 'dest-h-one-theme-park',
    }),
    true,
  );

  // Denied in sibling destination of same org
  assert.equal(
    hasScopedPermission(assignments, 'security:supervisor_override', {
      organizationId: 'org-demo-htp',
      destinationId: 'dest-other-park',
    }),
    false,
  );

  // Denied in different tenant org
  assert.equal(
    hasScopedPermission(assignments, 'security:supervisor_override', {
      organizationId: 'org-competitor',
      destinationId: 'dest-h-one-theme-park',
    }),
    false,
  );
});

test('Supervisor PIN override token is single-use, scoped, and rejects wrong PIN', () => {
  const auth = new AuthService();
  const pinHash = hashSecret('258914');
  assert.equal(verifySecret('258914', pinHash), true);
  assert.equal(verifySecret('000000', pinHash), false);

  const assignments: ScopedRoleAssignment[] = [
    {
      organizationId: 'org-demo-htp',
      destinationId: 'dest-h-one-theme-park',
      roleCode: 'OPERATIONS_SUPERVISOR',
    },
  ];

  const { overrideToken } = auth.issueSupervisorOverrideToken({
    supervisorUserId: 'sup-01',
    storedPinHash: pinHash,
    submittedPin: '258914',
    assignments,
    organizationId: 'org-demo-htp',
    destinationId: 'dest-h-one-theme-park',
    action: 'RAIN_CHECK_ISSUE',
    entityId: 'ticket-99',
    reasonCode: 'HEAVY_RAIN_RIDE_CLOSED',
  });

  // First consumption succeeds
  const claims = auth.consumeSupervisorOverrideToken(
    overrideToken,
    'RAIN_CHECK_ISSUE',
    'ticket-99',
    'org-demo-htp',
  );
  assert.equal(claims.supervisorUserId, 'sup-01');

  // Replay attempt fails
  assert.throws(() =>
    auth.consumeSupervisorOverrideToken(
      overrideToken,
      'RAIN_CHECK_ISSUE',
      'ticket-99',
      'org-demo-htp',
    ),
  );
});

test('AuditService rejects sensitive anti-fraud actions without supervisorUserId or reasonCode', () => {
  const audit = new AuditService();
  assert.throws(() =>
    audit.validateEntry({
      organizationId: 'org-demo-htp',
      action: 'TICKET_REPRINT',
      entityType: 'ticket',
      entityId: 'ticket-01',
    }),
  );

  assert.doesNotThrow(() =>
    audit.validateEntry({
      organizationId: 'org-demo-htp',
      supervisorUserId: 'sup-01',
      action: 'TICKET_REPRINT',
      entityType: 'ticket',
      entityId: 'ticket-01',
      reasonCode: 'THERMAL_PAPER_JAM',
    }),
  );
});

test('3-Track Auth: Email/Password login, Device Pairing one-time consumption, and 6-digit PIN login', () => {
  const auth = new AuthService();

  // Track 1: Back-office login
  const loginRes = auth.loginWithEmailPassword('owner@h-one-themepark.local', 'DemoOwner#2026');
  assert.ok(loginRes.accessToken.split('.').length === 3);
  assert.equal(loginRes.user.roles.includes('ORG_OWNER'), true);
  assert.throws(() => auth.loginWithEmailPassword('owner@h-one-themepark.local', 'wrong-pass'));

  // Track 2: Device Pairing code is strictly single-use
  const { plainCode } = auth.generatePairingCode();
  const { keyId, publicKeyPem } = generateEd25519KeyPair();
  const paired = auth.consumePairingCodeAndIssueDeviceToken({
    pairingCode: plainCode,
    deviceName: 'POS Loket 1',
    deviceType: 'POS_TERMINAL',
    keyId,
    publicKeyPem,
  });
  assert.ok(paired.deviceToken.split('.').length === 3);
  assert.throws(() =>
    auth.consumePairingCodeAndIssueDeviceToken({
      pairingCode: plainCode,
      deviceName: 'POS Rogue',
      deviceType: 'POS_TERMINAL',
      keyId,
      publicKeyPem,
    }),
  );

  // Track 2: Fast 6-digit cashier PIN login
  const pinRes = auth.loginWithPin(paired.organizationId, '123456');
  assert.equal(pinRes.staff.roles.includes('CASHIER'), true);
});
