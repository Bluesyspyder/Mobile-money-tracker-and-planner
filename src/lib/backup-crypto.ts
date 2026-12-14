// Passphrase-encrypted backups. Only imports the audited @noble libraries (pure JS), and takes its random
// source as a parameter, so the same code runs in the app (expo-crypto) and under Node in tests/.
//
//   passphrase --scrypt(salt)--> 256-bit key --XChaCha20-Poly1305(nonce)--> ciphertext + auth tag
//
// The scrypt cost and the format header are bound into the authenticated data, so a tampered file fails
// to decrypt rather than silently using weaker settings.
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';

const FORMAT = 'money-manager-encrypted';
const VERSION = 1;

/** 2^15 uses about 32 MB and takes a second or two on a phone. Stored in the file, so it can be raised later. */
export const DEFAULT_SCRYPT = { N: 2 ** 15, r: 8, p: 1 } as const;
// Refuse costs a hostile file could use to exhaust memory (128 * N * r bytes; this cap is 128 MB).
const MAX_N = 2 ** 17;
const MAX_R = 8;
const MAX_P = 4;

export type RandomBytes = (count: number) => Uint8Array;

type Envelope = {
  format: typeof FORMAT;
  v: typeof VERSION;
  kdf: 'scrypt';
  N: number;
  r: number;
  p: number;
  salt: string;
  nonce: string;
  data: string;
};

const enc = new TextEncoder();
const dec = new TextDecoder();

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(text: string): Uint8Array {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

const aad = (e: Pick<Envelope, 'v' | 'N' | 'r' | 'p'>) => enc.encode(`${FORMAT}|${e.v}|${e.N}|${e.r}|${e.p}`);

// NFKC so the same passphrase typed on a different keyboard/IME still derives the same key.
const deriveKey = (passphrase: string, salt: Uint8Array, N: number, r: number, p: number) =>
  scryptAsync(passphrase.normalize('NFKC'), salt, { N, r, p, dkLen: 32 });

/** Returns a reason the passphrase is unacceptable, or null if it is fine. */
export function checkPassphrase(passphrase: string): string | null {
  if (passphrase.length < 8) return 'Use at least 8 characters.';
  return null;
}

/** Looks only at the header: is this file one of ours, encrypted? */
export function isEncryptedBackup(text: string): boolean {
  try {
    return (JSON.parse(text) as Partial<Envelope>)?.format === FORMAT;
  } catch {
    return false;
  }
}

export async function encryptText(plaintext: string, passphrase: string, randomBytes: RandomBytes): Promise<string> {
  const problem = checkPassphrase(passphrase);
  if (problem) throw new Error(problem);
  const { N, r, p } = DEFAULT_SCRYPT;
  const salt = randomBytes(16);
  const nonce = randomBytes(24); // XChaCha's 192-bit nonce is large enough to pick at random safely
  const key = await deriveKey(passphrase, salt, N, r, p);
  const data = xchacha20poly1305(key, nonce, aad({ v: VERSION, N, r, p })).encrypt(enc.encode(plaintext));
  key.fill(0);
  const envelope: Envelope = {
    format: FORMAT, v: VERSION, kdf: 'scrypt', N, r, p,
    salt: toBase64(salt), nonce: toBase64(nonce), data: toBase64(data),
  };
  return JSON.stringify(envelope);
}

export async function decryptText(envelopeText: string, passphrase: string): Promise<string> {
  let e: Partial<Envelope>;
  try {
    e = JSON.parse(envelopeText);
  } catch {
    throw new Error('That file is not a Money Manager backup.');
  }
  if (e?.format !== FORMAT || e.v !== VERSION || e.kdf !== 'scrypt') throw new Error('That file is not a Money Manager backup.');
  const { N, r, p } = e;
  const sane = (n: unknown, max: number) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= max;
  if (!sane(N, MAX_N) || !sane(r, MAX_R) || !sane(p, MAX_P) || ((N as number) & ((N as number) - 1)) !== 0) {
    throw new Error('This backup uses settings this app will not accept.');
  }
  if (typeof e.salt !== 'string' || typeof e.nonce !== 'string' || typeof e.data !== 'string') {
    throw new Error('This backup file is damaged.');
  }
  let salt: Uint8Array, nonce: Uint8Array, data: Uint8Array;
  try {
    [salt, nonce, data] = [fromBase64(e.salt), fromBase64(e.nonce), fromBase64(e.data)];
  } catch {
    throw new Error('This backup file is damaged.');
  }
  if (nonce.length !== 24 || salt.length < 8) throw new Error('This backup file is damaged.');

  const key = await deriveKey(passphrase, salt, N as number, r as number, p as number);
  try {
    return dec.decode(xchacha20poly1305(key, nonce, aad({ v: VERSION, N: N as number, r: r as number, p: p as number })).decrypt(data));
  } catch {
    // The auth tag did not verify: wrong passphrase, or the file was changed after it was made.
    throw new Error('Wrong passphrase, or the file is damaged.');
  } finally {
    key.fill(0);
  }
}
