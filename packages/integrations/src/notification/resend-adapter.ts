import {
  generateHoneInvoicePdf,
  loadHoneLogoPngBase64,
  renderHoneInvoiceEmailHtml,
  renderHoneInvoiceText,
  type HoneInvoiceData,
} from '../invoice/hone-invoice-template.ts';
import type { NotificationAdapter, TicketDeliveryPayload } from './notification-adapter.ts';
import { buildTicketEmailHtml } from './email-smtp-adapter.ts';

export interface ResendEmailAdapterConfig {
  apiKey: string;
  from: string;
  baseUrl?: string;
  replyTo?: string;
  fetchImpl?: typeof fetch;
}

export interface ResendSendEmailResult {
  id: string;
  to: string;
  subject: string;
  attachedPdf: boolean;
}

/**
 * Production-Parity Resend Email Adapter (`POST https://api.resend.com/emails`).
 * - Sends automatic H ONE SaaS Hospitality branded HTML Invoice + attached A4 PDF letterhead
 * - Works with both Resend sandbox (`onboarding@resend.dev`) and verified custom domains
 */
export class ResendEmailAdapter implements NotificationAdapter {
  readonly channel = 'EMAIL_RESEND' as const;
  private readonly apiKey: string;
  private readonly from: string;
  private readonly baseUrl: string;
  private readonly replyTo?: string;
  private readonly fetchFn: typeof fetch;

  constructor(config: ResendEmailAdapterConfig) {
    this.apiKey = config.apiKey;
    this.from = config.from;
    this.baseUrl = (config.baseUrl ?? 'https://api.resend.com').replace(/\/+$/, '');
    this.replyTo = config.replyTo;
    this.fetchFn = config.fetchImpl ?? fetch;
  }

  private async postEmail(payload: {
    to: string;
    subject: string;
    html: string;
    text: string;
    attachments?: Array<{ filename: string; content: string; content_id?: string }>;
  }): Promise<{ id: string }> {
    const normalizedTo = payload.to.trim().toLowerCase();
    const body: Record<string, unknown> = {
      from: this.from,
      to: [normalizedTo],
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
    };
    if (this.replyTo) {
      body.reply_to = this.replyTo;
    }
    if (payload.attachments && payload.attachments.length > 0) {
      body.attachments = payload.attachments;
    }

    const res = await this.fetchFn(`${this.baseUrl}/emails`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Resend API failed (${res.status}): ${errText}`);
    }

    const json = (await res.json()) as { id?: string };
    return { id: json.id ?? 'resend-sent' };
  }

  async sendInvoiceEmail(
    invoice: HoneInvoiceData,
    options: { attachPdf?: boolean } = {},
  ): Promise<ResendSendEmailResult | null> {
    if (!invoice.customerEmail) {
      return null;
    }

    const attachPdf = options.attachPdf ?? true;
    const attachments: Array<{ filename: string; content: string; content_id?: string }> = [];

    const logoBase64 = loadHoneLogoPngBase64();
    if (logoBase64) {
      attachments.push({
        filename: 'hone-logo.png',
        content: logoBase64,
        content_id: 'hone-logo',
      });
    }

    if (attachPdf) {
      const pdfBytes = await generateHoneInvoicePdf(invoice);
      attachments.push({
        filename: `Invoice-${invoice.invoiceNumber}.pdf`,
        content: Buffer.from(pdfBytes).toString('base64'),
      });
    }

    const statusTag = invoice.status === 'PAID' ? 'LUNAS & E-Ticket' : 'Invoice Pembayaran';
    const subject = `[H ONE] ${statusTag} #${invoice.invoiceNumber} — ${invoice.destinationName}`;
    const result = await this.postEmail({
      to: invoice.customerEmail,
      subject,
      html: renderHoneInvoiceEmailHtml(invoice, {
        logoSrc: logoBase64 ? 'cid:hone-logo' : undefined,
      }),
      text: renderHoneInvoiceText(invoice),
      attachments,
    });

    return {
      id: result.id,
      to: invoice.customerEmail,
      subject,
      attachedPdf: attachPdf,
    };
  }

  async sendTicketPass(payload: TicketDeliveryPayload): Promise<{ externalMessageId?: string }> {
    if (!payload.recipientEmail) {
      return {};
    }
    const res = await this.postEmail({
      to: payload.recipientEmail,
      subject: `Tiket QR ${payload.destinationName} — #${payload.orderNumber}`,
      html: buildTicketEmailHtml(payload),
      text: `Halo ${payload.guestName}, tiket Anda (#${payload.orderNumber}) untuk tanggal ${payload.visitDate} siap diakses di: ${payload.magicOrderUrl}`,
    });
    return { externalMessageId: res.id };
  }
}
