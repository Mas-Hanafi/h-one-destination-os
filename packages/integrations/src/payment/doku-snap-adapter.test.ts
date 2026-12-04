import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { generateKeyPairSync } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import {
  DokuSnapAdapter,
  formatSnapAmountValue,
  formatSnapTimestamp,
  minifySnapJson,
  signSnapSymmetricTransaction,
  verifySnapAsymmetricB2B,
} from './doku-snap-adapter.ts';

test('DokuSnapAdapter formatting helpers match BI-SNAP spec', () => {
  assert.equal(formatSnapAmountValue(75_000), '75000.00');
  assert.equal(formatSnapAmountValue(185_000), '185000.00');
  const ts = formatSnapTimestamp(new Date('2026-12-04T02:50:12.456Z'), 420);
  assert.equal(ts, '2026-12-04T09:50:12+07:00');
});

test('DokuSnapAdapter executes full BI-SNAP B2B RSA-2048 OAuth + HMAC-SHA512 QRIS Generate/Query + caches token', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const clientId = 'BRN-0207-1790563060322';
  const clientSecret = 'SK-SANDBOX-TEST-SECRET-KEY';
  const issuedAccessToken = 'eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.doku-snap-demo-token';
  let oauthCallCount = 0;

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c as Buffer));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const reqUrl = req.url ?? '/';

      if (req.method === 'POST' && reqUrl === '/authorization/v1/access-token/b2b') {
        oauthCallCount += 1;
        const xClientKey = String(req.headers['x-client-key'] ?? '');
        const xTimestamp = String(req.headers['x-timestamp'] ?? '');
        const xSignature = String(req.headers['x-signature'] ?? '');

        const ok =
          xClientKey === clientId &&
          verifySnapAsymmetricB2B(xClientKey, xTimestamp, xSignature, publicKey);

        if (!ok) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ responseCode: '4017300', responseMessage: 'Invalid Signature' }));
          return;
        }

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            responseCode: '2007300',
            responseMessage: 'Successful',
            accessToken: issuedAccessToken,
            tokenType: 'Bearer',
            expiresIn: '900',
          }),
        );
        return;
      }

      // Verify transactional BI-SNAP HMAC-SHA512 signature for all /snap-adapter/* routes
      const auth = String(req.headers['authorization'] ?? '');
      const xPartnerId = String(req.headers['x-partner-id'] ?? '');
      const xExternalId = String(req.headers['x-external-id'] ?? '');
      const xTimestamp = String(req.headers['x-timestamp'] ?? '');
      const channelId = String(req.headers['channel-id'] ?? '');
      const xSignature = String(req.headers['x-signature'] ?? '');

      const expectedSig = signSnapSymmetricTransaction({
        httpMethod: req.method ?? 'POST',
        endpointUrl: reqUrl,
        accessToken: auth.replace(/^Bearer\s+/i, ''),
        rawMinifiedBody: minifySnapJson(rawBody),
        timestamp: xTimestamp,
        clientSecret,
      });

      if (
        auth !== `Bearer ${issuedAccessToken}` ||
        xPartnerId !== clientId ||
        !/^\d+$/.test(xExternalId) ||
        channelId !== 'H2H' ||
        xSignature !== expectedSig
      ) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ responseCode: '4014700', responseMessage: 'Unauthorized SNAP' }));
        return;
      }

      if (req.method === 'POST' && reqUrl === '/snap-adapter/b2b/v1.0/qr/qr-mpm-generate') {
        const parsed = JSON.parse(rawBody) as {
          partnerReferenceNo: string;
          amount: { value: string; currency: string };
          merchantId: string;
        };
        assert.equal(parsed.amount.value, '75000.00');
        assert.equal(parsed.amount.currency, 'IDR');

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            responseCode: '2004700',
            responseMessage: 'Successful',
            referenceNo: `DOKU-REF-${parsed.partnerReferenceNo}`,
            partnerReferenceNo: parsed.partnerReferenceNo,
            qrContent:
              '00020101021226610014ID.CO.DOKU.WWW01189360089900001234565204799653033605405750005802ID5917H ONE THEME PARK6011YOGYAKARTA6304ABCD',
          }),
        );
        return;
      }

      if (req.method === 'POST' && reqUrl === '/snap-adapter/b2b/v1.0/qr/qr-mpm-query') {
        const parsed = JSON.parse(rawBody) as {
          originalPartnerReferenceNo: string;
          originalReferenceNo?: string;
        };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            responseCode: '2005100',
            responseMessage: 'Successful',
            originalReferenceNo: parsed.originalReferenceNo ?? 'DOKU-REF-1',
            originalPartnerReferenceNo: parsed.originalPartnerReferenceNo,
            latestTransactionStatus: '00',
            amount: { value: '75000.00', currency: 'IDR' },
          }),
        );
        return;
      }

      res.writeHead(404);
      res.end();
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  try {
    const snap = new DokuSnapAdapter({
      clientId,
      clientSecret,
      privateKeyPem: privateKey,
      baseUrl: `http://127.0.0.1:${port}`,
      merchantId: 'M-HONE-DEMO-01',
    });

    const qris = await snap.generateDynamicQrisMpm({
      partnerReferenceNo: 'INV-POS-20261204-001',
      amountMinor: 75_000,
      expiryMinutes: 15,
      terminalId: 'POS-LOKET-01',
    });
    assert.equal(qris.provider, 'DOKU_SNAP');
    assert.equal(qris.partnerReferenceNo, 'INV-POS-20261204-001');
    assert.equal(qris.referenceNo, 'DOKU-REF-INV-POS-20261204-001');
    assert.match(qris.qrContent, /^000201/);

    const query = await snap.queryQrisStatus({
      originalPartnerReferenceNo: qris.partnerReferenceNo,
      originalReferenceNo: qris.referenceNo,
    });
    assert.equal(query.status, 'PAID');
    assert.equal(query.latestTransactionStatus, '00');
    assert.equal(query.amountMinor, 75_000);

    // B2B OAuth token must be cached across consecutive SNAP calls
    assert.equal(oauthCallCount, 1);

    // Inbound SNAP symmetric webhook verification
    const webhookPath = '/api/v1/webhooks/payments/doku-snap';
    const webhookBody = JSON.stringify({
      originalPartnerReferenceNo: qris.partnerReferenceNo,
      originalReferenceNo: qris.referenceNo,
      latestTransactionStatus: '00',
      amount: { value: '75000.00', currency: 'IDR' },
    });
    const webhookTs = '2026-12-04T09:55:00+07:00';
    const webhookSig = signSnapSymmetricTransaction({
      httpMethod: 'POST',
      endpointUrl: webhookPath,
      accessToken: issuedAccessToken,
      rawMinifiedBody: webhookBody,
      timestamp: webhookTs,
      clientSecret,
    });

    assert.equal(
      snap.verifySnapSymmetricWebhook({
        headers: {
          Authorization: `Bearer ${issuedAccessToken}`,
          'X-TIMESTAMP': webhookTs,
          'X-SIGNATURE': webhookSig,
        },
        rawBody: webhookBody,
        endpointPath: webhookPath,
      }),
      true,
    );

    assert.equal(
      snap.verifySnapSymmetricWebhook({
        headers: {
          Authorization: `Bearer ${issuedAccessToken}`,
          'X-TIMESTAMP': webhookTs,
          'X-SIGNATURE': webhookSig,
        },
        rawBody: webhookBody.replace('75000.00', '1000.00'),
        endpointPath: webhookPath,
      }),
      false,
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
