#!/usr/bin/env node
/**
 * Generates an RSA-2048 keypair (PKCS#8 private key + SPKI public key)
 * for DOKU Direct API SNAP (BI-SNAP B2B OAuth SHA256withRSA).
 *
 * Output directory `secrets/` is gitignored so private keys are never committed.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const secretsDir = resolve(rootDir, 'secrets');
const privateKeyPath = resolve(secretsDir, 'doku-snap-private.pem');
const publicKeyPath = resolve(secretsDir, 'doku-snap-public.pem');
const force = process.argv.includes('--force');

mkdirSync(secretsDir, { recursive: true });

if (!force && existsSync(privateKeyPath) && existsSync(publicKeyPath)) {
  console.log('[DOKU SNAP Keys] Existing RSA-2048 keypair preserved (pass --force to rotate):');
  console.log(`  Private: ${privateKeyPath}`);
  console.log(`  Public : ${publicKeyPath}`);
  console.log('\n--- Paste this Public Key into DOKU Sandbox Dashboard -> Integrations -> SNAP ---');
  console.log(readFileSync(publicKeyPath, 'utf8').trim());
  process.exit(0);
}

const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

writeFileSync(privateKeyPath, privateKey, { encoding: 'utf8', mode: 0o600 });
writeFileSync(publicKeyPath, publicKey, { encoding: 'utf8', mode: 0o644 });

console.log('[DOKU SNAP Keys] Generated fresh RSA-2048 keypair (gitignored in secrets/):');
console.log(`  Private: ${privateKeyPath}`);
console.log(`  Public : ${publicKeyPath}`);
console.log('\n--- Paste this Public Key into DOKU Sandbox Dashboard -> Integrations -> SNAP ---');
console.log(publicKey.trim());
