import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  generateHoneInvoicePdf,
  renderHoneInvoiceEmailHtml,
  type HoneInvoiceData,
} from './hone-invoice-template.ts';
import { ResendEmailAdapter } from '../notification/resend-adapter.ts';

const SAMPLE_INVOICE: HoneInvoiceData = {
  invoiceNumber: 'INV-ORD-20261205-AB12CD',
  orderNumber: 'ORD-20261205-AB12CD',
  issuedAtIso: '2026-12-04T10:15:00Z',
  visitDate: '2026-12-05',
  destinationName: 'H One - Theme Park',
  npwpd: 'P.0.0000000.00.00',
  status: 'PAID',
  paymentMethod: 'QRIS',
  customerName: 'Budi Santoso',
  customerEmail: 'budi@example.com',
  customerPhone: '6281234567890',
  lines: [
    {
      name: 'Paket All-In 30 Wahana',
      quantity: 2,
      unitPriceMinor: 185_000,
      subtotalMinor: 370_000,
    },
  ],
  subtotalGrossMinor: 370_000,
  discountTotalMinor: 37_000,
  netDppTotalMinor: 302_727,
  taxTotalMinor: 30_273,
  adminFeeMinor: 0,
  payableTotalMinor: 333_000,
  dokuCheckoutUrl: 'https://staging.doku.com/checkout-link-v2/demo',
  magicOrderUrl: 'http://localhost:3001/order/INV-ORD-20261205-AB12CD',
};

test('generateHoneInvoicePdf stamps live invoice + QR onto official H ONE SaaS Hospitality letterhead PDF', async () => {
  const pdfBytes = await generateHoneInvoicePdf(SAMPLE_INVOICE);
  assert.ok(pdfBytes.byteLength > 10_000, 'Generated PDF should contain letterhead + invoice + QR');
  const header = Buffer.from(pdfBytes.slice(0, 5)).toString('ascii');
  assert.equal(header, '%PDF-');

  const html = renderHoneInvoiceEmailHtml(SAMPLE_INVOICE);
  assert.match(html, /H ONE/);
  assert.match(html, /SaaS Hospitality/);
  assert.match(html, /Jl\. X Lorem ipsum dolor sit amet No\. 123/);
  assert.match(html, /Yogyakarta, Daerah Istimewa Yogyakarta 55881, Indonesia\./);
  assert.match(html, /PBJT Hiburan 10%/);
  assert.match(html, /Rp 333\.000/);
});

test('ResendEmailAdapter sends H ONE branded HTML invoice with Base64 PDF attachment via Resend REST API', async () => {
  let receivedAuth = '';
  let receivedBody: Record<string, unknown> | null = null;

  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c as Buffer));
    req.on('end', () => {
      receivedAuth = String(req.headers['authorization'] ?? '');
      receivedBody = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 're_email_demo_001' }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  try {
    const adapter = new ResendEmailAdapter({
      apiKey: 're_test_1234567890',
      from: 'H ONE SaaS Hospitality <onboarding@resend.dev>',
      baseUrl: `http://127.0.0.1:${port}`,
    });

    const sent = await adapter.sendInvoiceEmail(SAMPLE_INVOICE, { attachPdf: true });
    assert.ok(sent);
    assert.equal(sent.id, 're_email_demo_001');
    assert.equal(sent.attachedPdf, true);
    assert.equal(receivedAuth, 'Bearer re_test_1234567890');
    assert.ok(receivedBody);
    assert.deepEqual(receivedBody['to'], ['budi@example.com']);
    const attachments = receivedBody['attachments'] as Array<{
      filename: string;
      content: string;
      content_id?: string;
    }>;
    assert.equal(attachments.length, 2);
    const logoAtt = attachments.find((a) => a.content_id === 'hone-logo');
    const pdfAtt = attachments.find((a) => a.filename === 'Invoice-INV-ORD-20261205-AB12CD.pdf');
    assert.ok(logoAtt, 'Inline H ONE logo PNG attachment should be present');
    assert.ok(pdfAtt, 'PDF invoice attachment should be present');
    assert.match(String(receivedBody['html']), /cid:hone-logo/);
    const decodedHeader = Buffer.from(pdfAtt.content, 'base64').subarray(0, 5).toString('ascii');
    assert.equal(decodedHeader, '%PDF-');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
