import assert from 'node:assert/strict';
import { randomBytes as nodeRandom } from 'node:crypto';
import { test } from 'node:test';

import { checkPassphrase, decryptText, encryptText, isEncryptedBackup } from '../src/lib/backup-crypto.ts';

const rng = (n) => new Uint8Array(nodeRandom(n));
const PLAIN = JSON.stringify({ app: 'money-manager', version: 1, tables: { transactions: [{ id: 1, note: 'Chai ☕ ₹20' }] } });

test('round trip, including non-ASCII text and large payloads', async () => {
  const sealed = await encryptText(PLAIN, 'correct horse battery', rng);
  assert.equal(await decryptText(sealed, 'correct horse battery'), PLAIN);
  const big = 'x'.repeat(300_000) + '₹';
  assert.equal(await decryptText(await encryptText(big, 'a-long-passphrase', rng), 'a-long-passphrase'), big);
});

test('the file reveals nothing readable and is recognised as encrypted', async () => {
  const sealed = await encryptText(PLAIN, 'correct horse battery', rng);
  assert.ok(isEncryptedBackup(sealed));
  assert.ok(!sealed.includes('Chai') && !sealed.includes('transactions'));
  assert.ok(!isEncryptedBackup(PLAIN));
  assert.ok(!isEncryptedBackup('not json'));
});

test('two backups of the same data differ (fresh salt and nonce each time)', async () => {
  const a = JSON.parse(await encryptText(PLAIN, 'correct horse battery', rng));
  const b = JSON.parse(await encryptText(PLAIN, 'correct horse battery', rng));
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.nonce, b.nonce);
  assert.notEqual(a.data, b.data);
});

test('a wrong passphrase is rejected with a clear message', async () => {
  const sealed = await encryptText(PLAIN, 'correct horse battery', rng);
  await assert.rejects(decryptText(sealed, 'correct horse batterz'), /Wrong passphrase/);
  await assert.rejects(decryptText(sealed, ''), /Wrong passphrase/);
});

test('tampering with the ciphertext or the cost settings is detected', async () => {
  const sealed = JSON.parse(await encryptText(PLAIN, 'correct horse battery', rng));
  const flip = (b64) => {
    const bytes = Buffer.from(b64, 'base64');
    bytes[0] ^= 1;
    return bytes.toString('base64');
  };
  await assert.rejects(decryptText(JSON.stringify({ ...sealed, data: flip(sealed.data) }), 'correct horse battery'), /Wrong passphrase/);
  // Lowering N would make the key different anyway, but the header is also authenticated.
  await assert.rejects(decryptText(JSON.stringify({ ...sealed, N: 2 ** 14 }), 'correct horse battery'), /Wrong passphrase/);
});

test('hostile or malformed files are refused before any expensive work', async () => {
  const sealed = JSON.parse(await encryptText(PLAIN, 'correct horse battery', rng));
  const t0 = Date.now();
  await assert.rejects(decryptText(JSON.stringify({ ...sealed, N: 2 ** 30 }), 'x'), /settings this app will not accept/);
  await assert.rejects(decryptText(JSON.stringify({ ...sealed, N: 3 }), 'x'), /will not accept/); // not a power of two
  await assert.rejects(decryptText(JSON.stringify({ ...sealed, r: 64 }), 'x'), /will not accept/);
  await assert.rejects(decryptText(JSON.stringify({ ...sealed, kdf: 'md5' }), 'x'), /not a Money Manager backup/);
  await assert.rejects(decryptText(JSON.stringify({ ...sealed, salt: 5 }), 'x'), /damaged/);
  await assert.rejects(decryptText(JSON.stringify({ ...sealed, nonce: Buffer.alloc(8).toString('base64') }), 'x'), /damaged/);
  await assert.rejects(decryptText('{"hello":1}', 'x'), /not a Money Manager backup/);
  await assert.rejects(decryptText('garbage', 'x'), /not a Money Manager backup/);
  assert.ok(Date.now() - t0 < 2000, 'refusals must be immediate, not after deriving a key');
});

test('passphrase rules', async () => {
  assert.equal(checkPassphrase('short'), 'Use at least 8 characters.');
  assert.equal(checkPassphrase('long enough'), null);
  await assert.rejects(encryptText(PLAIN, 'short', rng), /at least 8/);
});

test('the same passphrase typed in a different Unicode form still works', async () => {
  const composed = 'café-passphrase'; // é as one character
  const decomposed = 'café-passphrase'; // e + combining accent
  assert.notEqual(composed, decomposed);
  const sealed = await encryptText(PLAIN, composed, rng);
  assert.equal(await decryptText(sealed, decomposed), PLAIN);
});
