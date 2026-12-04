#!/usr/bin/env node
/**
 * Live DOKU Sandbox Smoke Test (Production-Parity Verification).
 * Tests both:
 *   1. DOKU Checkout (`POST /checkout/v1/payment`) -> returns live clickable Sandbox checkout URL
 *   2. DOKU Direct API SNAP (`POST /authorization/v1/access-token/b2b` + `POST /snap-adapter/b2b/v1.0/qr/qr-mpm-generate`)
 *
 * Usage:
 *   node scripts/test-doku-sandbox.mjs
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DokuPaymentAdapter, DokuSnapAdapter } from '../packages/integrations/src/index.ts';

const rootDir = resolve(import.meta.dirname, '..');
const envPath = resolve(rootDir, '.env');
if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

const clientId = process.env.DOKU_CLIENT_ID ?? '';
const secretKey = process.env.DOKU_SECRET_KEY ?? '';
const baseUrl = process.env.DOKU_BASE_URL ?? 'https://api-sandbox.doku.com';
const dokuEnv = process.env.DOKU_ENV ?? 'sandbox';
const privateKeyPath = resolve(rootDir, process.env.DOKU_SNAP_PRIVATE_KEY_PATH ?? './secrets/doku-snap-private.pem');

console.log(`=== H One Destination OS — DOKU ${dokuEnv.toUpperCase()} Smoke Test ===`);
console.log(`Base URL  : ${baseUrl}`);
console.log(`Client-Id : ${clientId || '(missing)'}`);

if (!clientId || !secretKey || secretKey.includes('XXXXX') || secretKey.includes('PASTE_YOUR')) {
  console.error('\n[ERROR] DOKU_SECRET_KEY belum diisi di .env!');
  console.error('Buka DOKU Sandbox Dashboard -> Integrations -> API Keys -> copy Secret Key ke .env');
  process.exit(1);
}

const invoice = `INV-HONE-DEMO-${Date.now()}`;

console.log('\n[1/2] Testing DOKU Checkout (POST /checkout/v1/payment)...');
try {
  const checkoutAdapter = new DokuPaymentAdapter({ clientId, secretKey, baseUrl });
  const session = await checkoutAdapter.createCheckoutSession({
    invoiceNumber: invoice,
    amountMinor: 185_000,
    currencyCode: 'IDR',
    customerName: 'Demo Pengunjung H One',
    customerEmail: 'demo@h-one-themepark.example',
    customerPhone: '6281234567890',
    callbackReturnUrl: `${process.env.STOREFRONT_PUBLIC_URL ?? 'http://localhost:3001'}/order/${invoice}`,
    expiryMinutes: 15,
    lineItems: [
      { name: 'Paket All-In 30 Wahana (H One - Theme Park)', priceMinor: 185_000, quantity: 1 },
    ],
  });
  console.log('  OK! Live DOKU Checkout URL:');
  console.log(`  ${session.checkoutUrl}`);
  console.log(`  Invoice : ${session.providerInvoiceId}`);
  console.log(`  Expires : ${session.expiresAtIso}`);
} catch (err) {
  console.error('  FAILED DOKU Checkout:', err instanceof Error ? err.message : err);
}

console.log('\n[2/2] Testing DOKU Direct API SNAP (B2B OAuth RSA-2048 + Dynamic QRIS MPM)...');
const privateKeyPem =
  process.env.DOKU_SNAP_PRIVATE_KEY_PEM?.replace(/\\n/g, '\n') ||
  (existsSync(privateKeyPath) ? readFileSync(privateKeyPath, 'utf8') : '');

if (!privateKeyPem) {
  console.error('  SKIPPED: RSA private key not found. Run: node scripts/generate-doku-snap-keys.mjs');
  process.exit(0);
}

try {
  const snapAdapter = new DokuSnapAdapter({
    clientId,
    clientSecret: secretKey,
    privateKeyPem,
    baseUrl,
    merchantId: process.env.DOKU_SNAP_MERCHANT_ID || clientId,
    channelId: process.env.DOKU_SNAP_CHANNEL_ID || 'H2H',
  });

  const token = await snapAdapter.getB2BAccessToken(true);
  console.log(`  OK! B2B Access Token obtained (expires in ${token.expiresInSeconds}s)`);

  const qris = await snapAdapter.generateDynamicQrisMpm({
    partnerReferenceNo: `SNAP-${Date.now()}`,
    amountMinor: 75_000,
    expiryMinutes: 15,
    terminalId: 'POS-LOKET-01',
  });
  console.log('  OK! Live SNAP Dynamic QRIS MPM generated:');
  console.log(`  Ref No     : ${qris.referenceNo}`);
  console.log(`  QR Payload : ${qris.qrContent.slice(0, 64)}... (${qris.qrContent.length} chars)`);
} catch (err) {
  console.error('  FAILED DOKU SNAP:', err instanceof Error ? err.message : err);
  console.error(
    '  Tip: Pastikan secrets/doku-snap-public.pem sudah di-upload ke DOKU Sandbox Dashboard -> Integrations -> SNAP Configuration.',
  );
}
