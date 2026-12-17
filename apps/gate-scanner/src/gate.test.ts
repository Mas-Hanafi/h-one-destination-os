import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEMO_THEME_PARK_IDS,
  generateWebCryptoEd25519KeyPair,
  signQrPayloadWebCrypto,
  verifyQrTokenWebCrypto,
} from '@hone/domain';

test('Gate scanner verifies valid Ed25519 QR and rejects tampered tokens', async () => {
  const kp = await generateWebCryptoEd25519KeyPair();
  const token = await signQrPayloadWebCrypto(
    {
      v: 1,
      tid: 'gate-verify-test-1',
      oid: DEMO_THEME_PARK_IDS.organizationId,
      did: DEMO_THEME_PARK_IDS.destinationId,
      kid: kp.keyId,
      d: '2026-12-05',
      m: 'I',
      e: [['GATE_MAIN', 1, 15]],
      iat: Math.floor(Date.now() / 1000),
    },
    kp.privateKey,
  );

  const ok = await verifyQrTokenWebCrypto(token, kp.publicKeyPem);
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.deepEqual(ok.parsed.payload.e, [['GATE_MAIN', 1, 15]]);
  }

  const forged = `${token.slice(0, -4)}AAAA`;
  const bad = await verifyQrTokenWebCrypto(forged, kp.publicKeyPem);
  assert.equal(bad.valid, false);
});
