/**
 * Read-only adapter for the original Master Interview PWA RC20 Vault.
 *
 * This module never creates, upgrades, writes, clears or deletes the legacy
 * database. It reads only after safe database discovery and a successful
 * original four-digit PIN verification.
 */
export const LEGACY_MST_DB_NAME = "master-interview-v1";
export const LEGACY_MST_DB_VERSION = 1;
const ITERATIONS_MIN = 100000;
const ITERATIONS_MAX = 3000000;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Legacy MST read request failed."));
  });
}
function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error("Legacy MST read transaction failed."));
    transaction.onabort = () => reject(transaction.error || new Error("Legacy MST read transaction aborted."));
  });
}
function fromBase64(value) {
  if (typeof value !== "string" || !value) throw new Error("Legacy MST Vault contains invalid encrypted data.");
  return Uint8Array.from(atob(value), character => character.charCodeAt(0));
}
async function decrypt(key, sealed, aad, cryptoProvider) {
  if (!isObject(sealed) || typeof sealed.iv !== "string" || typeof sealed.ct !== "string") {
    throw new Error("Legacy MST Vault contains a malformed encrypted entry.");
  }
  const plain = await cryptoProvider.subtle.decrypt({
    name: "AES-GCM",
    iv: fromBase64(sealed.iv),
    additionalData: encoder.encode(aad),
    tagLength: 128
  }, key, fromBase64(sealed.ct));
  return JSON.parse(decoder.decode(plain));
}
async function deriveKey(pin, salt, iterations, cryptoProvider) {
  const material = await cryptoProvider.subtle.importKey(
    "raw", encoder.encode(pin), "PBKDF2", false, ["deriveKey"]
  );
  return cryptoProvider.subtle.deriveKey({
    name: "PBKDF2",
    salt,
    iterations,
    hash: "SHA-256"
  }, material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
}
function validateAuxiliaryPayload(value, label) {
  const serialized = JSON.stringify(value);
  if (serialized === undefined) throw new Error("Legacy MST " + label + " payload is not valid JSON.");
  const size = encoder.encode(serialized).length;
  if (size > 16 * 1024 * 1024) {
    throw new Error("Legacy MST " + label + " payload exceeds the 16 MB per-asset retention limit.");
  }
  return size;
}
async function openExistingDatabase(indexedDBProvider, dbName) {
  if (typeof indexedDBProvider.databases !== "function") return { supported: false, database: null };
  let databases;
  try {
    databases = await indexedDBProvider.databases();
  } catch {
    throw new Error("This browser cannot safely discover existing IndexedDB databases. Legacy MST source was not opened.");
  }
  if (!Array.isArray(databases)) {
    throw new Error("This browser cannot safely discover existing IndexedDB databases. Legacy MST source was not opened.");
  }
  const info = databases.find(item => item.name === dbName);
  if (!info) return { supported: true, database: null };
  if (info.version !== LEGACY_MST_DB_VERSION) {
    throw new Error("Legacy MST Vault database version is unsupported; the source was not opened.");
  }
  const database = await new Promise((resolve, reject) => {
    const request = indexedDBProvider.open(dbName);
    let settled = false;
    request.onupgradeneeded = () => {
      try { request.transaction.abort(); } catch {}
      if (!settled) {
        settled = true;
        reject(new Error("Legacy MST Vault disappeared during read-only open; no source database was created."));
      }
    };
    request.onsuccess = () => {
      if (settled) {
        request.result.close();
        return;
      }
      settled = true;
      resolve(request.result);
    };
    request.onerror = () => {
      if (!settled) {
        settled = true;
        reject(request.error || new Error("Unable to open the existing Legacy MST Vault."));
      }
    };
  });
  if (database.version !== LEGACY_MST_DB_VERSION ||
      !database.objectStoreNames.contains("meta") ||
      !database.objectStoreNames.contains("sealed")) {
    database.close();
    throw new Error("Legacy MST Vault schema does not match RC20; source was not modified.");
  }
  return { supported: true, database };
}

/**
 * Returns null if no existing RC20 database is present. If safe database
 * discovery is unavailable, refuses to open anything rather than risk creating
 * a new database under the legacy name.
 */
export async function readLegacyMSTSnapshot(pin, {
  indexedDBProvider = globalThis.indexedDB,
  cryptoProvider = globalThis.crypto,
  dbName = LEGACY_MST_DB_NAME
} = {}) {
  if (!indexedDBProvider || typeof indexedDBProvider.open !== "function") {
    throw new Error("IndexedDB is unavailable; legacy MST source was not opened.");
  }
  if (!cryptoProvider?.subtle) throw new Error("Web Crypto is unavailable; legacy MST source was not opened.");
  if (typeof pin !== "string" || !/^\d{4}$/.test(pin)) {
    throw new Error("Enter the original four-digit MST Vault PIN.");
  }
  const opened = await openExistingDatabase(indexedDBProvider, dbName);
  if (!opened.supported) {
    throw new Error("This browser cannot safely discover existing IndexedDB databases. Legacy MST source was not opened.");
  }
  if (!opened.database) return null;
  const database = opened.database;
  try {
    const transaction = database.transaction(["meta", "sealed"], "readonly");
    const done = transactionDone(transaction);
    const metaRequest = transaction.objectStore("meta").get("vault");
    const keysRequest = transaction.objectStore("sealed").getAllKeys();
    const valuesRequest = transaction.objectStore("sealed").getAll();
    const [meta, keys, values] = await Promise.all([
      requestResult(metaRequest),
      requestResult(keysRequest),
      requestResult(valuesRequest),
      done
    ]).then(results => results.slice(0, 3));
    if (!isObject(meta) || typeof meta.salt !== "string" ||
        !Number.isInteger(meta.iterations) ||
        meta.iterations < ITERATIONS_MIN || meta.iterations > ITERATIONS_MAX ||
        !isObject(meta.verifier)) {
      throw new Error("Existing MST database has no recognized RC20 Vault metadata.");
    }
    if (keys.length !== values.length || keys.length > 10000) {
      throw new Error("Legacy MST Vault entry count or key/value map is invalid.");
    }
    const key = await deriveKey(pin, fromBase64(meta.salt), meta.iterations, cryptoProvider);
    let verifier;
    try {
      verifier = await decrypt(key, meta.verifier, "MST1:verifier", cryptoProvider);
    } catch {
      throw new Error("Incorrect legacy MST PIN or damaged Vault.");
    }
    if (verifier?.check !== "MST_UNLOCK_V1") {
      throw new Error("Incorrect legacy MST PIN or damaged Vault.");
    }

    const entries = {};
    let auxiliaryBytes = 0;
    for (let index = 0; index < keys.length; index += 1) {
      const id = keys[index];
      if (typeof id !== "string" || id.length >= 200 ||
          ["__proto__", "constructor", "prototype"].includes(id) ||
          !(id.startsWith("interview:") || id === "bank" || id === "settings")) {
        throw new Error("Legacy MST Vault contains an unsupported top-level key.");
      }
      const value = await decrypt(key, values[index], "MST1:" + id, cryptoProvider);
      if (id.startsWith("interview:")) {
        if (!isObject(value) || typeof value.id !== "string" || value.id !== id.slice(10)) {
          throw new Error("Legacy MST interview key/ID mismatch: " + id);
        }
      } else {
        auxiliaryBytes += validateAuxiliaryPayload(value, id);
        if (auxiliaryBytes > 24 * 1024 * 1024) {
          throw new Error("Combined legacy MST auxiliary payloads exceed the 24 MB retention limit.");
        }
      }
      Object.defineProperty(entries, id, {
        value,
        enumerable: true,
        configurable: false,
        writable: false
      });
    }
    return Object.freeze({
      schemaVersion: 1,
      bankRevision: "legacy-rc20",
      entries: Object.freeze(entries),
      sourceMetadata: Object.freeze({
        databaseName: dbName,
        databaseVersion: database.version,
        entryCount: keys.length,
        interviewCount: keys.filter(id => typeof id === "string" && id.startsWith("interview:")).length,
        hasBank: keys.includes("bank"),
        hasSettings: keys.includes("settings")
      })
    });
  } finally {
    database.close();
  }
}
