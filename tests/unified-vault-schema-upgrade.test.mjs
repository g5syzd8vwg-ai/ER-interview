import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import "fake-indexeddb/auto";
import { createCEAdapter, CE_PROFILES } from "../modules/ce/adapter.mjs";
import { createModuleRegistry } from "../platform/module-registry.mjs";
import { createUnifiedVaultRepository } from "../platform/unified-vault.mjs";

if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });
globalThis.btoa ??= value => Buffer.from(value, "binary").toString("base64");
globalThis.atob ??= value => Buffer.from(value, "base64").toString("binary");

function b64(value) { return Buffer.from(value).toString("base64"); }
async function deleteDatabase(name) {
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Schema-upgrade test database deletion was blocked."));
  });
}
async function createV1VaultFixture(dbName, passphrase, record) {
  const encoder = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const masterRaw = crypto.getRandomValues(new Uint8Array(32));
  const material = await crypto.subtle.importKey(
    "raw", encoder.encode(passphrase.normalize("NFC")), "PBKDF2", false, ["deriveKey"]
  );
  const wrappingKey = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 650000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
  const wrapIv = crypto.getRandomValues(new Uint8Array(12));
  const wrappedKey = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: wrapIv, additionalData: encoder.encode("UNIFIED-SEAFARER-VAULT|1|DEK"), tagLength: 128 },
    wrappingKey,
    masterRaw
  );
  const dataKey = await crypto.subtle.importKey(
    "raw", masterRaw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]
  );
  const recordIv = crypto.getRandomValues(new Uint8Array(12));
  const recordAad = encoder.encode(
    `UNIFIED-SEAFARER-VAULT|1|RECORD|${record.id}|${record.module}|1`
  );
  const recordCipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: recordIv, additionalData: recordAad, tagLength: 128 },
    dataKey,
    encoder.encode(JSON.stringify(record))
  );
  masterRaw.fill(0);

  const meta = {
    key: "vault",
    format: "UNIFIED-SEAFARER-VAULT",
    version: 1,
    kdf: "PBKDF2-HMAC-SHA-256",
    iterations: 650000,
    cipher: "AES-256-GCM",
    salt: b64(salt),
    wrapIv: b64(wrapIv),
    wrappedKey: b64(new Uint8Array(wrappedKey)),
    createdAt: "2026-12-01T10:00:00.000Z"
  };
  const sealed = {
    id: record.id,
    module: record.module,
    schemaVersion: 1,
    iv: b64(recordIv),
    cipher: b64(new Uint8Array(recordCipher)),
    updatedAt: record.updatedAt
  };

  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("meta", { keyPath: "key" });
      request.result.createObjectStore("sealedRecords", { keyPath: "id" });
      request.result.createObjectStore("migrationLedger", { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const tx = db.transaction(["meta", "sealedRecords"], "readwrite");
  tx.objectStore("meta").add(meta);
  tx.objectStore("sealedRecords").add(sealed);
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  db.close();
}

test("Vault database v1 upgrades to v2 without changing metadata or encrypted interview records", async () => {
  const dbName = "unified-vault-v1-upgrade-test";
  const passphrase = "synthetic-old-vault-passphrase";
  await deleteDatabase(dbName);
  const ceBank = JSON.parse(await readFile(new URL("../data/ce-question-bank.json", import.meta.url), "utf8"));
  const adapter = createCEAdapter({
    questionBank: ceBank,
    random: () => 0.1,
    idFactory: () => "unused-synthetic-id"
  });
  const registry = createModuleRegistry().register(adapter);
  const record = await adapter.createDraft({
    profile: CE_PROFILES[0],
    purpose: "Newcomer",
    now: "2026-12-01T11:00:00.000Z"
  });
  record.id = "synthetic-v1-existing-record";
  await adapter.validateRecord(record);
  await createV1VaultFixture(dbName, passphrase, record);

  const repository = createUnifiedVaultRepository({
    registry,
    dbName,
    indexedDBProvider: indexedDB,
    cryptoProvider: crypto
  });
  try {
    await repository.unlockVault(passphrase);
    const recovered = await repository.get(record.id);
    assert.deepEqual(recovered, record);

    const status = await repository.getStatus();
    assert.equal(status.initialized, true);
    assert.equal(status.unlocked, true);
    assert.equal(status.recordCount, 1);
    assert.equal(status.privateAssetCount, 0);

    const stored = await repository.putPrivateAsset({
      id: "private-guidance:CE",
      module: "CE",
      payload: { synthetic: "private Guidance stored separately" }
    });
    assert.equal(stored.id, "private-guidance:CE");
    assert.deepEqual(
      (await repository.getPrivateAsset("private-guidance:CE")).payload,
      { synthetic: "private Guidance stored separately" }
    );

    const upgraded = await new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    assert.equal(upgraded.version, 2);
    assert.equal(upgraded.objectStoreNames.contains("meta"), true);
    assert.equal(upgraded.objectStoreNames.contains("sealedRecords"), true);
    assert.equal(upgraded.objectStoreNames.contains("migrationLedger"), true);
    assert.equal(upgraded.objectStoreNames.contains("privateAssets"), true);
    upgraded.close();

    const after = await repository.get(record.id);
    assert.deepEqual(after, record, "the old ciphertext remains decryptable after DB schema upgrade");
  } finally {
    await repository.close();
    await deleteDatabase(dbName);
  }
});
