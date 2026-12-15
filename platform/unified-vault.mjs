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
export const UNIFIED_VAULT_DB_VERSION = 1;
export const UNIFIED_VAULT_SCHEMA_VERSION = 1;
export const UNIFIED_VAULT_KDF_ITERATIONS = 650000;
export const UNIFIED_VAULT_STORES = Object.freeze([
  "meta",
  "sealedRecords",
  "migrationLedger"
]);

const META_KEY = "vault";
const VAULT_AAD = "UNIFIED-SEAFARER-VAULT|1|DEK";
const RECORD_AAD_PREFIX = "UNIFIED-SEAFARER-VAULT|1|RECORD|";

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

  async function writeValue(storeName, value, mode = "put") {
    const db = await openDatabase();
    const tx = db.transaction(storeName, "readwrite");
    const done = transactionResult(tx);
    const store = tx.objectStore(storeName);
    const request = mode === "add" ? store.add(value) : store.put(value);
    await Promise.all([requestResult(request), done]);
  }

  async function deriveWrappingKey(passphrase, salt) {
    validatePassphrase(passphrase);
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
      return Object.freeze({
        initialized: Boolean(meta),
        unlocked: dataKey !== null,
        recordCount,
        databaseName: dbName,
        version: UNIFIED_VAULT_DB_VERSION
      });
    },

    async createVault(passphrase) {
      validatePassphrase(passphrase);
      const existing = await readValue("meta", META_KEY);
      if (existing) throw new Error("Unified Vault already exists. Use unlockVault instead.");

      const salt = cryptoProvider.getRandomValues(new Uint8Array(16));
      const masterRaw = cryptoProvider.getRandomValues(new Uint8Array(32));
      const wrappingKey = await deriveWrappingKey(passphrase, salt);
      const wrapped = await encryptWithKey(wrappingKey, masterRaw, VAULT_AAD);
      const meta = {
        key: META_KEY,
        format: "UNIFIED-SEAFARER-VAULT",
        version: UNIFIED_VAULT_DB_VERSION,
        kdf: "PBKDF2-HMAC-SHA-256",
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
      validatePassphrase(passphrase);
      const meta = await readValue("meta", META_KEY);
      if (!meta || meta.format !== "UNIFIED-SEAFARER-VAULT" ||
          meta.version !== UNIFIED_VAULT_DB_VERSION ||
          meta.kdf !== "PBKDF2-HMAC-SHA-256" ||
          meta.iterations !== UNIFIED_VAULT_KDF_ITERATIONS ||
          meta.cipher !== "AES-256-GCM") {
        throw new Error("Unified Vault metadata is missing or unsupported.");
      }
      try {
        const wrappingKey = await deriveWrappingKey(passphrase, decodeBase64(meta.salt));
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
          meta.version !== UNIFIED_VAULT_DB_VERSION) {
        throw new Error("Unified Vault metadata is missing or unsupported.");
      }
      const sealedRecords = await readAll("sealedRecords");
      // Authenticate and validate every record before a backup can be exported.
      for (const sealed of sealedRecords) await decryptRecord(sealed);
      return {
        format: "UNIFIED-SEAFARER-VAULT-SNAPSHOT",
        version: 1,
        exportedAt: nowIso(),
        vaultMeta: structuredClone(meta),
        sealedRecords: structuredClone(sealedRecords)
      };
    },

    async restoreBackupSnapshot(snapshot, vaultPassphrase) {
      if (!isObject(snapshot) ||
          snapshot.format !== "UNIFIED-SEAFARER-VAULT-SNAPSHOT" ||
          snapshot.version !== 1 ||
          !isObject(snapshot.vaultMeta) ||
          !Array.isArray(snapshot.sealedRecords)) {
        throw new Error("Unsupported Unified Vault backup snapshot.");
      }
      const meta = snapshot.vaultMeta;
      if (meta.key !== META_KEY ||
          meta.format !== "UNIFIED-SEAFARER-VAULT" ||
          meta.version !== UNIFIED_VAULT_DB_VERSION ||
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
        const wrappingKey = await deriveWrappingKey(vaultPassphrase, salt);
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
      const existingLedger = await readAll("migrationLedger");
      if (existingMeta || existingRecords.length || existingLedger.length) {
        throw new Error("Unified Vault restore target is not empty. No data was overwritten.");
      }

      const tx = db.transaction(["meta", "sealedRecords"], "readwrite");
      const done = transactionResult(tx);
      const requests = [
        requestResult(tx.objectStore("meta").add(structuredClone(meta))),
        ...snapshot.sealedRecords.map(item =>
          requestResult(tx.objectStore("sealedRecords").add(structuredClone(item)))
        )
      ];
      await Promise.all([...requests, done]);
      dataKey = restoredDataKey;
      return Object.freeze({ recordCount: snapshot.sealedRecords.length, restored: true });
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
