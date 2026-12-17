import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEMO_ALL_IN_PRODUCT,
  DEMO_THEME_PARK_IDS,
  generateWebCryptoEd25519KeyPair,
  signQrPayloadWebCrypto,
  verifyQrTokenWebCrypto,
} from '@hone/domain';

test('POS terminal mints offline Ed25519 H1T1 ticket and verifies with exported public PEM', async () => {
  const kp = await generateWebCryptoEd25519KeyPair();
  const token = await signQrPayloadWebCrypto(
    {
      v: 1,
      tid: 'pos-offline-test-1',
      oid: DEMO_THEME_PARK_IDS.organizationId,
      did: DEMO_THEME_PARK_IDS.destinationId,
      kid: kp.keyId,
      d: '2026-12-05',
      m: 'I',
      e: DEMO_ALL_IN_PRODUCT.entitlements,
      iat: Math.floor(Date.now() / 1000),
    },
    kp.privateKey,
  );

  assert.match(token, /^H1T1\./);
  const verified = await verifyQrTokenWebCrypto(token, kp.publicKeyPem);
  assert.equal(verified.valid, true);
  if (verified.valid) {
    assert.equal(verified.parsed.payload.tid, 'pos-offline-test-1');
  }
});
