import nodemailer, { type Transporter } from 'nodemailer';
import type { NotificationAdapter, TicketDeliveryPayload } from './notification-adapter.ts';

export interface EmailSmtpConfig {
  host: string;
  port: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  from: string;
}

export function buildTicketEmailHtml(payload: TicketDeliveryPayload): string {
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  return `<!doctype html>
<html lang="id">
  <body style="font-family:sans-serif;background:#E8EEF3;padding:24px;color:#0F172A;">
    <div style="max-width:520px;margin:0 auto;background:#ECF1F6;border-radius:18px;padding:24px;border:1px solid #fff;">
      <h2 style="margin:0 0 8px;color:#0D6E6E;">${esc(payload.destinationName)}</h2>
      <p style="margin:0 0 16px;">Halo <strong>${esc(payload.guestName)}</strong>, tiket kunjungan Anda telah terbit!</p>
      <p style="margin:0 0 8px;">Order: <strong>#${esc(payload.orderNumber)}</strong></p>
      <p style="margin:0 0 16px;">Tanggal Kunjungan: <strong>${esc(payload.visitDate)}</strong></p>
      <a href="${esc(payload.magicOrderUrl)}" style="display:inline-block;padding:12px 20px;border-radius:12px;background:#0D6E6E;color:#fff;text-decoration:none;font-weight:700;">
        Buka &amp; Unduh Tiket QR
      </a>
    </div>
  </body>
</html>`;
}

export class EmailSmtpAdapter implements NotificationAdapter {
  readonly channel = 'EMAIL_SMTP' as const;
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(config: EmailSmtpConfig) {
    this.from = config.from;
    this.transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure ?? config.port === 465,
      auth: config.user ? { user: config.user, pass: config.pass ?? '' } : undefined,
    });
  }

  async sendTicketPass(payload: TicketDeliveryPayload): Promise<{ externalMessageId?: string }> {
    if (!payload.recipientEmail) {
      return {};
    }
    const info = await this.transporter.sendMail({
      from: this.from,
      to: payload.recipientEmail,
      subject: `Tiket QR ${payload.destinationName} — #${payload.orderNumber}`,
      text: `Halo ${payload.guestName}, tiket Anda (#${payload.orderNumber}) untuk tanggal ${payload.visitDate} siap diakses di: ${payload.magicOrderUrl}`,
      html: buildTicketEmailHtml(payload),
    });
    return { externalMessageId: info.messageId };
  }
}
