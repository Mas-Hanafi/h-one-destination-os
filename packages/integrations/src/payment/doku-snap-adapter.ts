import {
  createHash,
  createHmac,
  createSign,
  createVerify,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';

export interface DokuSnapAdapterConfig {
  /** DOKU Client-Id (used as X-CLIENT-KEY and X-PARTNER-ID) */
  clientId: string;
  /** DOKU Secret Key (used for HMAC-SHA512 transactional X-SIGNATURE) */
  clientSecret: string;
  /** Merchant RSA-2048 private key PEM (PKCS#8 or PKCS#1) for B2B OAuth asymmetric signature */
  privateKeyPem: string;
  /** DOKU Base URL: https://api-sandbox.doku.com (Sandbox) or https://api.doku.com (Production) */
  baseUrl: string;
  /** Optional SNAP Merchant ID assigned by DOKU (defaults to clientId for sandbox setups) */
  merchantId?: string;
  /** SNAP CHANNEL-ID header (DOKU QRIS MPM default: H2H) */
  channelId?: string;
  /** Optional DOKU Public Key PEM if asymmetric webhook verification is enabled */
  dokuPublicKeyPem?: string;
  fetchImpl?: typeof fetch;
}

export interface SnapAccessTokenResult {
  accessToken: string;
  tokenType: string;
  expiresInSeconds: number;
  expiresAtMs: number;
}

export interface SnapGenerateQrisInput {
  partnerReferenceNo: string;
  amountMinor: number;
  expiryMinutes?: number;
  terminalId?: string;
  merchantId?: string;
  feeType?: '1' | '2' | '3';
}

export interface SnapGenerateQrisResult {
  provider: 'DOKU_SNAP';
  partnerReferenceNo: string;
  referenceNo: string;
  qrContent: string;
  expiresAtIso: string;
  raw: unknown;
}

export interface SnapQueryQrisInput {
  originalReferenceNo?: string;
  originalPartnerReferenceNo: string;
  merchantId?: string;
}

export interface SnapQueryQrisResult {
  originalPartnerReferenceNo: string;
  originalReferenceNo?: string;
  latestTransactionStatus: string;
  status: 'PAID' | 'PENDING' | 'FAILED' | 'EXPIRED' | 'UNKNOWN';
  amountMinor?: number;
  raw: unknown;
}

/**
 * Formats a Date into BI-SNAP ISO-8601 timestamp with explicit timezone offset.
 * Default offset: +07:00 (Asia/Jakarta / WIB).
 */
export function formatSnapTimestamp(date = new Date(), tzOffsetMinutes = 420): string {
  const shifted = new Date(date.getTime() + tzOffsetMinutes * 60_000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const year = shifted.getUTCFullYear();
  const month = pad(shifted.getUTCMonth() + 1);
  const day = pad(shifted.getUTCDate());
  const hours = pad(shifted.getUTCHours());
  const minutes = pad(shifted.getUTCMinutes());
  const seconds = pad(shifted.getUTCSeconds());

  const sign = tzOffsetMinutes >= 0 ? '+' : '-';
  const absOffset = Math.abs(tzOffsetMinutes);
  const offH = pad(Math.floor(absOffset / 60));
  const offM = pad(absOffset % 60);
  return `${year}-${month}-${day}T${hours}:${minutes}:${seconds}${sign}${offH}:${offM}`;
}

/**
 * Formats integer IDR Rupiah minor amount into BI-SNAP fixed 2-decimal string (e.g. 75000 -> "75000.00").
 */
export function formatSnapAmountValue(amountMinor: number): string {
  if (!Number.isFinite(amountMinor) || amountMinor < 0) {
    throw new Error(`Invalid SNAP amountMinor: ${amountMinor}`);
  }
  return `${Math.round(amountMinor)}.00`;
}

/**
 * Generates a daily unique numeric X-EXTERNAL-ID string (up to 36 digits per BI-SNAP spec).
 */
export function generateSnapExternalId(now = new Date()): string {
  const epochMs = String(now.getTime());
  const rand = String(randomInt(100_000, 999_999));
  return `${epochMs}${rand}`;
}

/**
 * Computes BI-SNAP Asymmetric B2B OAuth signature:
 *   X-SIGNATURE = Base64(SHA256withRSA(privateKeyPem, `${clientKey}|${timestamp}`))
 */
export function signSnapAsymmetricB2B(
  clientKey: string,
  timestamp: string,
  privateKeyPem: string,
): string {
  const stringToSign = `${clientKey}|${timestamp}`;
  const signer = createSign('RSA-SHA256');
  signer.update(stringToSign, 'utf8');
  signer.end();
  return signer.sign(privateKeyPem, 'base64');
}

/**
 * Verifies BI-SNAP Asymmetric RSA-SHA256 signature (`${clientKey}|${timestamp}`).
 */
export function verifySnapAsymmetricB2B(
  clientKey: string,
  timestamp: string,
  signatureBase64: string,
  publicKeyPem: string,
): boolean {
  try {
    const stringToSign = `${clientKey}|${timestamp}`;
    const verifier = createVerify('RSA-SHA256');
    verifier.update(stringToSign, 'utf8');
    verifier.end();
    return verifier.verify(publicKeyPem, signatureBase64, 'base64');
  } catch {
    return false;
  }
}

/**
 * Computes BI-SNAP Symmetric Transactional signature (HMAC-SHA512 -> Base64):
 *   StringToSign = HTTPMethod + ":" + EndpointUrl + ":" + AccessToken + ":" + lowercase(hex(sha256(minify(body)))) + ":" + X-TIMESTAMP
 */
export function signSnapSymmetricTransaction(params: {
  httpMethod: string;
  endpointUrl: string;
  accessToken: string;
  rawMinifiedBody: string;
  timestamp: string;
  clientSecret: string;
}): string {
  const bodyHashHex = createHash('sha256')
    .update(params.rawMinifiedBody, 'utf8')
    .digest('hex')
    .toLowerCase();

  const stringToSign = [
    params.httpMethod.toUpperCase(),
    params.endpointUrl,
    params.accessToken,
    bodyHashHex,
    params.timestamp,
  ].join(':');

  return createHmac('sha512', params.clientSecret).update(stringToSign, 'utf8').digest('base64');
}

/**
 * Normalizes a raw JSON payload string into minified JSON per BI-SNAP body hash rules.
 */
export function minifySnapJson(rawBody: string): string {
  if (!rawBody.trim()) return '';
  try {
    return JSON.stringify(JSON.parse(rawBody));
  } catch {
    return rawBody;
  }
}

/**
 * Production-Parity DOKU Direct API SNAP (BI-SNAP Standard) Adapter.
 * Works identically against Sandbox (https://api-sandbox.doku.com) and Production (https://api.doku.com):
 * - B2B Access Token (`POST /authorization/v1/access-token/b2b`) signed with Merchant RSA-2048 key + automatic in-memory token caching
 * - Dynamic QRIS MPM Generate (`POST /snap-adapter/b2b/v1.0/qr/qr-mpm-generate`) signed with HMAC-SHA512
 * - Dynamic QRIS MPM Status Query (`POST /snap-adapter/b2b/v1.0/qr/qr-mpm-query`)
 * - Inbound SNAP Webhook Signature Verification (Symmetric HMAC-SHA512 & Asymmetric RSA-SHA256)
 */
export class DokuSnapAdapter {
  readonly provider = 'DOKU_SNAP' as const;
  private readonly config: DokuSnapAdapterConfig;
  private readonly fetchFn: typeof fetch;
  private cachedToken: SnapAccessTokenResult | null = null;

  constructor(config: DokuSnapAdapterConfig) {
    this.config = {
      ...config,
      baseUrl: config.baseUrl.replace(/\/+$/, ''),
      channelId: config.channelId ?? 'H2H',
    };
    this.fetchFn = config.fetchImpl ?? fetch;
  }

  /**
   * Acquires (or returns cached) BI-SNAP B2B OAuth2 access token using RSA-2048 SHA256withRSA.
   */
  async getB2BAccessToken(forceRefresh = false): Promise<SnapAccessTokenResult> {
    const nowMs = Date.now();
    if (!forceRefresh && this.cachedToken && this.cachedToken.expiresAtMs - 60_000 > nowMs) {
      return this.cachedToken;
    }

    const endpointPath = '/authorization/v1/access-token/b2b';
    const timestamp = formatSnapTimestamp(new Date(nowMs));
    const signature = signSnapAsymmetricB2B(
      this.config.clientId,
      timestamp,
      this.config.privateKeyPem,
    );
    const rawBody = JSON.stringify({ grantType: 'client_credentials' });

    const res = await this.fetchFn(`${this.config.baseUrl}${endpointPath}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-CLIENT-KEY': this.config.clientId,
        'X-TIMESTAMP': timestamp,
        'X-SIGNATURE': signature,
      },
      body: rawBody,
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`DOKU SNAP B2B Token failed (${res.status}): ${errText}`);
    }

    const json = (await res.json()) as {
      responseCode?: string;
      responseMessage?: string;
      accessToken?: string;
      tokenType?: string;
      expiresIn?: string | number;
    };

    if (!json.accessToken) {
      throw new Error(
        `DOKU SNAP B2B Token response missing accessToken (${json.responseCode ?? 'UNKNOWN'}: ${json.responseMessage ?? ''})`,
      );
    }

    const expiresInSeconds = Math.max(60, Number(json.expiresIn ?? 900) || 900);
    this.cachedToken = {
      accessToken: json.accessToken,
      tokenType: json.tokenType ?? 'Bearer',
      expiresInSeconds,
      expiresAtMs: nowMs + expiresInSeconds * 1000,
    };
    return this.cachedToken;
  }

  private async buildTransactionalHeaders(
    httpMethod: string,
    endpointPath: string,
    rawMinifiedBody: string,
  ): Promise<Record<string, string>> {
    const token = await this.getB2BAccessToken();
    const timestamp = formatSnapTimestamp();
    const externalId = generateSnapExternalId();
    const signature = signSnapSymmetricTransaction({
      httpMethod,
      endpointUrl: endpointPath,
      accessToken: token.accessToken,
      rawMinifiedBody,
      timestamp,
      clientSecret: this.config.clientSecret,
    });

    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token.accessToken}`,
      'X-PARTNER-ID': this.config.clientId,
      'X-EXTERNAL-ID': externalId,
      'X-TIMESTAMP': timestamp,
      'CHANNEL-ID': this.config.channelId ?? 'H2H',
      'X-SIGNATURE': signature,
    };
  }

  /**
   * Generates a real BI-SNAP Dynamic QRIS MPM payload (`qrContent`) for POS Terminal or Storefront.
   */
  async generateDynamicQrisMpm(input: SnapGenerateQrisInput): Promise<SnapGenerateQrisResult> {
    const endpointPath = '/snap-adapter/b2b/v1.0/qr/qr-mpm-generate';
    const expiryMinutes = input.expiryMinutes ?? 15;
    const expiresAtDate = new Date(Date.now() + expiryMinutes * 60_000);
    const validityPeriod = formatSnapTimestamp(expiresAtDate);

    const payload: Record<string, unknown> = {
      partnerReferenceNo: input.partnerReferenceNo,
      amount: {
        value: formatSnapAmountValue(input.amountMinor),
        currency: 'IDR',
      },
      merchantId: input.merchantId ?? this.config.merchantId ?? this.config.clientId,
      feeType: input.feeType ?? '1',
      validityPeriod,
      additionalInfo: {
        postalCode: '55881',
      },
    };
    if (input.terminalId) {
      payload.terminalId = input.terminalId;
    }

    const rawBody = JSON.stringify(payload);
    const headers = await this.buildTransactionalHeaders('POST', endpointPath, rawBody);

    const res = await this.fetchFn(`${this.config.baseUrl}${endpointPath}`, {
      method: 'POST',
      headers,
      body: rawBody,
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`DOKU SNAP QRIS Generate failed (${res.status}): ${errText}`);
    }

    const json = (await res.json()) as {
      responseCode?: string;
      responseMessage?: string;
      referenceNo?: string;
      partnerReferenceNo?: string;
      qrContent?: string;
      additionalInfo?: { validityPeriod?: string };
    };

    if (!json.qrContent) {
      throw new Error(
        `DOKU SNAP QRIS response missing qrContent (${json.responseCode ?? 'UNKNOWN'}: ${json.responseMessage ?? ''})`,
      );
    }

    return {
      provider: 'DOKU_SNAP',
      partnerReferenceNo: json.partnerReferenceNo ?? input.partnerReferenceNo,
      referenceNo: json.referenceNo ?? input.partnerReferenceNo,
      qrContent: json.qrContent,
      expiresAtIso: json.additionalInfo?.validityPeriod ?? expiresAtDate.toISOString(),
      raw: json,
    };
  }

  /**
   * Queries BI-SNAP Dynamic QRIS MPM payment status (`POST /snap-adapter/b2b/v1.0/qr/qr-mpm-query`).
   */
  async queryQrisStatus(input: SnapQueryQrisInput): Promise<SnapQueryQrisResult> {
    const endpointPath = '/snap-adapter/b2b/v1.0/qr/qr-mpm-query';
    const payload: Record<string, unknown> = {
      originalPartnerReferenceNo: input.originalPartnerReferenceNo,
      serviceCode: '47',
      merchantId: input.merchantId ?? this.config.merchantId ?? this.config.clientId,
    };
    if (input.originalReferenceNo) {
      payload.originalReferenceNo = input.originalReferenceNo;
    }

    const rawBody = JSON.stringify(payload);
    const headers = await this.buildTransactionalHeaders('POST', endpointPath, rawBody);

    const res = await this.fetchFn(`${this.config.baseUrl}${endpointPath}`, {
      method: 'POST',
      headers,
      body: rawBody,
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`DOKU SNAP QRIS Query failed (${res.status}): ${errText}`);
    }

    const json = (await res.json()) as {
      originalReferenceNo?: string;
      originalPartnerReferenceNo?: string;
      latestTransactionStatus?: string;
      amount?: { value?: string };
    };

    const code = json.latestTransactionStatus ?? '';
    const status =
      code === '00'
        ? 'PAID'
        : code === '03' || code === '01'
          ? 'PENDING'
          : code === '05' || code === '06'
            ? 'FAILED'
            : code === '07'
              ? 'EXPIRED'
              : 'UNKNOWN';

    const parsedAmount = json.amount?.value ? Math.round(Number(json.amount.value)) : undefined;

    return {
      originalPartnerReferenceNo:
        json.originalPartnerReferenceNo ?? input.originalPartnerReferenceNo,
      originalReferenceNo: json.originalReferenceNo ?? input.originalReferenceNo,
      latestTransactionStatus: code,
      status,
      amountMinor: Number.isFinite(parsedAmount) ? parsedAmount : undefined,
      raw: json,
    };
  }

  /**
   * Verifies incoming DOKU SNAP Webhook notification `X-SIGNATURE` header (constant-time).
   * Supports symmetric BI-SNAP HMAC-SHA512 verification (`POST:<path>:<accessToken>:<sha256hex>:<timestamp>`).
   */
  verifySnapSymmetricWebhook(params: {
    headers: Record<string, string | undefined>;
    rawBody: string;
    endpointPath: string;
    httpMethod?: string;
  }): boolean {
    const normalized: Record<string, string> = {};
    for (const [k, v] of Object.entries(params.headers)) {
      if (v !== undefined) normalized[k.toLowerCase()] = v;
    }

    const incomingSignature = normalized['x-signature'];
    const timestamp = normalized['x-timestamp'];
    const authHeader = normalized['authorization'] ?? '';
    const accessToken = authHeader.replace(/^Bearer\s+/i, '').trim();

    if (!incomingSignature || !timestamp) {
      return false;
    }

    const expected = signSnapSymmetricTransaction({
      httpMethod: params.httpMethod ?? 'POST',
      endpointUrl: params.endpointPath,
      accessToken,
      rawMinifiedBody: minifySnapJson(params.rawBody),
      timestamp,
      clientSecret: this.config.clientSecret,
    });

    const a = Buffer.from(incomingSignature, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }
}
