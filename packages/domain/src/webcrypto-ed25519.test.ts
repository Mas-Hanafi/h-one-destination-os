import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateWebCryptoEd25519KeyPair,
  signQrPayloadWebCrypto,
  verifyQrTokenWebCrypto,
} from './webcrypto-ed25519.ts';
import { DEMO_THEME_PARK_IDS } from './demo-catalog.ts';

test('WebCrypto Ed25519 signs H1T1 QR token, verifies with SPKI PEM, and rejects forgery', async () => {
  const deviceKey = await generateWebCryptoEd25519KeyPair();
  assert.equal(deviceKey.privateKey.extractable, false);
  assert.match(deviceKey.publicKeyPem, /^-----BEGIN PUBLIC KEY-----/);

  const token = await signQrPayloadWebCrypto(
    {
      v: 1,
      tid: '0195f001-0000-7000-8000-000000000123',
      oid: DEMO_THEME_PARK_IDS.organizationId,
      did: DEMO_THEME_PARK_IDS.destinationId,
      kid: deviceKey.keyId,
      d: '2026-12-05',
      m: 'I',
      e: [
        ['GATE_MAIN', 1, 0],
        ['R01', 1, 0],
      ],
      iat: 1796285400,
    },
    deviceKey.privateKey,
  );

  const ok = await verifyQrTokenWebCrypto(token, deviceKey.publicKeyPem);
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.equal(ok.parsed.payload.kid, deviceKey.keyId);
    assert.equal(ok.parsed.payload.e.length, 2);
  }

  // Tamper payload -> MUST fail verification
  const parts = token.split('.');
  const badPayload = parts[1]!.slice(0, -1) + (parts[1]!.endsWith('A') ? 'B' : 'A');
  const forged = await verifyQrTokenWebCrypto(
    `${parts[0]}.${badPayload}.${parts[2]}`,
    deviceKey.publicKeyPem,
  );
  assert.equal(forged.valid, false);
});
