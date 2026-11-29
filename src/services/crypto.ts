// PLAN.md 6: PBKDF2-SHA256 (600k) → AES-256-GCM. GCM's auth tag gives integrity.
export const PBKDF2_ITERATIONS = 600_000;
/** Data schema version (also written to the envelope). v2 (Phase 5): category rules + CSV mappings. */
export const SCHEMA_VERSION = 2;

export interface Envelope {
  app: 'zero';
  schema_version: number;
  kdf: 'pbkdf2-sha256';
  iterations: number;
  salt: string; // base64, 16 bytes
  iv: string; // base64, 12 bytes
  ciphertext: string; // base64
}

export class DecryptError extends Error {
  constructor(message = 'Could not decrypt: wrong passphrase or corrupted data') {
    super(message);
    this.name = 'DecryptError';
  }
}

const subtle = () => globalThis.crypto.subtle;

export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function randomBytes(n: number): Uint8Array<ArrayBuffer> {
  return globalThis.crypto.getRandomValues(new Uint8Array(n));
}

/** Non-extractable AES-GCM key; it lives in memory only. */
export async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations = PBKDF2_ITERATIONS): Promise<CryptoKey> {
  const base = await subtle().importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export interface KeyMaterial {
  key: CryptoKey;
  salt: string; // base64
  iterations: number;
}

export async function newKeyMaterial(passphrase: string, iterations = PBKDF2_ITERATIONS): Promise<KeyMaterial> {
  const salt = randomBytes(16);
  return { key: await deriveKey(passphrase, salt, iterations), salt: toBase64(salt), iterations };
}

export async function keyForEnvelope(passphrase: string, env: Envelope): Promise<KeyMaterial> {
  checkEnvelope(env);
  return { key: await deriveKey(passphrase, fromBase64(env.salt), env.iterations), salt: env.salt, iterations: env.iterations };
}

export async function encryptJSON(km: KeyMaterial, data: unknown, schemaVersion = SCHEMA_VERSION): Promise<Envelope> {
  const iv = randomBytes(12);
  const plain = new TextEncoder().encode(JSON.stringify(data));
  const ct = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv }, km.key, plain));
  return {
    app: 'zero',
    schema_version: schemaVersion,
    kdf: 'pbkdf2-sha256',
    iterations: km.iterations,
    salt: km.salt,
    iv: toBase64(iv),
    ciphertext: toBase64(ct),
  };
}

export function checkEnvelope(env: unknown): asserts env is Envelope {
  const e = env as Partial<Envelope> | null;
  if (!e || e.app !== 'zero' || e.kdf !== 'pbkdf2-sha256' || typeof e.iterations !== 'number'
    || typeof e.salt !== 'string' || typeof e.iv !== 'string' || typeof e.ciphertext !== 'string'
    || typeof e.schema_version !== 'number') {
    throw new DecryptError('Not a Zero data file');
  }
}

export async function decryptJSON<T = unknown>(key: CryptoKey, env: Envelope): Promise<T> {
  checkEnvelope(env);
  let plain: ArrayBuffer;
  try {
    plain = await subtle().decrypt({ name: 'AES-GCM', iv: fromBase64(env.iv) }, key, fromBase64(env.ciphertext));
  } catch {
    throw new DecryptError();
  }
  return JSON.parse(new TextDecoder().decode(plain)) as T;
}
