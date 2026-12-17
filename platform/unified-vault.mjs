/**
 * Isolated encrypted Vault v2 for the unified Seafarer Interview PWA.
 *
 * This module opens only its own database. It never opens, upgrades, deletes,
 * or writes the legacy ER or MST databases.
 *
 * Crypto:
 * - PBKDF2-HMAC-SHA-256 (650,000 iterations) derives an AES-256-GCM wrapping key.
 * - A random 256-bit data-encryption key (DEK) encrypts each interview record.
 * - The DEK is wrapped by the passphrase-derived key.
 * - Record AAD binds the ciphertext to Vault version, record ID, module ID and
 *   storage schema version.
 *
 * Only record identity/type metadata remains in cleartext in IndexedDB.
 */

export const UNIFIED_VAULT_DB_NAME = "unified-seafarer-interview";
export const UNIFIED_VAULT_DB_VERSION = 2;
export const UNIFIED_VAULT_SCHEMA_VERSION = 1;
export const UNIFIED_VAULT_KDF_ITERATIONS = 650000;
export const UNIFIED_VAULT_STORES = Object.freeze([
  "meta",
  "sealedRecords",
  "privateAssets",
  "migrationLedger"
]);

const META_KEY = "vault";
const VAULT_AAD = "UNIFIED-SEAFARER-VAULT|1|DEK";
const RECORD_AAD_PREFIX = "UNIFIED-SEAFARER-VAULT|1|RECORD|";
const PRIVATE_ASSET_AAD_PREFIX = "UNIFIED-SEAFARER-VAULT|1|PRIVATE-ASSET|";

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function encodeBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeBase64(value) {
  if (typeof value !== "string" || !value) throw new Error("Invalid Vault ciphertext encoding.");
  const binary = atob(value);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function bytes(value) {
  return new TextEncoder().encode(value);
}

function validatePassphrase(passphrase) {
  if (typeof passphrase !== "string" || Array.from(passphrase).length < 12) {
    throw new Error("Vault passphrase must contain at least 12 characters.");
  }
}
function validatePin(pin) {
  if (typeof pin !== "string" || !/^\d{4}$/.test(pin)) {
    throw new Error("Vault PIN must contain exactly four digits.");
  }
}
function validateCredential(value, mode = "passphrase") {
  if (mode === "pin") validatePin(value);
  else validatePassphrase(value);
}

function validateModuleRecord(record, registry) {
  if (!isObject(record) || typeof record.id !== "string" || !record.id.trim() ||
      typeof record.module !== "string" || !record.module.trim()) {
    throw new Error("Vault record must contain a non-empty ID and module.");
  }
  const adapter = registry?.get?.(record.module);
  if (!adapter || typeof adapter.validateRecord !== "function") {
    throw new Error("No registered validator for Vault module " + record.module + ".");
  }
  return adapter;
}

function recordAad(id, moduleId, schemaVersion) {
  return RECORD_AAD_PREFIX + id + "|" + moduleId + "|" + schemaVersion;
}
function privateAssetAad(id, moduleId, schemaVersion) {
  return PRIVATE_ASSET_AAD_PREFIX + id + "|" + moduleId + "|" + schemaVersion;
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB request failed."));
  });
}

function transactionResult(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error || new Error("IndexedDB transaction aborted."));
    transaction.onerror = () => reject(transaction.error || new Error("IndexedDB transaction failed."));
  });
}

