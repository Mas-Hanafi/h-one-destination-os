import {
  createHmac,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  scryptSync,
  sign as cryptoSign,
  timingSafeEqual,
  verify as cryptoVerify,
} from 'node:crypto';
import {
  assembleSignedQrToken,
  buildQrSigningInput,
  parseSignedQrToken,
  type ParsedQrToken,
  type QrTicketPayloadV1,
} from '@hone/domain';

const SCRYPT_KEYLEN = 64;

/**
 * Hashes passwords or 6-digit staff/supervisor PINs with per-record random salt.
 * Stored format: scrypt$<saltHex>$<derivedHex>
 */
export function hashSecret(plain: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(plain, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifySecret(plain: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const actual = scryptSync(plain, salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}

/**
 * Compact HS256 signed token used for Access JWTs, 60s Supervisor Override Tokens,
 * and Storefront Guest Magic Order Tokens.
 */
export function signHmacToken<T extends object>(
  payload: T,
  secret: string,
  ttlSeconds: number,
  nowEpochSeconds = Math.floor(Date.now() / 1000),
): string {
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = { ...payload, iat: nowEpochSeconds, exp: nowEpochSeconds + ttlSeconds };
  const payloadB64 = Buffer.from(JSON.stringify(body)).toString('base64url');
  const sig = createHmac('sha256', secret)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64url');
  return `${headerB64}.${payloadB64}.${sig}`;
}

export function verifyHmacToken<T extends object>(
  token: string,
  secret: string,
  nowEpochSeconds = Math.floor(Date.now() / 1000),
): (T & { iat: number; exp: number }) | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, incomingSig] = parts;
  if (!headerB64 || !payloadB64 || !incomingSig) return null;

  const expectedSig = createHmac('sha256', secret)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64url');

  const a = Buffer.from(incomingSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as T & {
    iat: number;
    exp: number;
  };
  if (typeof parsed.exp !== 'number' || parsed.exp < nowEpochSeconds) return null;
  return parsed;
}

/**
 * Ed25519 keypair + H1T1 QR ticket signing/verification (server & POS offline parity).
 */
export function generateEd25519KeyPair(): {
  keyId: string;
  publicKeyPem: string;
  privateKeyPem: string;
} {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const keyId = `k${randomBytes(4).toString('hex')}`;
  return { keyId, publicKeyPem: publicKey, privateKeyPem: privateKey };
}

export function signQrTicketEd25519(payload: QrTicketPayloadV1, privateKeyPem: string): string {
  const { rawPayloadB64, signingInput } = buildQrSigningInput(payload);
  const keyObject = createPrivateKey(privateKeyPem);
  const signature = cryptoSign(null, Buffer.from(signingInput, 'utf8'), keyObject).toString(
    'base64url',
  );
  return assembleSignedQrToken(rawPayloadB64, signature);
}

export function verifyQrTicketEd25519(
  token: string,
  publicKeyPem: string,
): { valid: true; parsed: ParsedQrToken } | { valid: false; reason: string } {
  try {
    const parsed = parseSignedQrToken(token);
    const keyObject = createPublicKey(publicKeyPem);
    const sigBytes = Buffer.from(parsed.rawSignatureB64, 'base64url');
    const ok = cryptoVerify(
      null,
      Buffer.from(parsed.signingInput, 'utf8'),
      keyObject,
      sigBytes,
    );
    if (!ok) return { valid: false, reason: 'REJECTED_INVALID_SIG' };
    return { valid: true, parsed };
  } catch {
    return { valid: false, reason: 'REJECTED_MALFORMED_QR' };
  }
}
