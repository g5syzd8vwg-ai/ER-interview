// Portable encrypted backup format for the Engine Department Interview Vault.
// This module is intentionally not wired into the live UI until browser-level restore tests pass.
const DB_NAME = 'engine-dept-interview-phase1';
const DB_VERSION = 1;
const FORMAT = 'ER-INTERVIEW-VAULT-BACKUP';
const FORMAT_VERSION = 1;
const KDF_ITERATIONS = 650000;
const MAX_BACKUP_BYTES = 100 * 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
function readAll(storeName) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const request = db.transaction(storeName, 'readonly').objectStore(storeName).getAll();
    request.onsuccess = () => { resolve(request.result); db.close(); };
    request.onerror = () => { reject(request.error); db.close(); };
  }));
}
function readMeta(id) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const request = db.transaction('meta', 'readonly').objectStore('meta').get(id);
    request.onsuccess = () => { resolve(request.result); db.close(); };
    request.onerror = () => { reject(request.error); db.close(); };
  }));
}
function b64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  }
  return btoa(binary);
}
function unb64(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error('Invalid base64 field.');
  return Uint8Array.from(atob(value), c => c.charCodeAt(0));
}
function randomBytes(length) { return crypto.getRandomValues(new Uint8Array(length)); }
function validatePassphrase(passphrase) {
  if (typeof passphrase !== 'string' || passphrase.length < 12) {
    throw new Error('Backup passphrase must contain at least 12 characters.');
  }
}
async function deriveBackupKey(passphrase, salt, iterations) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}
async function importMasterKey(raw) {
  if (!(raw instanceof Uint8Array) || raw.byteLength !== 32) throw new Error('Invalid Vault master key.');
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
}
async function verifyRecords(masterKey, records) {
  const ids = new Set();
  for (const record of records) {
    if (!record || typeof record.id !== 'string' || !record.id || ids.has(record.id)) throw new Error('Backup contains a missing or duplicate record ID.');
    ids.add(record.id);
    if (!['CE', 'EOW'].includes(record.module) || record.schemaVersion !== 1) throw new Error('Backup contains an unsupported record module or schema version.');
    if (typeof record.iv !== 'string' || typeof record.cipher !== 'string') throw new Error('Backup contains an incomplete encrypted record.');
    const aad = encoder.encode(`${record.id}|${record.module}|${record.schemaVersion}`);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: unb64(record.iv), additionalData: aad },
      masterKey,
      unb64(record.cipher)
    );
    JSON.parse(decoder.decode(plain));
  }
  return ids.size;
}
function validateSnapshot(snapshot) {
  if (!snapshot || snapshot.snapshotVersion !== 1 || !Array.isArray(snapshot.records) || !snapshot.masterKey) {
    throw new Error('Backup payload structure is invalid or unsupported.');
  }
  if (snapshot.records.length > 100000) throw new Error('Backup contains too many records.');
  const allowedMeta = ['vault'];
  if (snapshot.meta && Object.keys(snapshot.meta).some(k => !allowedMeta.includes(k))) {
    throw new Error('Backup contains unexpected metadata.');
  }
  return true;
}

// Creates an encrypted portable archive. The raw master key exists only inside AES-GCM ciphertext.
export async function createVaultBackup(masterKey, backupPassphrase) {
  validatePassphrase(backupPassphrase);
  const records = await readAll('sealed');
  const count = await verifyRecords(masterKey, records);
  const rawMasterKey = new Uint8Array(await crypto.subtle.exportKey('raw', masterKey));
  const snapshot = {
    snapshotVersion: 1,
    createdAt: new Date().toISOString(),
    recordCount: count,
    masterKey: b64(rawMasterKey),
    records,
    meta: { vault: await readMeta('vault') || null }
  };
  const plaintext = encoder.encode(JSON.stringify(snapshot));
  rawMasterKey.fill(0);
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveBackupKey(backupPassphrase, salt, KDF_ITERATIONS);
  const aad = encoder.encode(`${FORMAT}|${FORMAT_VERSION}`);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, key, plaintext);
  plaintext.fill(0);
  const envelope = {
    format: FORMAT,
    version: FORMAT_VERSION,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: KDF_ITERATIONS, salt: b64(salt) },
    cipher: { name: 'AES-256-GCM', iv: b64(iv), ciphertext: b64(new Uint8Array(ciphertext)) }
  };
  return JSON.stringify(envelope, null, 2);
}

// Decrypts and fully authenticates the archive in memory. It does not write to IndexedDB.
export async function inspectVaultBackup(jsonText, backupPassphrase) {
  validatePassphrase(backupPassphrase);
  if (typeof jsonText !== 'string' || encoder.encode(jsonText).byteLength > MAX_BACKUP_BYTES) {
    throw new Error('Backup file is missing or exceeds the 100 MB safety limit.');
  }
  let envelope;
  try { envelope = JSON.parse(jsonText); } catch { throw new Error('Backup file is not valid JSON.'); }
  if (envelope?.format !== FORMAT || envelope.version !== FORMAT_VERSION) throw new Error('Unsupported backup format or version.');
  if (envelope.kdf?.name !== 'PBKDF2' || envelope.kdf.hash !== 'SHA-256' ||
      envelope.kdf.iterations !== KDF_ITERATIONS || envelope.cipher?.name !== 'AES-256-GCM') {
    throw new Error('Backup cryptographic parameters are unsupported.');
  }
  const salt = unb64(envelope.kdf.salt);
  const iv = unb64(envelope.cipher.iv);
  const ciphertext = unb64(envelope.cipher.ciphertext);
  if (salt.length !== 16 || iv.length !== 12 || ciphertext.length < 32) throw new Error('Backup cryptographic fields are malformed.');
  const key = await deriveBackupKey(backupPassphrase, salt, KDF_ITERATIONS);
  let plain;
  try {
    plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: encoder.encode(`${FORMAT}|${FORMAT_VERSION}`) },
      key,
      ciphertext
    );
  } catch {
    throw new Error('Incorrect backup passphrase or backup integrity check failed.');
  }
  let snapshot;
  try { snapshot = JSON.parse(decoder.decode(plain)); } catch { throw new Error('Decrypted backup payload is invalid.'); }
  validateSnapshot(snapshot);
  const masterKey = await importMasterKey(unb64(snapshot.masterKey));
  const verifiedCount = await verifyRecords(masterKey, snapshot.records);
  if (verifiedCount !== snapshot.recordCount) throw new Error('Backup record count does not match its manifest.');
  const ids = snapshot.records.map(r => r.id);
  if (ids.includes('development-key')) throw new Error('Backup contains forbidden key metadata.');
  return {
    format: FORMAT,
    version: FORMAT_VERSION,
    createdAt: snapshot.createdAt,
    recordCount: verifiedCount,
    records: snapshot.records,
    masterKey,
    vaultMetadata: snapshot.meta?.vault ?? null
  };
}
