import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type {
  CheckoutSessionResult,
  CreateCheckoutInput,
  CreateDynamicQrisInput,
  DynamicQrisResult,
  PaymentProviderAdapter,
} from './payment-adapter.ts';

export interface DokuAdapterConfig {
  clientId: string;
  secretKey: string;
  baseUrl: string;
  fetchImpl?: typeof fetch;
}

export interface DokuTransactionStatusResult {
  invoiceNumber: string;
  status: 'SUCCESS' | 'PENDING' | 'FAILED' | 'EXPIRED' | 'UNKNOWN';
  amountMinor?: number;
  raw: unknown;
}

export function computeDokuDigest(rawBody: string): string {
  return createHash('sha256').update(rawBody, 'utf8').digest('base64');
}

export function formatDokuTimestamp(date = new Date()): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function buildDokuComponentSignature(params: {
  clientId: string;
  requestId: string;
  requestTimestamp: string;
  requestTarget: string;
  digestBase64?: string;
}): string {
  const lines = [
    `Client-Id:${params.clientId}`,
    `Request-Id:${params.requestId}`,
    `Request-Timestamp:${params.requestTimestamp}`,
    `Request-Target:${params.requestTarget}`,
  ];
  if (params.digestBase64 !== undefined) {
    lines.push(`Digest:${params.digestBase64}`);
  }
  return lines.join('\n');
}

export function signDokuRequest(componentSignature: string, secretKey: string): string {
  const hmac = createHmac('sha256', secretKey).update(componentSignature, 'utf8').digest('base64');
  return `HMACSHA256=${hmac}`;
}

/**
 * Primary MVP Payment Adapter: DOKU (Sandbox & Production).
 * - Live Checkout v1 HTTP client (`POST /checkout/v1/payment`)
 * - Dynamic QRIS Checkout (`POST /checkout/v1/payment` scoped to QRIS)
 * - Order Status Inquiry (`GET /orders/v1/status/{invoiceNumber}`)
 * - Constant-time SHA-256 Digest + HMAC-SHA256 webhook verification
 */
export class DokuPaymentAdapter implements PaymentProviderAdapter {
  readonly provider = 'DOKU' as const;
  private readonly config: DokuAdapterConfig;
  private readonly fetchFn: typeof fetch;

  constructor(config: DokuAdapterConfig) {
    this.config = {
      ...config,
      baseUrl: config.baseUrl.replace(/\/+$/, ''),
    };
    this.fetchFn = config.fetchImpl ?? fetch;
  }

