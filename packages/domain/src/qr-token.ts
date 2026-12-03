/**
 * Compact Ed25519 Signed QR Ticket Wire Format (H1T1)
 *
 * Format: H1T1.<base64url(payloadJson)>.<base64url(ed25519Signature)>
 * Security invariant: NEVER embed visitor PII (name, phone, email) in QR payload.
 */

export const QR_TOKEN_PREFIX = 'H1T1';

/** Tuple: [attractionShortCode, maxUses (-1 = unlimited), antiPassbackMinutes] */
export type CompactEntitlementTuple = [string, number, number];

export interface QrTicketPayloadV1 {
  /** Schema version */
  v: 1;
  /** Ticket UUIDv7 */
  tid: string;
  /** Organization UUID */
  oid: string;
  /** Destination UUID */
  did: string;
  /** Signing key_id (maps to venue_signing_keys.key_id) */
  kid: string;
  /** Valid visit date (YYYY-MM-DD in destination timezone) */
  d: string;
  /** Ticket mode: I = INDIVIDUAL, G = GROUP_MASTER */
  m: 'I' | 'G';
  /** Entitlements carried by this QR */
  e: CompactEntitlementTuple[];
  /** Issued-at Unix timestamp (seconds) */
  iat: number;
}

export interface ParsedQrToken {
  rawPayloadB64: string;
  rawSignatureB64: string;
  signingInput: string;
  payload: QrTicketPayloadV1;
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(b64url: string): string {
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function buildQrSigningInput(payload: QrTicketPayloadV1): {
  rawPayloadB64: string;
  signingInput: string;
} {
  const rawPayloadB64 = toBase64Url(JSON.stringify(payload));
  return {
    rawPayloadB64,
    signingInput: `${QR_TOKEN_PREFIX}.${rawPayloadB64}`,
  };
}

export function assembleSignedQrToken(rawPayloadB64: string, signatureB64Url: string): string {
  return `${QR_TOKEN_PREFIX}.${rawPayloadB64}.${signatureB64Url}`;
}

export function parseSignedQrToken(token: string): ParsedQrToken {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== QR_TOKEN_PREFIX) {
    throw new Error('Invalid H1T1 QR token format');
  }
  const rawPayloadB64 = parts[1]!;
  const rawSignatureB64 = parts[2]!;
  const payload = JSON.parse(fromBase64Url(rawPayloadB64)) as QrTicketPayloadV1;

  if (payload.v !== 1 || !payload.tid || !payload.oid || !payload.did || !payload.kid) {
    throw new Error('Malformed H1T1 QR payload');
  }

  return {
    rawPayloadB64,
    rawSignatureB64,
    signingInput: `${QR_TOKEN_PREFIX}.${rawPayloadB64}`,
    payload,
  };
}
