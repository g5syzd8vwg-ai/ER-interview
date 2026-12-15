import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { webcrypto } from 'node:crypto';
import 'fake-indexeddb/auto';

if (!globalThis.crypto) Object.defineProperty(globalThis, 'crypto', { value: webcrypto });
globalThis.btoa ??= value => Buffer.from(value, 'binary').toString('base64');
globalThis.atob ??= value => Buffer.from(value, 'base64').toString('binary');

const DB = 'engine-dept-interview-phase1';
async function resetDb() {
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB);
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Test database deletion was blocked.'));
  });
}
async function loadModule(path) {
  const source = await readFile(new URL(path, import.meta.url), 'utf8');
  return import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
}

test('isolated IndexedDB: Development → Production → encrypted backup → independent restore', async () => {
  await resetDb();
  const storage = await loadModule('../storage.js');
  const backupApi = await loadModule('../vault-backup.js');

  const sourceKey = await storage.unlockDevelopmentVault();
  const fixtures = [
    ['interview:synthetic-ce', 'CE', { id: 'synthetic-ce', candidate: { name: 'Synthetic CE' } }],
    ['interview:synthetic-eow', 'EOW', { id: 'synthetic-eow', candidate: { name: 'Synthetic EOW' } }],
    ['private-guidance-CE', 'CE', { text: 'CE synthetic private guidance' }],
    ['private-guidance-EOW', 'EOW', { text: 'EOW synthetic private guidance' }],
    ['interviewer-profile-eow', 'EOW', { name: 'Synthetic interviewer', signatureDataUrl: '' }]
  ];
  for (const [id, module, payload] of fixtures) await storage.sealObject(sourceKey, id, module, payload);

  const migrated = await storage.migrateDevelopmentVaultToProduction('synthetic-production-passphrase');
  assert.equal(migrated.recordCount, fixtures.length);
  assert.equal(await storage.vaultMode(), 'production');
  assert.equal(await storage.developmentVaultAvailable(), false);
  await assert.rejects(() => storage.unlockVault('incorrect-production-passphrase'), /Incorrect passphrase/);
  const unlockedSourceKey = await storage.unlockVault('synthetic-production-passphrase');
  for (const [id, , payload] of fixtures) assert.deepEqual(await storage.openObject(unlockedSourceKey, id), payload);

  const archive = await backupApi.createVaultBackup(unlockedSourceKey, 'synthetic-backup-passphrase');
  assert.equal(archive.includes('private guidance'), false);
  const verified = await backupApi.inspectVaultBackup(archive, 'synthetic-backup-passphrase');
  assert.equal(verified.recordCount, fixtures.length);

  // A separate empty IndexedDB database state represents a different browser/profile.
  await resetDb();
  assert.equal(await storage.vaultMode(), 'empty');
  const restored = await storage.restoreVaultSnapshot(verified, 'synthetic-restored-vault-passphrase');
  assert.equal(restored.recordCount, fixtures.length);
  assert.equal(await storage.vaultMode(), 'production');
  const restoredKey = await storage.unlockVault('synthetic-restored-vault-passphrase');
  for (const [id, , payload] of fixtures) assert.deepEqual(await storage.openObject(restoredKey, id), payload);
  assert.equal(await storage.countRecords(), fixtures.length);

  // Restore must refuse to overwrite a non-empty target and preserve its data.
  await assert.rejects(
    () => storage.restoreVaultSnapshot(verified, 'another-synthetic-passphrase'),
    /target is not empty/
  );
  assert.equal(await storage.countRecords(), fixtures.length);
  for (const [id, , payload] of fixtures) assert.deepEqual(await storage.openObject(restoredKey, id), payload);
  await resetDb();
});
