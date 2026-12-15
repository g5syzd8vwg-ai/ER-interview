/**
 * Password-encrypted backup envelope for Unified Vault v2.
 *
 * The archive contains the Vault metadata and already-encrypted record
 * envelopes. Candidate data and Guidance are never serialized in plaintext.
 * Restoring requires both the backup passphrase and the original Vault
 * passphrase; the target database must be empty.
 */

export const UNIFIED_BACKUP_FORMAT = "UNIFIED-SEAFARER-VAULT-BACKUP";
export const UNIFIED_BACKUP_VERSION = 1;
export const UNIFIED_BACKUP_KDF = "PBKDF2-HMAC-SHA-256";
export const UNIFIED_BACKUP_ITERATIONS = 650000;
export const UNIFIED_BACKUP_CIPHER = "AES-256-GCM";
const BACKUP_AAD = "UNIFIED-SEAFARER-VAULT-BACKUP|1";

function encodeBase64(value) {
  let binary = "";
  for (const byte of value) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function decodeBase64(value) {
  if (typeof value !== "string" || !value) throw new Error("Invalid backup encoding.");
  const binary = atob(value);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}
function textBytes(value) { return new TextEncoder().encode(value); }
function validatePassphrase(value) {
  if (typeof value !== "string" || Array.from(value).length < 12) {
    throw new Error("Backup passphrase must contain at least 12 characters.");
  }
}
function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
async function deriveKey(passphrase, salt, cryptoProvider) {
  validatePassphrase(passphrase);
  const material = await cryptoProvider.subtle.importKey(
    "raw",
    textBytes(passphrase.normalize("NFC")),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return cryptoProvider.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations: UNIFIED_BACKUP_ITERATIONS,
      hash: "SHA-256"
    },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}
function validateSnapshot(snapshot, envelopeRecordCount, privateAssetCount = undefined) {
  if (!isObject(snapshot) ||
      snapshot.format !== "UNIFIED-SEAFARER-VAULT-SNAPSHOT" ||
      snapshot.version !== 1 ||
      !isObject(snapshot.vaultMeta) ||
      !Array.isArray(snapshot.sealedRecords) ||
      (snapshot.sealedPrivateAssets !== undefined && !Array.isArray(snapshot.sealedPrivateAssets))) {
    throw new Error("Backup payload is not a supported Unified Vault snapshot.");
  }
  if (snapshot.sealedRecords.length !== envelopeRecordCount) {
    throw new Error("Backup record count does not match the encrypted payload.");
  }
  const actualPrivateAssetCount = (snapshot.sealedPrivateAssets || []).length;
  if (privateAssetCount !== undefined && actualPrivateAssetCount !== privateAssetCount) {
    throw new Error("Backup private asset count does not match the encrypted payload.");
  }
  return snapshot;
}

/**
 * Exports only ciphertext envelopes from an unlocked, fully validated Vault.
 * Returns a JSON string suitable for a local file download.
 */
export async function createUnifiedVaultBackup(repository, passphrase, {
  cryptoProvider = globalThis.crypto,
  clock = () => new Date()
} = {}) {
  if (!repository || typeof repository.exportBackupSnapshot !== "function" ||
      repository.isUnlocked !== true) {
    throw new Error("Unlock the Unified Vault before creating a backup.");
  }
  if (!cryptoProvider?.subtle || typeof cryptoProvider.getRandomValues !== "function") {
    throw new Error("Web Crypto is unavailable.");
  }
  validatePassphrase(passphrase);
  const snapshot = await repository.exportBackupSnapshot();
  const privateAssetCount = (snapshot.sealedPrivateAssets || []).length;
  validateSnapshot(snapshot, snapshot.sealedRecords.length, privateAssetCount);

  const salt = cryptoProvider.getRandomValues(new Uint8Array(16));
  const iv = cryptoProvider.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, cryptoProvider);
  const clockValue = clock();
  const createdAt = (clockValue instanceof Date ? clockValue : new Date(clockValue)).toISOString();
  const cipher = await cryptoProvider.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: textBytes(BACKUP_AAD), tagLength: 128 },
    key,
    textBytes(JSON.stringify(snapshot))
  );
  const archive = {
    format: UNIFIED_BACKUP_FORMAT,
    version: UNIFIED_BACKUP_VERSION,
    kdf: UNIFIED_BACKUP_KDF,
    iterations: UNIFIED_BACKUP_ITERATIONS,
    cipher: UNIFIED_BACKUP_CIPHER,
    createdAt,
    recordCount: snapshot.sealedRecords.length,
    privateAssetCount,
    salt: encodeBase64(salt),
    iv: encodeBase64(iv),
    ciphertext: encodeBase64(new Uint8Array(cipher))
  };
  return JSON.stringify(archive);
}

