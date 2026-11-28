import { describe, expect, it } from 'vitest';
import { DecryptError, PBKDF2_ITERATIONS, SCHEMA_VERSION, decryptJSON, encryptJSON, fromBase64, keyForEnvelope, newKeyMaterial, toBase64 } from './crypto';

describe('crypto', () => {
  it('base64 round trip', () => {
    const b = new Uint8Array([0, 1, 2, 250, 255]);
    expect([...fromBase64(toBase64(b))]).toEqual([...b]);
  });

  it('round trip at the real 600k iterations; envelope shape matches PLAN 6', async () => {
    const km = await newKeyMaterial('correct horse');
    const env = await encryptJSON(km, { a: 1, s: 'héllo' });
    expect(env).toMatchObject({ app: 'zero', schema_version: SCHEMA_VERSION, kdf: 'pbkdf2-sha256', iterations: PBKDF2_ITERATIONS });
    expect(fromBase64(env.salt).length).toBe(16);
    expect(fromBase64(env.iv).length).toBe(12);
    const again = await keyForEnvelope('correct horse', env);
    expect(await decryptJSON(again.key, env)).toEqual({ a: 1, s: 'héllo' });
  });

  it('fresh IV each encryption', async () => {
    const km = await newKeyMaterial('p', 1000);
    const a = await encryptJSON(km, 1);
    const b = await encryptJSON(km, 1);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('wrong passphrase and tampering both throw DecryptError', async () => {
    const km = await newKeyMaterial('right', 1000);
    const env = await encryptJSON(km, { x: 1 });
    const wrong = await keyForEnvelope('wrong', env);
    await expect(decryptJSON(wrong.key, env)).rejects.toBeInstanceOf(DecryptError);
    const ct = fromBase64(env.ciphertext);
    ct[0] = ct[0]! ^ 1;
    await expect(decryptJSON(km.key, { ...env, ciphertext: toBase64(ct) })).rejects.toBeInstanceOf(DecryptError);
    await expect(decryptJSON(km.key, { foo: 1 } as never)).rejects.toBeInstanceOf(DecryptError);
  });
});
