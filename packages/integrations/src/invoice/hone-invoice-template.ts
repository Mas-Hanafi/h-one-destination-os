import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';

export interface HoneInvoiceLineItem {
  name: string;
  quantity: number;
  unitPriceMinor: number;
  subtotalMinor: number;
}

export interface HoneInvoiceData {
  invoiceNumber: string;
  orderNumber: string;
  issuedAtIso: string;
  visitDate: string;
  destinationName: string;
  npwpd: string;
  status: 'PAID' | 'PENDING_PAYMENT' | 'OVERBOOKED_REVIEW' | 'REFUNDED';
  paymentMethod: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  lines: HoneInvoiceLineItem[];
  subtotalGrossMinor: number;
  discountTotalMinor: number;
  netDppTotalMinor: number;
  taxTotalMinor: number;
  adminFeeMinor: number;
  payableTotalMinor: number;
  dokuCheckoutUrl?: string;
  magicOrderUrl?: string;
  qrPayload?: string;
}

export const HONE_LETTERHEAD_ADDRESS_LINE1 = 'Jl. X Lorem ipsum dolor sit amet No. 123,';
export const HONE_LETTERHEAD_ADDRESS_LINE2 =
  'Yogyakarta, Daerah Istimewa Yogyakarta 55881, Indonesia.';

