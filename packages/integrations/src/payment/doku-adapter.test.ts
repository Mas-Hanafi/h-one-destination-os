import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  DokuPaymentAdapter,
  buildDokuComponentSignature,
  computeDokuDigest,
  signDokuRequest,
} from './doku-adapter.ts';

test('DokuPaymentAdapter verifies authentic HMAC-SHA256 webhook and rejects tampered payload', () => {
  const clientId = 'BRN-0001-HTPDEMO';
  const secretKey = 'SK-TEST-SUPER-SECRET';
  const target = '/api/v1/webhooks/payments/doku';
  const rawBody = JSON.stringify({
    order: { invoice_number: 'INV-HTP-20261203-0001', amount: 150000 },
    transaction: { status: 'SUCCESS' },
  });

  const digest = computeDokuDigest(rawBody);
  const requestId = 'req-12345';
  const requestTimestamp = '2026-12-03T08:00:00Z';
  const signature = signDokuRequest(
    buildDokuComponentSignature({
      clientId,
      requestId,
      requestTimestamp,
      requestTarget: target,
      digestBase64: digest,
    }),
    secretKey,
  );

  const adapter = new DokuPaymentAdapter({
    clientId,
    secretKey,
    baseUrl: 'https://api-sandbox.doku.com',
  });

  assert.equal(
    adapter.verifyWebhook(
      {
        'Client-Id': clientId,
        'Request-Id': requestId,
        'Request-Timestamp': requestTimestamp,
        Signature: signature,
      },
      rawBody,
      target,
    ),
    true,
  );

  assert.equal(
    adapter.verifyWebhook(
      {
        'Client-Id': clientId,
        'Request-Id': requestId,
        'Request-Timestamp': requestTimestamp,
        Signature: signature,
      },
      rawBody.replace('150000', '1000'),
      target,
    ),
    false,
  );
});

test('DokuPaymentAdapter signs live Checkout POST and Status GET requests per DOKU HMAC spec', async () => {
  const clientId = 'BRN-DEMO-SANDBOX';
  const secretKey = 'SK-DEMO-SANDBOX-KEY';

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c as Buffer));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const reqUrl = req.url ?? '/';
      const incomingClientId = String(req.headers['client-id'] ?? '');
      const requestId = String(req.headers['request-id'] ?? '');
      const requestTimestamp = String(req.headers['request-timestamp'] ?? '');
      const incomingSig = String(req.headers['signature'] ?? '');

      const expectedSig = signDokuRequest(
        buildDokuComponentSignature({
          clientId: incomingClientId,
          requestId,
          requestTimestamp,
          requestTarget: reqUrl,
          digestBase64: req.method === 'POST' ? computeDokuDigest(rawBody) : undefined,
        }),
        secretKey,
      );

      if (incomingClientId !== clientId || incomingSig !== expectedSig) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'INVALID_SIGNATURE' }));
        return;
      }

      if (req.method === 'POST' && reqUrl === '/checkout/v1/payment') {
        const parsed = JSON.parse(rawBody) as { order: { invoice_number: string } };
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            response: {
              order: { invoice_number: parsed.order.invoice_number },
              payment: {
                url: `https://jokul.doku.com/checkout/link/${parsed.order.invoice_number}`,
                qr_string: '00020101021226610014ID.CO.DOKU.WWW',
                expired_date: '2026-12-03T09:15:00Z',
              },
            },
          }),
        );
        return;
      }

      if (req.method === 'GET' && reqUrl.startsWith('/orders/v1/status/')) {
        const inv = decodeURIComponent(reqUrl.replace('/orders/v1/status/', ''));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            order: { invoice_number: inv, amount: 150000 },
            transaction: { status: 'SUCCESS' },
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
    const adapter = new DokuPaymentAdapter({
      clientId,
      secretKey,
      baseUrl: `http://127.0.0.1:${port}`,
    });

    const checkout = await adapter.createCheckoutSession({
      invoiceNumber: 'INV-HTP-20261205-001',
      amountMinor: 150_000,
      currencyCode: 'IDR',
      customerName: 'Budi Santoso',
      customerPhone: '6281234567890',
      callbackReturnUrl: 'https://tickets.h-one-themepark.example/order/INV-HTP-20261205-001',
      expiryMinutes: 15,
    });
    assert.equal(checkout.providerInvoiceId, 'INV-HTP-20261205-001');
    assert.match(checkout.checkoutUrl, /INV-HTP-20261205-001/);

    const qris = await adapter.createDynamicQris({
      invoiceNumber: 'INV-POS-20261205-002',
      amountMinor: 75_000,
      expiryMinutes: 15,
    });
    assert.match(qris.qrisPayload, /^000201/);

    const status = await adapter.getTransactionStatus('INV-HTP-20261205-001');
    assert.equal(status.status, 'SUCCESS');
    assert.equal(status.amountMinor, 150_000);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
