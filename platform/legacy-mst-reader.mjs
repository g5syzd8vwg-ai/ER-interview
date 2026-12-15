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
function validateLegacyBank(bank) {
  if (!isObject(bank) || !Array.isArray(bank.questions) ||
      !Array.isArray(bank.archivedIds) || !isObject(bank.revisions) ||
      !isObject(bank.reservedIds) || bank.questions.length > 10000 ||
      bank.archivedIds.length > 10000) {
    throw new Error("Legacy MST Question Bank has an unsupported structure.");
  }
  const validId = id => typeof id === "string" &&
    /^(?:[1-9]|1[0-5])\\.\\d{2,}$/.test(id);
  const ids = new Set();
  for (const question of bank.questions) {
    if (!isObject(question) || !validId(question.id) ||
        Number(question.section) !== Number(question.id.split(".")[0]) ||
        typeof question.text !== "string" || question.text.trim().length < 10 ||
        question.text.length > 10000 || question.approved !== true ||
        ids.has(question.id)) {
      throw new Error("Legacy MST Question Bank contains an invalid or duplicate approved question.");
    }
    ids.add(question.id);
  }
  if (!bank.archivedIds.every(validId)) throw new Error("Legacy MST archived Question IDs are invalid.");
  if (bank.activeOverrides !== undefined &&
      (!isObject(bank.activeOverrides) ||
       !Object.entries(bank.activeOverrides).every(([id, active]) => validId(id) && typeof active === "boolean"))) {
    throw new Error("Legacy MST active overrides are invalid.");
  }
  for (const [section, idsForSection] of Object.entries(bank.reservedIds)) {
    if (!/^(?:[1-9]|1[0-5])$/.test(section) || !Array.isArray(idsForSection) ||
        !idsForSection.every(id => validId(id) && id.startsWith(section + "."))) {
      throw new Error("Legacy MST reserved Question IDs are invalid.");
    }
  }
  for (const [id, history] of Object.entries(bank.revisions)) {
    if (!validId(id) || !Array.isArray(history) ||
        !history.every(item => isObject(item) && item.id === id && typeof item.text === "string")) {
      throw new Error("Legacy MST question revision history is invalid.");
    }
  }
  if (bank.guidance !== undefined) {
    if (!isObject(bank.guidance) || Object.keys(bank.guidance).length > 10000) {
      throw new Error("Legacy MST private Guidance library is invalid.");
    }
    for (const [id, guidance] of Object.entries(bank.guidance)) {
      if (!validId(id) || !isObject(guidance) || guidance.id !== id ||
          typeof guidance.questionText !== "string" || guidance.questionText.length > 10000 ||
          !Number.isInteger(guidance.questionRevision) || guidance.questionRevision < 1 ||
          !["expectedAnswer", "acceptableAlternatives", "suggestedFollowUp", "criticalRedFlags"]
            .every(field => typeof guidance[field] === "string" && guidance[field].length <= 12000)) {
        throw new Error("Legacy MST private Guidance entry is invalid: " + id);
      }
    }
  }
}
function validateLegacySettings(settings) {
  if (!isObject(settings) || typeof settings.workerUrl !== "string" ||
      typeof settings.signatureDataUrl !== "string" || settings.signatureDataUrl.length > 6000000) {
    throw new Error("Legacy MST settings have an unsupported structure.");
  }
}
async function openExistingDatabase(indexedDBProvider, dbName) {
  if (typeof indexedDBProvider.databases !== "function") return { supported: false, database: null };
  const databases = await indexedDBProvider.databases();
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
  if (typeof pin !== "string" || !/^\\d{4}$/.test(pin)) {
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
      } else if (id === "bank") {
        validateLegacyBank(value);
      } else {
        validateLegacySettings(value);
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