function formatIdrPlain(amountMinor: number): string {
  const formatted = Math.round(amountMinor)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `Rp ${formatted}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveDefaultLetterheadPath(): string | null {
  const candidates = [
    resolve(import.meta.dirname, '../../assets/hone-invoice-letterhead.pdf'),
    resolve(process.cwd(), 'assets/hone-invoice-letterhead.pdf'),
    resolve(process.cwd(), 'apps/api/assets/hone-invoice-letterhead.pdf'),
    resolve(process.cwd(), 'packages/integrations/assets/hone-invoice-letterhead.pdf'),
    resolve(process.cwd(), '../../packages/integrations/assets/hone-invoice-letterhead.pdf'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

export function loadHoneLogoPngBase64(): string | null {
  const candidates = [
    resolve(import.meta.dirname, '../../assets/hone-logo.png'),
    resolve(process.cwd(), 'assets/hone-logo.png'),
    resolve(process.cwd(), 'apps/api/assets/hone-logo.png'),
    resolve(process.cwd(), 'packages/integrations/assets/hone-logo.png'),
    resolve(process.cwd(), '../../packages/integrations/assets/hone-logo.png'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return readFileSync(candidate).toString('base64');
    }
  }
  return null;
}

function statusMeta(status: HoneInvoiceData['status']): {
  label: string;
  bgHex: string;
  textHex: string;
  pdfColor: ReturnType<typeof rgb>;
  pdfBg: ReturnType<typeof rgb>;
} {
  switch (status) {
    case 'PAID':
      return {
        label: 'LUNAS / PAID',
        bgHex: '#DCFCE7',
        textHex: '#166534',
        pdfColor: rgb(0.086, 0.396, 0.204),
        pdfBg: rgb(0.863, 0.988, 0.906),
      };
    case 'OVERBOOKED_REVIEW':
      return {
        label: 'PERLU REVIEW KUOTA',
        bgHex: '#FEF3C7',
        textHex: '#92400E',
        pdfColor: rgb(0.573, 0.251, 0.055),
        pdfBg: rgb(0.996, 0.953, 0.78),
      };
    case 'REFUNDED':
      return {
        label: 'REFUNDED',
        bgHex: '#FEE2E2',
        textHex: '#991B1B',
        pdfColor: rgb(0.6, 0.106, 0.106),
        pdfBg: rgb(0.996, 0.886, 0.886),
      };
    default:
      return {
        label: 'MENUNGGU PEMBAYARAN',
        bgHex: '#FEF3C7',
        textHex: '#92400E',
        pdfColor: rgb(0.573, 0.251, 0.055),
        pdfBg: rgb(0.996, 0.953, 0.78),
      };
  }
}

/**
 * Generates an official A4 PDF invoice stamped directly onto the H ONE SaaS Hospitality
 * letterhead template (`packages/integrations/assets/hone-invoice-letterhead.pdf`).
 */
export async function generateHoneInvoicePdf(
  data: HoneInvoiceData,
  letterheadPdfPath?: string,
): Promise<Uint8Array> {
  const templatePath = letterheadPdfPath ?? resolveDefaultLetterheadPath();
  let pdfDoc: PDFDocument;
  if (templatePath && existsSync(templatePath)) {
    pdfDoc = await PDFDocument.load(readFileSync(templatePath));
  } else {
    pdfDoc = await PDFDocument.create();
    pdfDoc.addPage([595.28, 841.89]);
  }

  const page = pdfDoc.getPage(0);
  const { width, height } = page.getSize();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const ink = rgb(0.06, 0.09, 0.16);
  const muted = rgb(0.39, 0.45, 0.55);
  const teal = rgb(0.05, 0.43, 0.43);
  const border = rgb(0.84, 0.88, 0.92);
  const rowAlt = rgb(0.965, 0.975, 0.985);
  const marginX = 48;
  const contentWidth = width - marginX * 2;
  const st = statusMeta(data.status);

  // 1. Invoice Title & Status Badge (placed cleanly below H ONE SaaS Hospitality header logo)
  let y = height - 118;
  page.drawText('INVOICE', {
    x: marginX,
    y,
    size: 20,
    font: fontBold,
    color: ink,
  });
  page.drawText(data.destinationName, {
    x: marginX,
    y: y - 16,
    size: 9.5,
    font: fontBold,
    color: teal,
  });

  const badgeText = st.label;
  const badgeTextW = fontBold.widthOfTextAtSize(badgeText, 9);
  const badgeW = badgeTextW + 20;
  const badgeH = 22;
  page.drawRectangle({
    x: width - marginX - badgeW,
    y: y - 2,
    width: badgeW,
    height: badgeH,
    color: st.pdfBg,
  });
  page.drawText(badgeText, {
    x: width - marginX - badgeW + 10,
    y: y + 5.5,
    size: 9,
    font: fontBold,
    color: st.pdfColor,
  });

  // Divider line
  y -= 28;
  page.drawLine({
    start: { x: marginX, y },
    end: { x: width - marginX, y },
    thickness: 1,
    color: border,
  });

  // 2. Two-column metadata block
  y -= 18;
  const rightColX = marginX + contentWidth * 0.52;

  page.drawText('DITAGIHKAN KEPADA', { x: marginX, y, size: 8, font: fontBold, color: muted });
  page.drawText('DETAIL TRANSAKSI', { x: rightColX, y, size: 8, font: fontBold, color: muted });

  y -= 15;
  page.drawText(data.customerName || 'Pengunjung H One Theme Park', {
    x: marginX,
    y,
    size: 10.5,
    font: fontBold,
    color: ink,
  });
  page.drawText(`No. Invoice : ${data.invoiceNumber}`, {
    x: rightColX,
    y,
    size: 9,
    font: fontBold,
    color: ink,
  });

  y -= 14;
  page.drawText(`Email    : ${data.customerEmail ?? '-'}`, {
    x: marginX,
    y,
    size: 9,
    font: fontRegular,
    color: muted,
  });
  page.drawText(`No. Order   : ${data.orderNumber}`, {
    x: rightColX,
    y,
    size: 9,
    font: fontRegular,
    color: muted,
  });

  y -= 13;
  page.drawText(`WhatsApp : ${data.customerPhone ?? '-'}`, {
    x: marginX,
    y,
    size: 9,
    font: fontRegular,
    color: muted,
  });
  page.drawText(`Tgl Terbit  : ${data.issuedAtIso.slice(0, 10)}`, {
    x: rightColX,
    y,
    size: 9,
    font: fontRegular,
    color: muted,
  });

  y -= 13;
  page.drawText(`Kunjungan: ${data.visitDate}`, {
    x: marginX,
    y,
    size: 9,
    font: fontBold,
    color: teal,
  });
  page.drawText(`Metode      : DOKU ${data.paymentMethod}  |  NPWPD: ${data.npwpd}`, {
    x: rightColX,
    y,
    size: 8.5,
    font: fontRegular,
    color: muted,
  });

  // 3. Itemized Ticket Table
  y -= 28;
  const colItemX = marginX + 10;
  const colQtyX = marginX + 275;
  const colUnitX = marginX + 330;
  const colSubX = marginX + 425;

  page.drawRectangle({
    x: marginX,
    y: y - 6,
    width: contentWidth,
    height: 24,
    color: ink,
  });
  page.drawText('DESKRIPSI TIKET / WAHANA', {
    x: colItemX,
    y: y + 2,
    size: 8.5,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText('QTY', {
    x: colQtyX,
    y: y + 2,
    size: 8.5,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText('HARGA SATUAN', {
    x: colUnitX,
    y: y + 2,
    size: 8.5,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText('SUBTOTAL', {
    x: colSubX,
    y: y + 2,
    size: 8.5,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  y -= 26;
  const maxLines = Math.min(data.lines.length, 10);
  for (let i = 0; i < maxLines; i++) {
    const line = data.lines[i]!;
    if (i % 2 === 1) {
      page.drawRectangle({
        x: marginX,
        y: y - 6,
        width: contentWidth,
        height: 22,
        color: rowAlt,
      });
    }
    const truncatedName = line.name.length > 42 ? `${line.name.slice(0, 39)}...` : line.name;
    page.drawText(truncatedName, {
      x: colItemX,
      y: y + 1,
      size: 9,
      font: fontRegular,
      color: ink,
    });
    page.drawText(String(line.quantity), {
      x: colQtyX + 6,
      y: y + 1,
      size: 9,
      font: fontBold,
      color: ink,
    });
    page.drawText(formatIdrPlain(line.unitPriceMinor), {
      x: colUnitX,
      y: y + 1,
      size: 9,
      font: fontRegular,
      color: ink,
    });
    page.drawText(formatIdrPlain(line.subtotalMinor), {
      x: colSubX,
      y: y + 1,
      size: 9,
      font: fontBold,
      color: ink,
    });
    y -= 22;
  }

  page.drawLine({
    start: { x: marginX, y: y + 10 },
    end: { x: width - marginX, y: y + 10 },
    thickness: 0.8,
    color: border,
  });

  // 4. Financial & PBJT Summary (right side) + QR Code Pass (left side)
  const summaryTopY = y - 10;
  const qrSource = data.qrPayload ?? data.dokuCheckoutUrl ?? data.magicOrderUrl ?? data.invoiceNumber;
  try {
    const qrPngBuffer = await QRCode.toBuffer(qrSource, {
      type: 'png',
      width: 180,
      margin: 1,
      errorCorrectionLevel: 'M',
    });
    const qrImage = await pdfDoc.embedPng(qrPngBuffer);
    const qrSize = 96;
    page.drawImage(qrImage, {
      x: marginX,
      y: summaryTopY - qrSize + 4,
      width: qrSize,
      height: qrSize,
    });
    page.drawText(
      data.status === 'PAID'
        ? 'Scan QR untuk E-Ticket / Gerbang'
        : 'Scan QR untuk Halaman Pembayaran',
      {
        x: marginX,
        y: summaryTopY - qrSize - 10,
        size: 7.5,
        font: fontBold,
        color: muted,
      },
    );
  } catch {
    // Non-fatal if QR image generation fails
  }

  const labelX = marginX + 245;
  const valX = marginX + 410;
  let sy = summaryTopY;

  const drawSummaryRow = (label: string, val: string, bold = false, color = ink) => {
    page.drawText(label, { x: labelX, y: sy, size: 9, font: bold ? fontBold : fontRegular, color });
    page.drawText(val, { x: valX, y: sy, size: 9, font: bold ? fontBold : fontRegular, color });
    sy -= 16;
  };

  drawSummaryRow('Subtotal Tiket', formatIdrPlain(data.subtotalGrossMinor));
  if (data.discountTotalMinor > 0) {
    drawSummaryRow('Diskon Promo', `- ${formatIdrPlain(data.discountTotalMinor)}`, false, teal);
  }
  drawSummaryRow('Penjualan Bersih (DPP)', formatIdrPlain(data.netDppTotalMinor), false, muted);
  drawSummaryRow('PBJT Hiburan 10% (UU HKPD)', formatIdrPlain(data.taxTotalMinor), false, muted);
  if (data.adminFeeMinor > 0) {
    drawSummaryRow('Biaya Layanan', formatIdrPlain(data.adminFeeMinor), false, muted);
  }

  sy -= 14;
  page.drawRectangle({
    x: labelX - 8,
    y: sy - 7,
    width: width - marginX - (labelX - 8),
    height: 26,
    color: teal,
  });
  page.drawText('TOTAL BAYAR', {
    x: labelX,
    y: sy + 2,
    size: 10,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText(formatIdrPlain(data.payableTotalMinor), {
    x: valX,
    y: sy + 2,
    size: 10.5,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  // Compliance note above letterhead Yogyakarta footer
  page.drawText(
    'Dokumen ini diterbitkan secara elektronik oleh H One Destination OS (tanpa data pribadi di dalam QR tiket sesuai UU PDP No. 27/2022).',
    {
      x: marginX,
      y: 102,
      size: 7.2,
      font: fontRegular,
      color: muted,
    },
  );

  return pdfDoc.save();
}

/**
 * Renders the matching H ONE SaaS Hospitality branded HTML invoice email for Resend / SMTP.
 * Uses email-safe table layout (Gmail/Outlook compatible) and embeds the official H ONE logo image.
 */
export function renderHoneInvoiceEmailHtml(
  data: HoneInvoiceData,
  options: { logoSrc?: string } = {},
): string {
  const st = statusMeta(data.status);
  const inlineLogoFallback = !options.logoSrc ? loadHoneLogoPngBase64() : null;
  const logoSrc =
    options.logoSrc ??
    (inlineLogoFallback ? `data:image/png;base64,${inlineLogoFallback}` : undefined);

  const logoHtml = logoSrc
    ? `<img src="${escapeHtml(logoSrc)}" alt="H ONE" width="136" style="display:block;margin:0 auto;height:auto;border:0;" />`
    : `<div style="font-size:32px;font-weight:900;letter-spacing:2px;color:#000000;line-height:1;">H ONE</div>`;
  const rowsHtml = data.lines
    .map(
      (line) => `
      <tr>
        <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;font-size:13px;color:#0F172A;">
          ${escapeHtml(line.name)}
        </td>
        <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;font-size:13px;text-align:center;color:#0F172A;">
          ${line.quantity}
        </td>
        <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;font-size:13px;text-align:right;color:#475569;">
          ${escapeHtml(formatIdrPlain(line.unitPriceMinor))}
        </td>
        <td style="padding:10px 12px;border-bottom:1px solid #E2E8F0;font-size:13px;text-align:right;font-weight:700;color:#0F172A;">
          ${escapeHtml(formatIdrPlain(line.subtotalMinor))}
        </td>
      </tr>`,
    )
    .join('');

  const ctaHtml =
    data.status !== 'PAID' && data.dokuCheckoutUrl
      ? `<a href="${escapeHtml(data.dokuCheckoutUrl)}" style="display:inline-block;padding:13px 26px;background:#0D6E6E;color:#FFFFFF;text-decoration:none;border-radius:10px;font-weight:700;font-size:14px;">
          Bayar Sekarang di DOKU Checkout &rarr;
        </a>`
      : data.magicOrderUrl
        ? `<a href="${escapeHtml(data.magicOrderUrl)}" style="display:inline-block;padding:13px 26px;background:#0D6E6E;color:#FFFFFF;text-decoration:none;border-radius:10px;font-weight:700;font-size:14px;">
            Buka &amp; Unduh E-Ticket QR &rarr;
          </a>`
        : '';

  return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>Invoice ${escapeHtml(data.invoiceNumber)} — H ONE SaaS Hospitality</title>
  </head>
  <body style="margin:0;padding:24px 12px;background:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0F172A;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:640px;margin:0 auto;background:#FFFFFF;border-radius:14px;overflow:hidden;border:1px solid #E2E8F0;">
      <!-- Letterhead Header: H ONE SaaS Hospitality -->
      <tr>
        <td style="padding:32px 32px 18px;text-align:center;border-bottom:1px solid #E2E8F0;">
          ${logoHtml}
          <div style="font-size:13px;font-weight:600;letter-spacing:0.6px;color:#334155;margin-top:8px;">
            SaaS Hospitality
          </div>
        </td>
      </tr>

      <!-- Title & Status -->
      <tr>
        <td style="padding:24px 32px 8px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="vertical-align:middle;">
                <div style="font-size:20px;font-weight:800;color:#0F172A;">INVOICE</div>
                <div style="font-size:13px;font-weight:600;color:#0D6E6E;margin-top:2px;">
                  ${escapeHtml(data.destinationName)}
                </div>
              </td>
              <td style="text-align:right;vertical-align:middle;">
                <span style="display:inline-block;padding:6px 12px;border-radius:999px;background:${st.bgHex};color:${st.textHex};font-size:11px;font-weight:800;letter-spacing:0.5px;">
                  ${escapeHtml(st.label)}
                </span>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- Metadata -->
      <tr>
        <td style="padding:12px 32px 18px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F8FAFC;border-radius:10px;border:1px solid #E2E8F0;">
            <tr>
              <td style="padding:14px 16px;width:50%;vertical-align:top;font-size:12.5px;line-height:1.6;">
                <div style="font-size:10.5px;font-weight:700;color:#64748B;text-transform:uppercase;">Ditagihkan Kepada</div>
                <div style="font-weight:700;color:#0F172A;font-size:14px;margin-top:2px;">${escapeHtml(data.customerName)}</div>
                <div style="color:#475569;">${escapeHtml(data.customerEmail ?? '-')}</div>
                <div style="color:#475569;">WA: ${escapeHtml(data.customerPhone ?? '-')}</div>
                <div style="color:#0D6E6E;font-weight:700;margin-top:4px;">Kunjungan: ${escapeHtml(data.visitDate)}</div>
              </td>
              <td style="padding:14px 16px;width:50%;vertical-align:top;font-size:12.5px;line-height:1.6;">
                <div style="font-size:10.5px;font-weight:700;color:#64748B;text-transform:uppercase;">Detail Transaksi</div>
                <div style="margin-top:2px;"><strong>Invoice:</strong> ${escapeHtml(data.invoiceNumber)}</div>
                <div><strong>Order:</strong> #${escapeHtml(data.orderNumber)}</div>
                <div><strong>Metode:</strong> DOKU ${escapeHtml(data.paymentMethod)}</div>
                <div style="color:#64748B;">NPWPD: ${escapeHtml(data.npwpd)}</div>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- Line Items Table -->
      <tr>
        <td style="padding:0 32px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
            <thead>
              <tr style="background:#0F172A;color:#FFFFFF;">
                <th style="padding:10px 12px;text-align:left;font-size:11px;text-transform:uppercase;">Deskripsi Tiket</th>
                <th style="padding:10px 12px;text-align:center;font-size:11px;text-transform:uppercase;">Qty</th>
                <th style="padding:10px 12px;text-align:right;font-size:11px;text-transform:uppercase;">Harga</th>
                <th style="padding:10px 12px;text-align:right;font-size:11px;text-transform:uppercase;">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </td>
      </tr>

      <!-- PBJT & Total Summary -->
      <tr>
        <td style="padding:4px 32px 24px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="width:45%;"></td>
              <td style="width:55%;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;line-height:1.8;">
                  <tr>
                    <td style="color:#475569;">Subtotal Tiket</td>
                    <td style="text-align:right;font-weight:600;">${escapeHtml(formatIdrPlain(data.subtotalGrossMinor))}</td>
                  </tr>
                  ${
                    data.discountTotalMinor > 0
                      ? `<tr>
                          <td style="color:#0D6E6E;">Diskon Promo</td>
                          <td style="text-align:right;color:#0D6E6E;font-weight:600;">- ${escapeHtml(formatIdrPlain(data.discountTotalMinor))}</td>
                        </tr>`
                      : ''
                  }
                  <tr>
                    <td style="color:#64748B;font-size:12px;">Penjualan Bersih (DPP)</td>
                    <td style="text-align:right;color:#64748B;font-size:12px;">${escapeHtml(formatIdrPlain(data.netDppTotalMinor))}</td>
                  </tr>
                  <tr>
                    <td style="color:#64748B;font-size:12px;">PBJT Hiburan 10% (UU HKPD)</td>
                    <td style="text-align:right;color:#64748B;font-size:12px;">${escapeHtml(formatIdrPlain(data.taxTotalMinor))}</td>
                  </tr>
                  <tr>
                    <td colspan="2" style="padding-top:10px;">
                      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0D6E6E;border-radius:8px;">
                        <tr>
                          <td align="left" style="padding:10px 14px;color:#FFFFFF;font-weight:800;font-size:14px;">
                            TOTAL BAYAR
                          </td>
                          <td align="right" style="padding:10px 14px;color:#FFFFFF;font-weight:800;font-size:14px;white-space:nowrap;">
                            ${escapeHtml(formatIdrPlain(data.payableTotalMinor))}
                          </td>
                        </tr>
                      </table>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>

      <!-- CTA & PDF Notice -->
      <tr>
        <td style="padding:0 32px 28px;text-align:center;">
          ${ctaHtml}
          <p style="margin:14px 0 0;font-size:12px;color:#64748B;">
            File <strong>Invoice PDF resmi berkop H ONE SaaS Hospitality</strong> telah dilampirkan pada email ini.
          </p>
        </td>
      </tr>

      <!-- Official Letterhead Footer -->
      <tr>
        <td style="padding:20px 32px 28px;text-align:center;background:#F8FAFC;border-top:1px solid #E2E8F0;font-size:12px;color:#334155;line-height:1.6;">
          <div style="font-weight:800;color:#0F172A;margin-bottom:2px;">Address:</div>
          <div>${escapeHtml(HONE_LETTERHEAD_ADDRESS_LINE1)}</div>
          <div>${escapeHtml(HONE_LETTERHEAD_ADDRESS_LINE2)}</div>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function renderHoneInvoiceText(data: HoneInvoiceData): string {
  const itemLines = data.lines
    .map((l) => `- ${l.quantity}x ${l.name} (${formatIdrPlain(l.subtotalMinor)})`)
    .join('\n');

  return [
    'H ONE — SaaS Hospitality',
    `INVOICE ${data.invoiceNumber} (${statusMeta(data.status).label})`,
    `Destinasi : ${data.destinationName}`,
    `Order     : #${data.orderNumber}`,
    `Nama      : ${data.customerName}`,
    `Kunjungan : ${data.visitDate}`,
    '',
    'Rincian Tiket:',
    itemLines,
    '',
    `DPP       : ${formatIdrPlain(data.netDppTotalMinor)}`,
    `PBJT 10%  : ${formatIdrPlain(data.taxTotalMinor)}`,
    `TOTAL     : ${formatIdrPlain(data.payableTotalMinor)}`,
    data.dokuCheckoutUrl ? `\nLink Pembayaran DOKU: ${data.dokuCheckoutUrl}` : '',
    data.magicOrderUrl ? `Link E-Ticket QR: ${data.magicOrderUrl}` : '',
    '',
    'Address:',
    HONE_LETTERHEAD_ADDRESS_LINE1,
    HONE_LETTERHEAD_ADDRESS_LINE2,
  ]
    .filter(Boolean)
    .join('\n');
}
