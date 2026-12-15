import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';

if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
globalThis.btoa ??= value => Buffer.from(value, 'binary').toString('base64');
globalThis.atob ??= value => Buffer.from(value, 'base64').toString('binary');

const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
const encoder = new TextEncoder();
const records = [];
for (const [id, module, payload] of [
  ['interview:test-ce', 'CE', { id: 'test-ce', candidate: { name: 'Synthetic CE' } }],
  ['interview:test-eow', 'EOW', { id: 'test-eow', candidate: { name: 'Synthetic EOW' } }],
  ['private-guidance-CE', 'CE', { questions: ['synthetic confidential guidance'] }],
  ['private-guidance-EOW', 'EOW', { questions: ['synthetic confidential guidance'] }],
  ['interviewer-profile-eow', 'EOW', { name: 'Synthetic interviewer', signatureDataUrl: '' }]
]) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = encoder.encode(`${id}|${module}|1`);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, encoder.encode(JSON.stringify(payload)));
  records.push({ id, module, schemaVersion: 1, iv: Buffer.from(iv).toString('base64'), cipher: Buffer.from(cipher).toString('base64'), updatedAt: new Date().toISOString() });
}
const meta = new Map([['vault', { mode: 'development-no-passphrase', createdAt: new Date().toISOString() }]]);
globalThis.indexedDB = {
  open() {
    const request = {};
    queueMicrotask(() => {
      request.result = {
        transaction(storeName) {
          return { objectStore() {
            return {
              getAll() { const r = {}; queueMicrotask(() => { r.result = structuredClone(records); r.onsuccess?.(); }); return r; },
              get(id) { const r = {}; queueMicrotask(() => { r.result = structuredClone(meta.get(id)); r.onsuccess?.(); }); return r; }
            };
          }};
        },
        close() {}
      };
      request.onsuccess?.();
    });
    return request;
  }
};
const source = await readFile(new URL('../vault-backup.js', import.meta.url), 'utf8');
const { createVaultBackup, inspectVaultBackup } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

test('encrypted backup round-trip preserves all synthetic records including private Guidance', async () => {
  const json = await createVaultBackup(key, 'synthetic-backup-passphrase');
  const envelope = JSON.parse(json);
  assert.equal(envelope.format, 'ER-INTERVIEW-VAULT-BACKUP');
  assert.equal(envelope.version, 1);
  assert.equal(json.includes('synthetic confidential guidance'), false, 'Guidance must not appear in plaintext');
  const restored = await inspectVaultBackup(json, 'synthetic-backup-passphrase');
  assert.equal(restored.recordCount, 5);
  assert.deepEqual(new Set(restored.records.map(x => x.id)), new Set(records.map(x => x.id)));
  assert.ok(restored.records.some(x => x.id === 'private-guidance-CE'));
  assert.ok(restored.records.some(x => x.id === 'private-guidance-EOW'));
});

test('wrong backup passphrase is rejected', async () => {
  const json = await createVaultBackup(key, 'synthetic-backup-passphrase');
  await assert.rejects(() => inspectVaultBackup(json, 'wrong-backup-passphrase'), /Incorrect backup passphrase|integrity check failed/);
});

test('tampered ciphertext is rejected', async () => {
  const envelope = JSON.parse(await createVaultBackup(key, 'synthetic-backup-passphrase'));
  const bytes = Buffer.from(envelope.cipher.ciphertext, 'base64');
  bytes[bytes.length - 1] ^= 1;
  envelope.cipher.ciphertext = bytes.toString('base64');
  await assert.rejects(() => inspectVaultBackup(JSON.stringify(envelope), 'synthetic-backup-passphrase'), /integrity check failed/);
});

test('unsupported archive version is rejected', async () => {
  const envelope = JSON.parse(await createVaultBackup(key, 'synthetic-backup-passphrase'));
  envelope.version = 99;
  await assert.rejects(() => inspectVaultBackup(JSON.stringify(envelope), 'synthetic-backup-passphrase'), /Unsupported backup format or version/);
});

test('malformed JSON is rejected', async () => {
  await assert.rejects(() => inspectVaultBackup('{not-json', 'synthetic-backup-passphrase'), /not valid JSON/);
});
