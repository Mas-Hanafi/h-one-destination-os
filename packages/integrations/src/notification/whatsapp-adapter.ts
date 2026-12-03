import type {
  NotificationAdapter,
  TicketDeliveryPayload,
  WhatsAppProviderType,
} from './notification-adapter.ts';

export interface WhatsAppAdapterConfig {
  provider: WhatsAppProviderType;
  apiUrl?: string;
  apiToken?: string;
  /** Required for Official Meta WhatsApp Cloud API (waba) */
  wabaPhoneNumberId?: string;
  fetchImpl?: typeof fetch;
}

export function normalizeIndonesianPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits;
}

export function formatWhatsAppTicketMessage(payload: TicketDeliveryPayload): string {
  return [
    `*${payload.destinationName}*`,
    `Halo ${payload.guestName}, tiket QR Anda sudah terbit!`,
    ``,
    `Order: #${payload.orderNumber}`,
    `Tanggal: ${payload.visitDate}`,
    `Buka & simpan QR Pass:`,
    payload.magicOrderUrl,
  ].join('\n');
}

export class NoopWhatsAppAdapter implements NotificationAdapter {
  readonly channel = 'WHATSAPP' as const;
  async sendTicketPass(): Promise<{ externalMessageId?: string }> {
    return { externalMessageId: 'noop-skipped' };
  }
}

export class WabaCloudWhatsAppAdapter implements NotificationAdapter {
  readonly channel = 'WHATSAPP' as const;
  private readonly baseUrl: string;
  private readonly phoneNumberId: string;
  private readonly token: string;
  private readonly fetchFn: typeof fetch;

  constructor(params: {
    baseUrl?: string;
    phoneNumberId: string;
    token: string;
    fetchImpl?: typeof fetch;
  }) {
    this.baseUrl = (params.baseUrl ?? 'https://graph.facebook.com/v21.0').replace(/\/+$/, '');
    this.phoneNumberId = params.phoneNumberId;
    this.token = params.token;
    this.fetchFn = params.fetchImpl ?? fetch;
  }

  async sendTicketPass(payload: TicketDeliveryPayload): Promise<{ externalMessageId?: string }> {
    if (!payload.recipientWhatsApp) return {};
    const to = normalizeIndonesianPhone(payload.recipientWhatsApp);
    const res = await this.fetchFn(`${this.baseUrl}/${this.phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'text',
        text: { body: formatWhatsAppTicketMessage(payload) },
      }),
    });
    if (!res.ok) {
      throw new Error(`WABA Cloud API failed (${res.status}): ${await res.text()}`);
    }
    const json = (await res.json()) as { messages?: Array<{ id?: string }> };
    return { externalMessageId: json.messages?.[0]?.id };
  }
}

export class FonnteWhatsAppAdapter implements NotificationAdapter {
  readonly channel = 'WHATSAPP' as const;
  private readonly apiUrl: string;
  private readonly token: string;
  private readonly fetchFn: typeof fetch;

  constructor(params: { apiUrl?: string; token: string; fetchImpl?: typeof fetch }) {
    this.apiUrl = params.apiUrl ?? 'https://api.fonnte.com/send';
    this.token = params.token;
    this.fetchFn = params.fetchImpl ?? fetch;
  }

  async sendTicketPass(payload: TicketDeliveryPayload): Promise<{ externalMessageId?: string }> {
    if (!payload.recipientWhatsApp) return {};
    const target = normalizeIndonesianPhone(payload.recipientWhatsApp);
    const res = await this.fetchFn(this.apiUrl, {
      method: 'POST',
      headers: {
        Authorization: this.token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        target,
        message: formatWhatsAppTicketMessage(payload),
      }),
    });
    if (!res.ok) {
      throw new Error(`Fonnte WhatsApp API failed (${res.status}): ${await res.text()}`);
    }
    const json = (await res.json()) as { id?: string[] | string };
    const id = Array.isArray(json.id) ? json.id[0] : json.id;
    return { externalMessageId: id };
  }
}

export class WablasWhatsAppAdapter implements NotificationAdapter {
  readonly channel = 'WHATSAPP' as const;
  private readonly apiUrl: string;
  private readonly token: string;
  private readonly fetchFn: typeof fetch;

  constructor(params: { apiUrl: string; token: string; fetchImpl?: typeof fetch }) {
    this.apiUrl = params.apiUrl.replace(/\/+$/, '');
    this.token = params.token;
    this.fetchFn = params.fetchImpl ?? fetch;
  }

  async sendTicketPass(payload: TicketDeliveryPayload): Promise<{ externalMessageId?: string }> {
    if (!payload.recipientWhatsApp) return {};
    const phone = normalizeIndonesianPhone(payload.recipientWhatsApp);
    const res = await this.fetchFn(`${this.apiUrl}/api/send-message`, {
      method: 'POST',
      headers: {
        Authorization: this.token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        phone,
        message: formatWhatsAppTicketMessage(payload),
      }),
    });
    if (!res.ok) {
      throw new Error(`Wablas WhatsApp API failed (${res.status}): ${await res.text()}`);
    }
    const json = (await res.json()) as { data?: { messages?: Array<{ id?: string }> } };
    return { externalMessageId: json.data?.messages?.[0]?.id };
  }
}

export function createWhatsAppAdapter(config: WhatsAppAdapterConfig): NotificationAdapter {
  if (config.provider === 'waba' && config.apiToken && config.wabaPhoneNumberId) {
    return new WabaCloudWhatsAppAdapter({
      baseUrl: config.apiUrl,
      phoneNumberId: config.wabaPhoneNumberId,
      token: config.apiToken,
      fetchImpl: config.fetchImpl,
    });
  }
  if (config.provider === 'fonnte' && config.apiToken) {
    return new FonnteWhatsAppAdapter({
      apiUrl: config.apiUrl,
      token: config.apiToken,
      fetchImpl: config.fetchImpl,
    });
  }
  if (config.provider === 'wablas' && config.apiUrl && config.apiToken) {
    return new WablasWhatsAppAdapter({
      apiUrl: config.apiUrl,
      token: config.apiToken,
      fetchImpl: config.fetchImpl,
    });
  }
  return new NoopWhatsAppAdapter();
}