/**
 * Decrypts and structurally validates a backup without writing to IndexedDB.
 * The return value contains encrypted record envelopes, not plaintext records.
 */
export async function inspectUnifiedVaultBackup(source, passphrase, {
  cryptoProvider = globalThis.crypto
} = {}) {
  if (typeof source !== "string" || !source.trim()) throw new TypeError("Backup file content is required.");
  if (!cryptoProvider?.subtle) throw new Error("Web Crypto is unavailable.");
  validatePassphrase(passphrase);
  let archive;
  try { archive = JSON.parse(source); }
  catch { throw new Error("Backup file is not valid JSON."); }

  if (!isObject(archive) || archive.format !== UNIFIED_BACKUP_FORMAT ||
      archive.version !== UNIFIED_BACKUP_VERSION ||
      archive.kdf !== UNIFIED_BACKUP_KDF ||
      archive.iterations !== UNIFIED_BACKUP_ITERATIONS ||
      archive.cipher !== UNIFIED_BACKUP_CIPHER ||
      !Number.isInteger(archive.recordCount) || archive.recordCount < 0 ||
      (archive.privateAssetCount !== undefined &&
        (!Number.isInteger(archive.privateAssetCount) || archive.privateAssetCount < 0)) ||
      typeof archive.createdAt !== "string" || Number.isNaN(Date.parse(archive.createdAt))) {
    throw new Error("Unsupported Unified Vault backup format or metadata.");
  }
  let plain;
  try {
    const key = await deriveKey(passphrase, decodeBase64(archive.salt), cryptoProvider);
    plain = await cryptoProvider.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: decodeBase64(archive.iv),
        additionalData: textBytes(BACKUP_AAD),
        tagLength: 128
      },
      key,
      decodeBase64(archive.ciphertext)
    );
  } catch {
    throw new Error("Backup verification failed: incorrect passphrase or damaged archive.");
  }
  let snapshot;
  try { snapshot = JSON.parse(new TextDecoder().decode(plain)); }
  catch { throw new Error("Decrypted backup payload is not valid JSON."); }
  validateSnapshot(snapshot, archive.recordCount, archive.privateAssetCount ?? 0);
  return Object.freeze({
    format: archive.format,
    version: archive.version,
    createdAt: archive.createdAt,
    recordCount: archive.recordCount,
    privateAssetCount: archive.privateAssetCount ?? (snapshot.sealedPrivateAssets || []).length,
    snapshot
  });
}

/** Restores an inspected archive to an empty target Vault. */
export async function restoreUnifiedVaultBackup(repository, verifiedBackup, vaultPassphrase) {
  if (!repository || typeof repository.restoreBackupSnapshot !== "function") {
    throw new TypeError("Unified Vault repository does not support verified restore.");
  }
  if (!isObject(verifiedBackup) || verifiedBackup.format !== UNIFIED_BACKUP_FORMAT ||
      verifiedBackup.version !== UNIFIED_BACKUP_VERSION) {
    throw new Error("A verified Unified Vault backup is required.");
  }
  return repository.restoreBackupSnapshot(verifiedBackup.snapshot, vaultPassphrase);
}