export function createUnifiedVaultRepository({
  registry,
  dbName = UNIFIED_VAULT_DB_NAME,
  indexedDBProvider = globalThis.indexedDB,
  cryptoProvider = globalThis.crypto,
  clock = () => new Date()
} = {}) {
  if (!registry || typeof registry.get !== "function") throw new TypeError("A module registry is required.");
  if (!indexedDBProvider || typeof indexedDBProvider.open !== "function") {
    throw new Error("IndexedDB is not available in this environment.");
  }
  if (!cryptoProvider?.subtle || typeof cryptoProvider.getRandomValues !== "function") {
    throw new Error("Web Crypto is not available in this environment.");
  }
  if (typeof dbName !== "string" || !dbName.trim()) throw new TypeError("A valid isolated Vault database name is required.");

  let database = null;
  let dataKey = null;
  let closed = false;

  function nowIso() {
    const value = clock();
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) throw new Error("Vault clock returned an invalid date.");
    return date.toISOString();
  }

  async function openDatabase() {
    if (closed) throw new Error("Vault repository is closed.");
    if (database) return database;
    database = await new Promise((resolve, reject) => {
      const request = indexedDBProvider.open(dbName, UNIFIED_VAULT_DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
        if (!db.objectStoreNames.contains("sealedRecords")) db.createObjectStore("sealedRecords", { keyPath: "id" });
        if (!db.objectStoreNames.contains("privateAssets")) db.createObjectStore("privateAssets", { keyPath: "id" });
        if (!db.objectStoreNames.contains("migrationLedger")) db.createObjectStore("migrationLedger", { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Unable to open the isolated Vault database."));
      request.onblocked = () => reject(new Error("Vault database open is blocked by another connection."));
    });
    database.onversionchange = () => {
      database.close();
      database = null;
      dataKey = null;
    };
    return database;
  }

  async function readValue(storeName, key) {
    const db = await openDatabase();
    const tx = db.transaction(storeName, "readonly");
    const done = transactionResult(tx);
    const result = await requestResult(tx.objectStore(storeName).get(key));
    await done;
    return result;
  }

  async function readAll(storeName) {
    const db = await openDatabase();
    const tx = db.transaction(storeName, "readonly");
    const done = transactionResult(tx);
    const result = await requestResult(tx.objectStore(storeName).getAll());
    await done;
    return result;
  }

  async function deleteValue(storeName, key) {
    const db = await openDatabase();
    const tx = db.transaction(storeName, "readwrite");
    const done = transactionResult(tx);
    const request = tx.objectStore(storeName).delete(key);
    await Promise.all([requestResult(request), done]);
  }

  async function writeValue(storeName, value, mode = "put") {
    const db = await openDatabase();
    const tx = db.transaction(storeName, "readwrite");
    const done = transactionResult(tx);
    const store = tx.objectStore(storeName);
    const request = mode === "add" ? store.add(value) : store.put(value);
    await Promise.all([requestResult(request), done]);
  }

  async function deriveWrappingKey(passphrase, salt, mode = "passphrase") {
    validateCredential(passphrase, mode);
    const material = await cryptoProvider.subtle.importKey(
      "raw",
      bytes(passphrase.normalize("NFC")),
      "PBKDF2",
      false,
      ["deriveKey"]
    );
    return cryptoProvider.subtle.deriveKey(
      {
        name: "PBKDF2",
        salt,
        iterations: UNIFIED_VAULT_KDF_ITERATIONS,
        hash: "SHA-256"
      },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
  }

  async function encryptWithKey(key, plainBytes, aad) {
    const iv = cryptoProvider.getRandomValues(new Uint8Array(12));
    const cipher = await cryptoProvider.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: bytes(aad), tagLength: 128 },
      key,
      plainBytes
    );
    return { iv: encodeBase64(iv), cipher: encodeBase64(new Uint8Array(cipher)) };
  }

  async function decryptWithKey(key, sealed, aad) {
    const plain = await cryptoProvider.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: decodeBase64(sealed.iv),
        additionalData: bytes(aad),
        tagLength: 128
      },
      key,
      decodeBase64(sealed.cipher)
    );
    return new Uint8Array(plain);
  }

  function requireUnlocked() {
    if (!dataKey) throw new Error("Vault is locked.");
  }

  async function encryptRecord(record) {
    const schemaVersion = UNIFIED_VAULT_SCHEMA_VERSION;
    const aad = recordAad(record.id, record.module, schemaVersion);
    const sealed = await encryptWithKey(dataKey, bytes(JSON.stringify(record)), aad);
    return {
      id: record.id,
      module: record.module,
      schemaVersion,
      iv: sealed.iv,
      cipher: sealed.cipher,
      updatedAt: record.updatedAt || nowIso()
    };
  }

  async function encryptPrivateAsset(asset) {
    const aad = privateAssetAad(asset.id, asset.module, asset.schemaVersion);
    const sealed = await encryptWithKey(dataKey, bytes(JSON.stringify(asset.payload)), aad);
    return {
      id: asset.id,
      module: asset.module,
      schemaVersion: asset.schemaVersion,
      iv: sealed.iv,
      cipher: sealed.cipher,
      updatedAt: nowIso()
    };
  }

  async function decryptPrivateAsset(sealed) {
    if (!isObject(sealed) || typeof sealed.id !== "string" || !sealed.id.trim() ||
        typeof sealed.module !== "string" || !sealed.module.trim() ||
        !Number.isInteger(sealed.schemaVersion) || sealed.schemaVersion !== 1 ||
        typeof sealed.updatedAt !== "string" || Number.isNaN(Date.parse(sealed.updatedAt))) {
      throw new Error("Sealed private Guidance metadata is invalid or unsupported.");
    }
    const plain = await decryptWithKey(
      dataKey,
      sealed,
      privateAssetAad(sealed.id, sealed.module, sealed.schemaVersion)
    );
    let payload;
    try {
      payload = JSON.parse(new TextDecoder().decode(plain));
    } catch {
      throw new Error("Decrypted private Guidance payload is not valid JSON.");
    }
    return Object.freeze({
      id: sealed.id,
      module: sealed.module,
      schemaVersion: sealed.schemaVersion,
      updatedAt: sealed.updatedAt,
      payload
    });
  }

  async function decryptRecord(sealed) {
    if (!isObject(sealed) || typeof sealed.id !== "string" ||
        typeof sealed.module !== "string" ||
        sealed.schemaVersion !== UNIFIED_VAULT_SCHEMA_VERSION) {
      throw new Error("Sealed Vault record metadata is invalid or unsupported.");
    }
    const plain = await decryptWithKey(
      dataKey,
      sealed,
      recordAad(sealed.id, sealed.module, sealed.schemaVersion)
    );
    let record;
    try {
      record = JSON.parse(new TextDecoder().decode(plain));
    } catch {
      throw new Error("Decrypted Vault record is not valid JSON.");
    }
    if (record.id !== sealed.id || record.module !== sealed.module) {
      throw new Error("Vault record identity does not match its authenticated metadata.");
    }
    const adapter = validateModuleRecord(record, registry);
    await adapter.validateRecord(record);
    return record;
  }

  return Object.freeze({
    get databaseName() { return dbName; },
    get isUnlocked() { return dataKey !== null; },

    async getStatus() {
      const meta = await readValue("meta", META_KEY);
      const recordCount = await this.count();
      const privateAssetCount = (await readAll("privateAssets")).length;
      return Object.freeze({
        initialized: Boolean(meta),
        authMode: meta?.authMode === "pin" ? "pin" : "passphrase",
        unlocked: dataKey !== null,
        recordCount,
        privateAssetCount,
        databaseName: dbName,
        version: UNIFIED_VAULT_DB_VERSION
      });
    },

    async createVault(passphrase) {
      const existing = await readValue("meta", META_KEY);
      if (existing) throw new Error("Unified Vault already exists. Use unlockVault instead.");
      const authMode = /^\d{4}$/.test(passphrase) ? "pin" : "passphrase";
      validateCredential(passphrase, authMode);

      const salt = cryptoProvider.getRandomValues(new Uint8Array(16));
      const masterRaw = cryptoProvider.getRandomValues(new Uint8Array(32));
      const wrappingKey = await deriveWrappingKey(passphrase, salt, authMode);
      const wrapped = await encryptWithKey(wrappingKey, masterRaw, VAULT_AAD);
      const meta = {
        key: META_KEY,
        format: "UNIFIED-SEAFARER-VAULT",
        version: UNIFIED_VAULT_DB_VERSION,
        kdf: "PBKDF2-HMAC-SHA-256",
        authMode,
        iterations: UNIFIED_VAULT_KDF_ITERATIONS,
        cipher: "AES-256-GCM",
        salt: encodeBase64(salt),
        wrapIv: wrapped.iv,
        wrappedKey: wrapped.cipher,
        createdAt: nowIso()
      };
      await writeValue("meta", meta, "add");
      dataKey = await cryptoProvider.subtle.importKey(
        "raw",
        masterRaw,
        { name: "AES-GCM" },
        false,
        ["encrypt", "decrypt"]
      );
      masterRaw.fill(0);
      return Object.freeze({
        databaseName: dbName,
        version: UNIFIED_VAULT_DB_VERSION,
        kdf: meta.kdf,
        iterations: meta.iterations,
        createdAt: meta.createdAt
      });
    },

    async unlockVault(passphrase) {
      const meta = await readValue("meta", META_KEY);
      const authMode = meta?.authMode === "pin" ? "pin" : "passphrase";
      validateCredential(passphrase, authMode);
      if (!meta || meta.format !== "UNIFIED-SEAFARER-VAULT" ||
          ![1, UNIFIED_VAULT_DB_VERSION].includes(meta.version) ||
          meta.kdf !== "PBKDF2-HMAC-SHA-256" ||
          meta.iterations !== UNIFIED_VAULT_KDF_ITERATIONS ||
          meta.cipher !== "AES-256-GCM") {
        throw new Error("Unified Vault metadata is missing or unsupported.");
      }
      try {
        const wrappingKey = await deriveWrappingKey(passphrase, decodeBase64(meta.salt), authMode);
        const masterRaw = await decryptWithKey(
          wrappingKey,
          { iv: meta.wrapIv, cipher: meta.wrappedKey },
          VAULT_AAD
        );
        if (masterRaw.length !== 32) throw new Error("Invalid master-key length.");
        dataKey = await cryptoProvider.subtle.importKey(
          "raw",
          masterRaw,
          { name: "AES-GCM" },
          false,
          ["encrypt", "decrypt"]
        );
        masterRaw.fill(0);
      } catch {
        dataKey = null;
        throw new Error("Vault unlock failed: invalid passphrase or corrupted key metadata.");
      }
      return true;
    },

    async changeUnlockCredential(currentCredential, newCredential, newMode) {
      requireUnlocked();
      const meta = await readValue("meta", META_KEY);
      const currentMode = meta?.authMode === "pin" ? "pin" : "passphrase";
      if (!meta || meta.format !== "UNIFIED-SEAFARER-VAULT") throw new Error("Vault metadata is unavailable.");
      validateCredential(currentCredential, currentMode);
      validateCredential(newCredential, newMode);
      const currentWrappingKey = await deriveWrappingKey(currentCredential, decodeBase64(meta.salt), currentMode);
      let masterRaw;
      try {
        masterRaw = await decryptWithKey(currentWrappingKey, { iv: meta.wrapIv, cipher: meta.wrappedKey }, VAULT_AAD);
      } catch {
        throw new Error("Current Vault credential is incorrect.");
      }
      const salt = cryptoProvider.getRandomValues(new Uint8Array(16));
      try {
        const newWrappingKey = await deriveWrappingKey(newCredential, salt, newMode);
        const wrapped = await encryptWithKey(newWrappingKey, masterRaw, VAULT_AAD);
        await writeValue("meta", { ...meta, authMode: newMode, salt: encodeBase64(salt), wrapIv: wrapped.iv, wrappedKey: wrapped.cipher, updatedAt: nowIso() });
      } finally {
        masterRaw.fill(0);
      }
      return true;
    },

    async changeUnlockPin(currentPassphrase, newPin) {
      return this.changeUnlockCredential(currentPassphrase, newPin, "pin");
    },

    lock() {
      dataKey = null;
    },

    async insert(record) {
      requireUnlocked();
      const adapter = validateModuleRecord(record, registry);
      await adapter.validateRecord(record);
      const sealed = await encryptRecord(record);
      await writeValue("sealedRecords", sealed, "add");
      return Object.freeze({ id: sealed.id, module: sealed.module, updatedAt: sealed.updatedAt });
    },

    async delete(id) {
      requireUnlocked();
      if (typeof id !== "string" || !id) throw new TypeError("A record ID is required.");
      const existing = await readValue("sealedRecords", id);
      if (!existing) throw new Error("Vault record does not exist.");
      await deleteValue("sealedRecords", id);
      return Object.freeze({ id, deleted: true });
    },

    async get(id) {
      requireUnlocked();
      if (typeof id !== "string" || !id) throw new TypeError("A record ID is required.");
      const sealed = await readValue("sealedRecords", id);
      return sealed ? decryptRecord(sealed) : null;
    },

    async update(id, record) {
      requireUnlocked();
      if (typeof id !== "string" || !id || !isObject(record) || record.id !== id) {
        throw new Error("Vault update must preserve the record ID.");
      }
      const existing = await readValue("sealedRecords", id);
      if (!existing) throw new Error("Vault record does not exist.");
      if (existing.module !== record.module) throw new Error("Vault update cannot change the record module.");
      const previous = await decryptRecord(existing);
      for (const field of ["id", "module", "profileId", "createdAt"]) {
        if (record[field] !== previous[field]) throw new Error("Vault update cannot change record identity field " + field + ".");
      }
      const adapter = validateModuleRecord(record, registry);
      await adapter.validateRecord(record);
      const sealed = await encryptRecord(record);
      await writeValue("sealedRecords", sealed, "put");
      return Object.freeze({ id: sealed.id, module: sealed.module, updatedAt: sealed.updatedAt });
    },

    async listAll() {
      requireUnlocked();
      const sealed = await readAll("sealedRecords");
      const records = [];
      for (const item of sealed) records.push(await decryptRecord(item));
      return records;
    },

    async exportBackupSnapshot() {
      requireUnlocked();
      const meta = await readValue("meta", META_KEY);
      if (!meta || meta.format !== "UNIFIED-SEAFARER-VAULT" ||
          ![1, UNIFIED_VAULT_DB_VERSION].includes(meta.version)) {
        throw new Error("Unified Vault metadata is missing or unsupported.");
      }
      const sealedRecords = await readAll("sealedRecords");
      const sealedPrivateAssets = await readAll("privateAssets");
      // Authenticate every record and private asset before a backup can be exported.
      for (const sealed of sealedRecords) await decryptRecord(sealed);
      for (const sealed of sealedPrivateAssets) await decryptPrivateAsset(sealed);
      return {
        format: "UNIFIED-SEAFARER-VAULT-SNAPSHOT",
        version: 1,
        exportedAt: nowIso(),
        vaultMeta: structuredClone(meta),
        sealedRecords: structuredClone(sealedRecords),
        sealedPrivateAssets: structuredClone(sealedPrivateAssets)
      };
    },

    async restoreBackupSnapshot(snapshot, vaultPassphrase) {
      if (!isObject(snapshot) ||
          snapshot.format !== "UNIFIED-SEAFARER-VAULT-SNAPSHOT" ||
          snapshot.version !== 1 ||
          !isObject(snapshot.vaultMeta) ||
          !Array.isArray(snapshot.sealedRecords) ||
          (snapshot.sealedPrivateAssets !== undefined && !Array.isArray(snapshot.sealedPrivateAssets))) {
        throw new Error("Unsupported Unified Vault backup snapshot.");
      }
      const meta = snapshot.vaultMeta;
      if (meta.key !== META_KEY ||
          meta.format !== "UNIFIED-SEAFARER-VAULT" ||
          ![1, UNIFIED_VAULT_DB_VERSION].includes(meta.version) ||
          meta.kdf !== "PBKDF2-HMAC-SHA-256" ||
          meta.iterations !== UNIFIED_VAULT_KDF_ITERATIONS ||
          meta.cipher !== "AES-256-GCM" ||
          typeof meta.createdAt !== "string" ||
          Number.isNaN(Date.parse(meta.createdAt))) {
        throw new Error("Backup contains unsupported Vault key metadata.");
      }

      // Authenticate the original Vault key and every sealed payload before
      // writing anything to the destination database.
      let restoredDataKey;
      try {
        const salt = decodeBase64(meta.salt);
        if (salt.length !== 16 || decodeBase64(meta.wrapIv).length !== 12) {
          throw new Error("Invalid Vault key metadata lengths.");
        }
        const restoreAuthMode = meta.authMode === "pin" ? "pin" : "passphrase";
        const wrappingKey = await deriveWrappingKey(vaultPassphrase, salt, restoreAuthMode);
        const masterRaw = await decryptWithKey(
          wrappingKey,
          { iv: meta.wrapIv, cipher: meta.wrappedKey },
          VAULT_AAD
        );
        if (masterRaw.length !== 32) throw new Error("Invalid Vault master-key length.");
        restoredDataKey = await cryptoProvider.subtle.importKey(
          "raw",
          masterRaw,
          { name: "AES-GCM" },
          false,
          ["encrypt", "decrypt"]
        );
        masterRaw.fill(0);
      } catch {
        throw new Error("Vault restore verification failed: invalid Vault passphrase or damaged key metadata.");
      }

      const sealedPrivateAssets = snapshot.sealedPrivateAssets || [];
      const seenAssetIds = new Set();
      for (const sealed of sealedPrivateAssets) {
        if (!isObject(sealed) || typeof sealed.id !== "string" || !sealed.id.trim() ||
            typeof sealed.module !== "string" || !sealed.module.trim() ||
            sealed.schemaVersion !== 1 ||
            typeof sealed.updatedAt !== "string" || Number.isNaN(Date.parse(sealed.updatedAt)) ||
            seenAssetIds.has(sealed.id)) {
          throw new Error("Backup contains invalid, duplicate or unsupported private Guidance metadata.");
        }
        seenAssetIds.add(sealed.id);
        try {
          const plain = await decryptWithKey(
            restoredDataKey,
            sealed,
            privateAssetAad(sealed.id, sealed.module, sealed.schemaVersion)
          );
          JSON.parse(new TextDecoder().decode(plain));
        } catch {
          throw new Error("Backup private Guidance authentication failed for " + sealed.id + ".");
        }
      }

      const seenIds = new Set();
      for (const sealed of snapshot.sealedRecords) {
        if (!isObject(sealed) || typeof sealed.id !== "string" || !sealed.id.trim() ||
            typeof sealed.module !== "string" ||
            sealed.schemaVersion !== UNIFIED_VAULT_SCHEMA_VERSION ||
            typeof sealed.updatedAt !== "string" || Number.isNaN(Date.parse(sealed.updatedAt)) ||
            seenIds.has(sealed.id)) {
          throw new Error("Backup contains invalid, duplicate or unsupported encrypted record metadata.");
        }
        seenIds.add(sealed.id);
        let record;
        try {
          const plain = await decryptWithKey(
            restoredDataKey,
            sealed,
            recordAad(sealed.id, sealed.module, sealed.schemaVersion)
          );
          record = JSON.parse(new TextDecoder().decode(plain));
        } catch {
          throw new Error("Backup record authentication failed for " + sealed.id + ".");
        }
        if (record.id !== sealed.id || record.module !== sealed.module ||
            record.updatedAt !== sealed.updatedAt) {
          throw new Error("Backup record identity or timestamp mismatch for " + sealed.id + ".");
        }
        const adapter = validateModuleRecord(record, registry);
        await adapter.validateRecord(record);
      }

      const db = await openDatabase();
      const existingMeta = await readValue("meta", META_KEY);
      const existingRecords = await readAll("sealedRecords");
      const existingAssets = await readAll("privateAssets");
      const existingLedger = await readAll("migrationLedger");
      if (existingMeta || existingRecords.length || existingAssets.length || existingLedger.length) {
        throw new Error("Unified Vault restore target is not empty. No data was overwritten.");
      }

      const tx = db.transaction(["meta", "sealedRecords", "privateAssets"], "readwrite");
      const done = transactionResult(tx);
      const requests = [
        requestResult(tx.objectStore("meta").add(structuredClone(meta))),
        ...snapshot.sealedRecords.map(item =>
          requestResult(tx.objectStore("sealedRecords").add(structuredClone(item)))
        ),
        ...sealedPrivateAssets.map(item =>
          requestResult(tx.objectStore("privateAssets").add(structuredClone(item)))
        )
      ];
      await Promise.all([...requests, done]);
      dataKey = restoredDataKey;
      return Object.freeze({
        recordCount: snapshot.sealedRecords.length,
        privateAssetCount: sealedPrivateAssets.length,
        restored: true
      });
    },

    async applyMigrationBatch(batch, baselineSnapshot) {
      requireUnlocked();
      if (!isObject(batch) ||
          batch.format !== "UNIFIED-SEAFARER-MIGRATION-BATCH" ||
          batch.version !== 1 ||
          typeof batch.migrationId !== "string" || !batch.migrationId.trim() ||
          !["ER", "MST"].includes(batch.source) ||
          typeof batch.sourceDigest !== "string" || !batch.sourceDigest.trim() ||
          !Array.isArray(batch.entries)) {
        throw new Error("A validated and explicitly resolved legacy migration batch is required.");
      }
      if (!isObject(baselineSnapshot) ||
          baselineSnapshot.format !== "UNIFIED-SEAFARER-VAULT-SNAPSHOT" ||
          baselineSnapshot.version !== 1 ||
          !isObject(baselineSnapshot.vaultMeta) ||
          !Array.isArray(baselineSnapshot.sealedRecords)) {
        throw new Error("A verified pre-migration Unified Vault backup is required.");
      }

      if (!isObject(batch.counts) ||
          !Number.isInteger(batch.counts.total) ||
          !Number.isInteger(batch.counts.skipped) ||
          !Number.isInteger(batch.counts.executable) ||
          !Number.isInteger(batch.counts.retainedAuxiliaryAssetCount) ||
          !Array.isArray(batch.auxiliaryAssets) ||
          batch.counts.total !== batch.entries.length + batch.counts.skipped ||
          batch.counts.executable !== batch.entries.length ||
          batch.counts.retainedAuxiliaryAssetCount !== batch.auxiliaryAssets.length ||
          (batch.source === "ER" && batch.auxiliaryAssets.length > 0)) {
        throw new Error("Migration batch summary does not match its prepared entries and retained assets.");
      }
      const sourceIds = new Set();
      const targetIds = new Set();
      const auxiliaryAssetIds = new Set();
      const resolutionCounts = { import: 0, replace_existing: 0, import_as_copy: 0 };
      const prepared = [];
      const preparedAssets = [];
      const recordMap = [];
      for (const asset of batch.auxiliaryAssets) {
        if (batch.source !== "MST" || !isObject(asset) ||
            typeof asset.id !== "string" ||
            !["legacy-mst-retained:bank", "legacy-mst-retained:settings"].includes(asset.id) ||
            asset.module !== "MST" || asset.schemaVersion !== 1 ||
            !isObject(asset.payload) ||
            asset.payload.format !== "UNIFIED-LEGACY-MST-AUXILIARY-RETENTION" ||
            asset.payload.version !== 1 ||
            !["bank", "settings"].includes(asset.payload.sourceKey) ||
            asset.id !== "legacy-mst-retained:" + asset.payload.sourceKey ||
            asset.payload.sourceSchemaVersion !== 1 ||
            asset.payload.sourceDigest !== batch.sourceDigest ||
            asset.payload.activation !== "retained_only_not_applied" ||
            !Object.prototype.hasOwnProperty.call(asset.payload, "retainedPayload")) {
          throw new Error("Migration batch contains an invalid MST auxiliary retention asset.");
        }
        if (auxiliaryAssetIds.has(asset.id)) {
          throw new Error("Migration batch contains duplicate MST auxiliary retention assets.");
        }
        const serialized = JSON.stringify(asset.payload.retainedPayload);
        if (serialized === undefined || new TextEncoder().encode(serialized).length > 16 * 1024 * 1024) {
          throw new Error("MST auxiliary retention payload is invalid or exceeds the 16 MB per-asset limit.");
        }
        auxiliaryAssetIds.add(asset.id);
        preparedAssets.push(await encryptPrivateAsset(asset));
      }
      for (const entry of batch.entries) {
        if (!isObject(entry) || typeof entry.sourceId !== "string" || !entry.sourceId.trim() ||
            typeof entry.targetId !== "string" || !entry.targetId.trim() ||
            typeof entry.moduleId !== "string" ||
            typeof entry.sourceKey !== "string" || !entry.sourceKey ||
            (batch.source === "ER" && !["CE", "EOW"].includes(entry.moduleId)) ||
            (batch.source === "MST" && entry.moduleId !== "MST") ||
            !["import", "replace_existing", "import_as_copy"].includes(entry.resolution) ||
            !isObject(entry.record)) {
          throw new Error("Migration batch contains an invalid import entry.");
        }
        const validSourceKey = batch.source === "MST"
          ? entry.sourceKey === "interview:" + entry.sourceId
          : entry.sourceKey === entry.sourceId || entry.sourceKey === "interview:" + entry.sourceId;
        if (!validSourceKey) throw new Error("Migration batch source key does not match source ID.");
        if ((entry.resolution === "import" || entry.resolution === "replace_existing") &&
            entry.targetId !== entry.sourceId) {
          throw new Error("Import and Replace Existing must preserve the original interview ID.");
        }
        if (entry.resolution === "import_as_copy" && entry.targetId === entry.sourceId) {
          throw new Error("Import as Copy must use a new interview ID.");
        }
        resolutionCounts[entry.resolution] += 1;
        if (sourceIds.has(entry.sourceId) || targetIds.has(entry.targetId)) {
          throw new Error("Migration batch contains duplicate source or target IDs.");
        }
        sourceIds.add(entry.sourceId);
        targetIds.add(entry.targetId);
        if (entry.record.id !== entry.targetId || entry.record.module !== entry.moduleId) {
          throw new Error("Migration entry identity does not match its encrypted target record.");
        }
        const adapter = validateModuleRecord(entry.record, registry);
        await adapter.validateRecord(entry.record);
        const sealed = await encryptRecord(entry.record);
        prepared.push({ ...entry, sealed });
        recordMap.push({
          sourceId: entry.sourceId,
          sourceKey: entry.sourceKey,
          targetId: entry.targetId,
          moduleId: entry.moduleId,
          resolution: entry.resolution
        });
      }

      const baselineById = new Map(baselineSnapshot.sealedRecords.map(item => [item.id, item]));
      const baselineAssets = baselineSnapshot.sealedPrivateAssets || [];
      for (const sealed of baselineAssets) await decryptPrivateAsset(sealed);
      for (const entry of prepared) {
        if (entry.resolution !== "replace_existing") continue;
        const existing = baselineById.get(entry.targetId);
        if (!existing || existing.module !== entry.moduleId) {
          throw new Error("Replace Existing target is missing or belongs to another module: " + entry.targetId);
        }
        const oldPlain = await decryptRecord(existing);
        if (oldPlain.profileId !== entry.record.profileId ||
            oldPlain.createdAt !== entry.record.createdAt) {
          throw new Error("Replace Existing cannot change profile or creation identity: " + entry.targetId);
        }
      }

      for (const key of Object.keys(resolutionCounts)) {
        if (Number(batch.counts[key === "import" ? "import" : key === "replace_existing" ? "replaceExisting" : "importAsCopy"]) !== resolutionCounts[key]) {
          throw new Error("Migration batch resolution counts do not match its entries.");
        }
      }

      const ledger = {
        id: batch.migrationId,
        format: "UNIFIED-SEAFARER-MIGRATION-LEDGER",
        version: 1,
        source: batch.source,
        sourceDigest: batch.sourceDigest,
        committedAt: nowIso(),
        importedCount: prepared.filter(item => item.resolution === "import").length,
        replacedCount: prepared.filter(item => item.resolution === "replace_existing").length,
        copiedCount: prepared.filter(item => item.resolution === "import_as_copy").length,
        skippedCount: Number(batch.counts?.skipped || 0),
        retainedAuxiliaryAssetCount: preparedAssets.length,
        retainedAuxiliaryAssetIds: preparedAssets.map(asset => asset.id),
        recordMap
      };

      function sameEnvelopeSet(current, baseline) {
        const normalize = values => values
          .map(item => ({
            id: item.id,
            module: item.module,
            schemaVersion: item.schemaVersion,
            iv: item.iv,
            cipher: item.cipher,
            updatedAt: item.updatedAt
          }))
          .sort((a, b) => a.id.localeCompare(b.id));
        return JSON.stringify(normalize(current)) === JSON.stringify(normalize(baseline));
      }

      const db = await openDatabase();
      const tx = db.transaction(["meta", "sealedRecords", "privateAssets", "migrationLedger"], "readwrite");
      let abortReason = null;
      const done = new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(abortReason || tx.error || new Error("Migration transaction failed."));
        tx.onabort = () => reject(abortReason || tx.error || new Error("Migration transaction aborted."));
      });
      const abort = error => {
        abortReason = error instanceof Error ? error : new Error(String(error));
        try { tx.abort(); } catch { /* transaction may already have completed */ }
      };

      const metaStore = tx.objectStore("meta");
      const recordsStore = tx.objectStore("sealedRecords");
      const assetsStore = tx.objectStore("privateAssets");
      const ledgerStore = tx.objectStore("migrationLedger");
      const metaRequest = metaStore.get(META_KEY);
      const recordsRequest = recordsStore.getAll();
      const assetsRequest = assetsStore.getAll();
      const ledgerRequest = ledgerStore.get(batch.migrationId);
      let metaValue;
      let currentRecords;
      let currentAssets;
      let existingLedger;
      let readCount = 0;
      const onRead = () => {
        readCount += 1;
        if (readCount !== 4 || abortReason) return;
        try {
          if (existingLedger) {
            throw new Error("This migration ID has already been committed. No records were written.");
          }
          if (JSON.stringify(metaValue) !== JSON.stringify(baselineSnapshot.vaultMeta) ||
              !sameEnvelopeSet(currentRecords, baselineSnapshot.sealedRecords) ||
              !sameEnvelopeSet(currentAssets, baselineAssets)) {
            throw new Error("Unified Vault changed after the pre-migration backup. Create and verify a fresh backup and preview.");
          }
          const existingById = new Map(currentRecords.map(record => [record.id, record]));
          const existingAssetIds = new Set(currentAssets.map(asset => asset.id));
          for (const asset of preparedAssets) {
            if (existingAssetIds.has(asset.id)) {
              throw new Error("Legacy MST auxiliary retention target already exists: " + asset.id);
            }
          }
          for (const entry of prepared) {
            const existing = existingById.get(entry.targetId);
            if (entry.resolution === "replace_existing") {
              if (!existing || existing.module !== entry.moduleId) {
                throw new Error("Replace Existing target is missing or belongs to another module: " + entry.targetId);
              }

            } else if (existing) {
              throw new Error("Import target ID already exists: " + entry.targetId);
            }
          }
          for (const entry of prepared) {
            if (entry.resolution === "replace_existing") {
              recordsStore.put(entry.sealed);
            } else {
              recordsStore.add(entry.sealed);
            }
          }
          for (const asset of preparedAssets) assetsStore.add(asset);
          ledgerStore.add(ledger);
        } catch (error) {
          abort(error);
        }
      };
      metaRequest.onsuccess = () => { metaValue = metaRequest.result; onRead(); };
      recordsRequest.onsuccess = () => { currentRecords = recordsRequest.result; onRead(); };
      assetsRequest.onsuccess = () => { currentAssets = assetsRequest.result; onRead(); };
      ledgerRequest.onsuccess = () => { existingLedger = ledgerRequest.result; onRead(); };
      metaRequest.onerror = () => abort(metaRequest.error || new Error("Unable to validate Vault metadata before migration."));
      recordsRequest.onerror = () => abort(recordsRequest.error || new Error("Unable to validate existing records before migration."));
      assetsRequest.onerror = () => abort(assetsRequest.error || new Error("Unable to validate private Guidance assets before migration."));
      ledgerRequest.onerror = () => abort(ledgerRequest.error || new Error("Unable to inspect migration history."));

      await done;
      return Object.freeze({
        migrationId: ledger.id,
        source: ledger.source,
        importedCount: ledger.importedCount,
        replacedCount: ledger.replacedCount,
        copiedCount: ledger.copiedCount,
        skippedCount: ledger.skippedCount,
        recordCount: prepared.length,
        retainedAuxiliaryAssetCount: preparedAssets.length
      });
    },

    async putPrivateAsset({ id, module, payload, schemaVersion = 1 } = {}) {
      requireUnlocked();
      if (typeof id !== "string" || !id.trim() ||
          typeof module !== "string" || !module.trim() ||
          schemaVersion !== 1 || payload === undefined) {
        throw new TypeError("Private asset requires a stable ID, module, payload and schemaVersion 1.");
      }
      const sealed = await encryptPrivateAsset({ id, module, payload, schemaVersion });
      await writeValue("privateAssets", sealed, "put");
      return Object.freeze({
        id: sealed.id,
        module: sealed.module,
        schemaVersion: sealed.schemaVersion,
        updatedAt: sealed.updatedAt
      });
    },

    async getPrivateAsset(id) {
      requireUnlocked();
      if (typeof id !== "string" || !id.trim()) throw new TypeError("A private asset ID is required.");
      const sealed = await readValue("privateAssets", id);
      return sealed ? decryptPrivateAsset(sealed) : null;
    },

    async listPrivateAssetMetadata() {
      requireUnlocked();
      const assets = await readAll("privateAssets");
      return Object.freeze(assets.map(asset => Object.freeze({
        id: asset.id,
        module: asset.module,
        schemaVersion: asset.schemaVersion,
        updatedAt: asset.updatedAt
      })));
    },

    async listPrivateAssets() {
      requireUnlocked();
      const assets = await readAll("privateAssets");
      const decrypted = [];
      for (const asset of assets) decrypted.push(await decryptPrivateAsset(asset));
      return Object.freeze(decrypted);
    },

    async count() {
      const db = await openDatabase();
      const tx = db.transaction("sealedRecords", "readonly");
      const done = transactionResult(tx);
      const request = tx.objectStore("sealedRecords").count();
      const count = await requestResult(request);
      await done;
      return count;
    },

    async listMigrationLedger() {
      return readAll("migrationLedger");
    },

    async close() {
      dataKey = null;
      closed = true;
      if (database) database.close();
      database = null;
    }
  });
}
