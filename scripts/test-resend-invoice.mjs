#!/usr/bin/env node
/**
 * Live Resend + H ONE SaaS Hospitality Invoice PDF Smoke Test.
 * Usage:
 *   pnpm resend:test you@example.com
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ResendEmailAdapter,
  generateHoneInvoicePdf,
} from '../packages/integrations/src/index.ts';

const rootDir = resolve(import.meta.dirname, '..');
const envPath = resolve(rootDir, '.env');
if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envPath);
}

const recipient = process.argv[2]?.trim();
const apiKey = process.env.RESEND_API_KEY?.trim() ?? '';
const from = process.env.RESEND_FROM_EMAIL?.trim() || 'H ONE SaaS Hospitality <onboarding@resend.dev>';

const sampleInvoice = {
  invoiceNumber: `INV-HONE-${Date.now()}`,
  orderNumber: `ORD-20261205-DEMO01`,
  issuedAtIso: new Date().toISOString(),
  visitDate: '2026-12-05',
  destinationName: 'H One - Theme Park',
  npwpd: 'P.0.0000000.00.00',
  status: 'PAID',
  paymentMethod: 'QRIS',
  customerName: 'Demo Pengunjung H One',
  customerEmail: recipient || 'demo@example.com',
  customerPhone: '6281234567890',
  lines: [
    {
      name: 'Paket All-In 30 Wahana (H One - Theme Park)',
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
  magicOrderUrl: `${(process.env.STOREFRONT_PUBLIC_URL ?? 'http://localhost:3011').replace(/\/+$/, '')}/order/INV-HONE-DEMO`,
};

const pdfBytes = await generateHoneInvoicePdf(sampleInvoice);
const previewDir = resolve(rootDir, 'secrets');
mkdirSync(previewDir, { recursive: true });
const previewPdfPath = resolve(previewDir, 'sample-hone-invoice.pdf');
writeFileSync(previewPdfPath, pdfBytes);
console.log(`[Invoice PDF] Generated official H ONE letterhead invoice: ${previewPdfPath} (${pdfBytes.byteLength} bytes)`);

if (!apiKey || apiKey.includes('XXXX') || apiKey.includes('PASTE_YOUR')) {
  console.log('[Resend] RESEND_API_KEY belum diisi di .env — PDF lokal tetap sukses dibuat.');
  process.exit(0);
}

if (!recipient) {
  console.error('Usage: pnpm resend:test <recipient-email>');
  process.exit(1);
}

const resend = new ResendEmailAdapter({ apiKey, from });
try {
  const result = await resend.sendInvoiceEmail(sampleInvoice, { attachPdf: true });
  console.log('[Resend] OK! Email Invoice + PDF H ONE terkirim:', result);
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes('not verified') && !from.includes('onboarding@resend.dev')) {
    console.warn(`[Resend] Domain belum terverifikasi (${from}) — mencoba fallback sandbox onboarding@resend.dev...`);
    const emailMatch = from.match(/<([^>]+)>/);
    const replyTo = emailMatch?.[1];
    const fallback = new ResendEmailAdapter({
      apiKey,
      from: 'H ONE SaaS Hospitality <onboarding@resend.dev>',
      replyTo,
    });
    const result = await fallback.sendInvoiceEmail(sampleInvoice, { attachPdf: true });
    console.log('[Resend] OK via Sandbox Fallback! Email Invoice + PDF H ONE terkirim:', result);
  } else {
    throw err;
  }
}