  private buildSignedHeaders(requestTarget: string, rawBody?: string): Record<string, string> {
    const requestId = randomUUID();
    const requestTimestamp = formatDokuTimestamp();
    const digestBase64 = rawBody !== undefined ? computeDokuDigest(rawBody) : undefined;
    const component = buildDokuComponentSignature({
      clientId: this.config.clientId,
      requestId,
      requestTimestamp,
      requestTarget,
      digestBase64,
    });
    const signature = signDokuRequest(component, this.config.secretKey);

    const headers: Record<string, string> = {
      'Client-Id': this.config.clientId,
      'Request-Id': requestId,
      'Request-Timestamp': requestTimestamp,
      Signature: signature,
    };
    if (rawBody !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    return headers;
  }

  async createCheckoutSession(input: CreateCheckoutInput): Promise<CheckoutSessionResult> {
    const targetPath = '/checkout/v1/payment';
    const orderPayload: Record<string, unknown> = {
      amount: input.amountMinor,
      invoice_number: input.invoiceNumber,
      currency: input.currencyCode,
      callback_url: input.callbackReturnUrl,
      auto_redirect: true,
    };
    if (input.lineItems && input.lineItems.length > 0) {
      orderPayload.line_items = input.lineItems.map((item) => ({
        name: item.name,
        price: item.priceMinor,
        quantity: item.quantity,
      }));
    }

    const paymentPayload: Record<string, unknown> = {
      payment_due_date: input.expiryMinutes,
    };
    if (input.paymentMethodTypes && input.paymentMethodTypes.length > 0) {
      paymentPayload.payment_method_types = input.paymentMethodTypes;
    }

    const bodyObj = {
      order: orderPayload,
      payment: paymentPayload,
      customer: {
        name: input.customerName,
        email: input.customerEmail ?? 'guest@hone-destination.local',
        phone: input.customerPhone ?? '628000000000',
      },
    };

    const rawBody = JSON.stringify(bodyObj);
    const headers = this.buildSignedHeaders(targetPath, rawBody);
    const res = await this.fetchFn(`${this.config.baseUrl}${targetPath}`, {
      method: 'POST',
      headers,
      body: rawBody,
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`DOKU Checkout API failed (${res.status}): ${errText}`);
    }

    const json = (await res.json()) as {
      response?: {
        order?: { invoice_number?: string };
        payment?: { url?: string; expired_date?: string };
      };
    };

    const checkoutUrl = json.response?.payment?.url;
    if (!checkoutUrl) {
      throw new Error('DOKU Checkout response missing response.payment.url');
    }

    return {
      provider: 'DOKU',
      providerInvoiceId: json.response?.order?.invoice_number ?? input.invoiceNumber,
      checkoutUrl,
      expiresAtIso:
        json.response?.payment?.expired_date ??
        new Date(Date.now() + input.expiryMinutes * 60 * 1000).toISOString(),
    };
  }

  async createDynamicQris(input: CreateDynamicQrisInput): Promise<DynamicQrisResult> {
    const targetPath = '/checkout/v1/payment';
    const bodyObj = {
      order: {
        amount: input.amountMinor,
        invoice_number: input.invoiceNumber,
        currency: 'IDR',
      },
      payment: {
        payment_due_date: input.expiryMinutes,
        payment_method_types: ['QRIS'],
      },
    };

    const rawBody = JSON.stringify(bodyObj);
    const headers = this.buildSignedHeaders(targetPath, rawBody);
    const res = await this.fetchFn(`${this.config.baseUrl}${targetPath}`, {
      method: 'POST',
      headers,
      body: rawBody,
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`DOKU Dynamic QRIS API failed (${res.status}): ${errText}`);
    }

    const json = (await res.json()) as {
      response?: {
        order?: { invoice_number?: string };
        payment?: { url?: string; qr_string?: string; expired_date?: string };
      };
    };

    const qrisPayload = json.response?.payment?.qr_string ?? json.response?.payment?.url;
    if (!qrisPayload) {
      throw new Error('DOKU Dynamic QRIS response missing qr_string/url');
    }

    return {
      provider: 'DOKU',
      providerInvoiceId: json.response?.order?.invoice_number ?? input.invoiceNumber,
      qrisPayload,
      expiresAtIso:
        json.response?.payment?.expired_date ??
        new Date(Date.now() + input.expiryMinutes * 60 * 1000).toISOString(),
    };
  }

  async getTransactionStatus(invoiceNumber: string): Promise<DokuTransactionStatusResult> {
    const targetPath = `/orders/v1/status/${encodeURIComponent(invoiceNumber)}`;
    const headers = this.buildSignedHeaders(targetPath);
    const res = await this.fetchFn(`${this.config.baseUrl}${targetPath}`, {
      method: 'GET',
      headers,
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`DOKU Status Inquiry failed (${res.status}): ${errText}`);
    }

    const json = (await res.json()) as {
      order?: { invoice_number?: string; amount?: number };
      transaction?: { status?: string };
    };

    const rawStatus = (json.transaction?.status ?? 'UNKNOWN').toUpperCase();
    const status =
      rawStatus === 'SUCCESS' ||
      rawStatus === 'PENDING' ||
      rawStatus === 'FAILED' ||
      rawStatus === 'EXPIRED'
        ? rawStatus
        : 'UNKNOWN';

    return {
      invoiceNumber: json.order?.invoice_number ?? invoiceNumber,
      status,
      amountMinor: json.order?.amount,
      raw: json,
    };
  }

  verifyWebhook(
    headers: Record<string, string | undefined>,
    rawBody: string,
    requestTargetPath: string,
  ): boolean {
    const normalized: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers)) {
      if (v !== undefined) normalized[k.toLowerCase()] = v;
    }

    const clientId = normalized['client-id'];
    const requestId = normalized['request-id'];
    const requestTimestamp = normalized['request-timestamp'];
    const incomingSignature = normalized['signature'];

    if (!clientId || !requestId || !requestTimestamp || !incomingSignature) {
      return false;
    }
    if (clientId !== this.config.clientId) {
      return false;
    }

    const computedDigest = computeDokuDigest(rawBody);
    const component = buildDokuComponentSignature({
      clientId,
      requestId,
      requestTimestamp,
      requestTarget: requestTargetPath,
      digestBase64: computedDigest,
    });
    const expectedSignature = signDokuRequest(component, this.config.secretKey);

    const a = Buffer.from(incomingSignature, 'utf8');
    const b = Buffer.from(expectedSignature, 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }
}
