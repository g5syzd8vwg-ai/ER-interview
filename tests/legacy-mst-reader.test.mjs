import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import "fake-indexeddb/auto";
import { readLegacyMSTSnapshot, LEGACY_MST_DB_NAME } from "../platform/legacy-mst-reader.mjs";

if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });
globalThis.btoa ??= value => Buffer.from(value, "binary").toString("base64");
globalThis.atob ??= value => Buffer.from(value, "base64").toString("binary");

async function reset() {
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(LEGACY_MST_DB_NAME);
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Synthetic legacy MST database deletion was blocked."));
  });
}
async function derive(pin, salt, iterations) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}
async function seal(key, value, id) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode("MST1:" + id) },
    key,
    new TextEncoder().encode(JSON.stringify(value))
  );
  return {
    iv: Buffer.from(iv).toString("base64"),
    ct: Buffer.from(encrypted).toString("base64")
  };
}
async function createLegacyVault(entries, pin = "2468") {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iterations = 650000;
  const key = await derive(pin, salt, iterations);
  const verifier = await seal(key, { check: "MST_UNLOCK_V1" }, "verifier");
  const encrypted = [];
  for (const [id, value] of Object.entries(entries)) encrypted.push([id, await seal(key, value, id)]);
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(LEGACY_MST_DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("meta");
      request.result.createObjectStore("sealed");
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const tx = db.transaction(["meta", "sealed"], "readwrite");
  tx.objectStore("meta").put({
    salt: Buffer.from(salt).toString("base64"),
    iterations,
    verifier,
    created: "2026-12-15T10:00:00.000Z"
  }, "vault");
  for (const [id, value] of encrypted) tx.objectStore("sealed").put(value, id);
  await new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  db.close();
}

const interview = {
  id: "legacy-mst-1",
  createdAt: "2026-12-10T10:00:00.000Z",
  updatedAt: "2026-12-11T10:00:00.000Z",
  status: "Draft",
  schemaVersion: 1,
  candidate: { date: "2026-12-10", rank: "Master", name: "Synthetic Candidate", idNumber: "", vessel: "" },
  contracts: Array.from({ length: 3 }, () => ({ company: "", vessel: "", rankPeriod: "" })),
  initial: { shipType: "", tradingArea: "", cargo: "", mixedCrew: "", english: "" },
  inspections: Array.from({ length: 13 }, () => ({ choice: "", comments: "" })),
  sections: Object.fromEntries(Array.from({ length: 15 }, (_, index) => [String(index + 1), {
    questionId: `${index + 1}.01`, questionText: `Synthetic approved question ${index + 1}`,
    questionRevision: 1, comment: "", grade: ""
  }])),
  acceptable: "",
  remarks: "",
  purpose: "newcomer",
  method: "office",
  interviewer: { name: "Synthetic Interviewer", position: "HSEQ", date: "2026-12-10" }
};

test("read-only MST adapter does not create a database when no legacy source exists", async () => {
  await reset();
  const snapshot = await readLegacyMSTSnapshot("2468");
  assert.equal(snapshot, null);
  assert.equal((await indexedDB.databases()).some(item => item.name === LEGACY_MST_DB_NAME), false);
});

test("fails closed when safe IndexedDB database discovery is unavailable", async () => {
  let opened = false;
  const provider = {
    async databases() { throw new Error("Synthetic enumeration failure"); },
    open() { opened = true; throw new Error("open must not be called"); }
  };
  await assert.rejects(
    () => readLegacyMSTSnapshot("2468", { indexedDBProvider: provider }),
    /cannot safely discover existing IndexedDB databases/
  );
  assert.equal(opened, false);
});

test("reads and decrypts only known RC20 keys without changing the legacy database", async () => {
  await reset();
  const entries = {
    "interview:legacy-mst-1": interview,
    bank: { questions: [], archivedIds: [], revisions: {}, reservedIds: {}, activeOverrides: {}, guidance: {} },
    settings: { workerUrl: "", signatureDataUrl: "" }
  };
  await createLegacyVault(entries);
  const before = await indexedDB.databases();
  const snapshot = await readLegacyMSTSnapshot("2468");
  const after = await indexedDB.databases();
  assert.deepEqual(snapshot.entries["interview:legacy-mst-1"], interview);
  assert.deepEqual(snapshot.entries.bank, entries.bank);
  assert.deepEqual(snapshot.entries.settings, entries.settings);
  assert.deepEqual(snapshot.sourceMetadata, {
    databaseName: LEGACY_MST_DB_NAME,
    databaseVersion: 1,
    entryCount: 3,
    interviewCount: 1,
    hasBank: true,
    hasSettings: true
  });
  assert.deepEqual(after, before);
  const db = await new Promise((resolve, reject) => {
    const request = indexedDB.open(LEGACY_MST_DB_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  assert.equal(db.version, 1);
  assert.deepEqual([...db.objectStoreNames].sort(), ["meta", "sealed"]);
  db.close();
  await reset();
});

test("retains unknown legacy bank and settings schemas as opaque JSON without applying defaults", async () => {
  await reset();
  const bank = { legacyFormat: "pre-RC20", customPayload: [{ id: "opaque-1", privateText: "Synthetic only" }] };
  const settings = { theme: "legacy-dark", customPreference: { key: "synthetic", enabled: true } };
  await createLegacyVault({ bank, settings });
  const snapshot = await readLegacyMSTSnapshot("2468");
  assert.deepEqual(snapshot.entries.bank, bank);
  assert.deepEqual(snapshot.entries.settings, settings);
  await reset();
});

test("rejects an incorrect original MST PIN without writing to the source", async () => {
  await reset();
  await createLegacyVault({ "interview:legacy-mst-1": interview });
  await assert.rejects(() => readLegacyMSTSnapshot("0000"), /Incorrect legacy MST PIN/);
  assert.equal((await indexedDB.databases()).some(item => item.name === LEGACY_MST_DB_NAME), true);
  await reset();
});

test("rejects unsupported source keys instead of silently dropping them", async () => {
  await reset();
  await createLegacyVault({ "interview:legacy-mst-1": interview, "private-guidance": { secret: "synthetic" } });
  await assert.rejects(() => readLegacyMSTSnapshot("2468"), /unsupported top-level key/);
  await reset();
});
