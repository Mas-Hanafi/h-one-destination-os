/**
 * Cross-Platform WebCrypto Ed25519 Ticket Signing & Verification.
 * Works identically in modern browsers (POS Terminal & Gate Scanner PWAs)
 * and Node.js 22+ (NestJS API), using standard SPKI PEM public keys.
 */

import {
  assembleSignedQrToken,
  buildQrSigningInput,
  parseSignedQrToken,
  type ParsedQrToken,
  type QrTicketPayloadV1,
} from './qr-token.ts';

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function spkiBytesToPem(spki: ArrayBuffer): string {
  const b64 = bytesToBase64(new Uint8Array(spki));
  const lines = b64.match(/.{1,64}/g) ?? [b64];
  return `-----BEGIN PUBLIC KEY-----\n${lines.join('\n')}\n-----END PUBLIC KEY-----`;
}

export function pemToSpkiBytes(pem: string): Uint8Array<ArrayBuffer> {
  const clean = pem
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export type WebCryptoKey = Awaited<ReturnType<typeof globalThis.crypto.subtle.importKey>>;

export interface GeneratedWebCryptoDeviceKey {
  keyId: string;
  /** Non-extractable private CryptoKey safe to store in IndexedDB */
  privateKey: WebCryptoKey;
  publicKey: WebCryptoKey;
  publicKeyPem: string;
}

export async function generateWebCryptoEd25519KeyPair(): Promise<GeneratedWebCryptoDeviceKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WebCrypto subtle API unavailable in this environment');
  }

  const keyPair = (await subtle.generateKey({ name: 'Ed25519' }, false, [
    'sign',
    'verify',
  ])) as unknown as { privateKey: WebCryptoKey; publicKey: WebCryptoKey };

  const spki = await subtle.exportKey('spki', keyPair.publicKey);
  const publicKeyPem = spkiBytesToPem(spki);

  const rand = new Uint8Array(4);
  globalThis.crypto.getRandomValues(rand);
  const keyId = `k${Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('')}`;

  return {
    keyId,
    privateKey: keyPair.privateKey,
    publicKey: keyPair.publicKey,
    publicKeyPem,
  };
}

export async function signQrPayloadWebCrypto(
  payload: QrTicketPayloadV1,
  privateKey: WebCryptoKey,
): Promise<string> {
  const { rawPayloadB64, signingInput } = buildQrSigningInput(payload);
  const data = new TextEncoder().encode(signingInput);
  const signatureBuffer = await globalThis.crypto.subtle.sign({ name: 'Ed25519' }, privateKey, data);
  const signatureB64Url = bytesToBase64Url(new Uint8Array(signatureBuffer));
  return assembleSignedQrToken(rawPayloadB64, signatureB64Url);
}

export async function verifyQrTokenWebCrypto(
  token: string,
  publicKeyPem: string,
): Promise<{ valid: true; parsed: ParsedQrToken } | { valid: false; reason: string }> {
  try {
    const parsed = parseSignedQrToken(token);
    const spkiBytes = pemToSpkiBytes(publicKeyPem);
    const publicKey = await globalThis.crypto.subtle.importKey(
      'spki',
      spkiBytes,
      { name: 'Ed25519' },
      false,
      ['verify'],
    );
    const sigBytes = base64UrlToBytes(parsed.rawSignatureB64);
    const data = new TextEncoder().encode(parsed.signingInput);
    const ok = await globalThis.crypto.subtle.verify({ name: 'Ed25519' }, publicKey, sigBytes, data);
    if (!ok) return { valid: false, reason: 'REJECTED_INVALID_SIG' };
    return { valid: true, parsed };
  } catch {
    return { valid: false, reason: 'REJECTED_INVALID_SIG' };
  }
}
