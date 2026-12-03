import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildTicketEmailHtml } from './email-smtp-adapter.ts';
import {
  createWhatsAppAdapter,
  normalizeIndonesianPhone,
} from './whatsapp-adapter.ts';

test('normalizeIndonesianPhone converts 08xx to 628xx and email HTML escapes XSS', () => {
  assert.equal(normalizeIndonesianPhone('0812-3456-7890'), '6281234567890');
  const html = buildTicketEmailHtml({
    orderNumber: 'ORD-01',
    guestName: '<script>alert(1)</script>',
    destinationName: 'H One - Theme Park',
    visitDate: '2026-12-05',
    magicOrderUrl: 'https://tickets.h-one-themepark.example/order/abc',
  });
  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('&lt;script&gt;'), true);
});

test('WhatsApp adapters (WABA Cloud & Fonnte) send properly formatted HTTP requests', async () => {
  const received: Array<{ url: string; auth: string; body: Record<string, unknown> }> = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c as Buffer));
    req.on('end', () => {
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      received.push({
        url: req.url ?? '/',
        auth: String(req.headers.authorization ?? ''),
        body,
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if ((req.url ?? '').includes('/messages')) {
        res.end(JSON.stringify({ messages: [{ id: 'wamid.test123' }] }));
      } else {
        res.end(JSON.stringify({ status: true, id: ['fonnte-999'] }));
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  try {
    const waba = createWhatsAppAdapter({
      provider: 'waba',
      apiUrl: `http://127.0.0.1:${port}`,
      wabaPhoneNumberId: '100200300',
      apiToken: 'waba-secret-token',
    });
    const r1 = await waba.sendTicketPass({
      orderNumber: 'ORD-HTP-01',
      guestName: 'Siti',
      destinationName: 'H One - Theme Park',
      visitDate: '2026-12-05',
      magicOrderUrl: 'https://tickets.h-one-themepark.example/order/tok1',
      recipientWhatsApp: '081299990000',
    });
    assert.equal(r1.externalMessageId, 'wamid.test123');
    assert.equal(received[0]!.url, '/100200300/messages');
    assert.equal(received[0]!.auth, 'Bearer waba-secret-token');
    assert.equal(received[0]!.body.to, '6281299990000');

    const fonnte = createWhatsAppAdapter({
      provider: 'fonnte',
      apiUrl: `http://127.0.0.1:${port}/send`,
      apiToken: 'fonnte-token',
    });
    const r2 = await fonnte.sendTicketPass({
      orderNumber: 'ORD-HTP-02',
      guestName: 'Andi',
      destinationName: 'H One - Theme Park',
      visitDate: '2026-12-05',
      magicOrderUrl: 'https://tickets.h-one-themepark.example/order/tok2',
      recipientWhatsApp: '085611112222',
    });
    assert.equal(r2.externalMessageId, 'fonnte-999');
    assert.equal(received[1]!.auth, 'fonnte-token');
    assert.equal(received[1]!.body.target, '6285611112222');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
