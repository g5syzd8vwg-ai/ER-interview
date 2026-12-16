import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import "fake-indexeddb/auto";

if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });
globalThis.btoa ??= value => Buffer.from(value, "binary").toString("base64");
globalThis.atob ??= value => Buffer.from(value, "base64").toString("binary");

const DB = "engine-dept-interview-phase1";
async function resetDb() {
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DB);
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Legacy test database deletion was blocked."));
  });
}
async function loadStorage() {
  const source = await readFile(new URL("../storage.js", import.meta.url), "utf8");
  return import("data:text/javascript;base64," + Buffer.from(source).toString("base64"));
}

test("legacy ER discovery is non-creating and record metadata listing is read-only", async () => {
  await resetDb();
  const storage = await loadStorage();
  if (typeof indexedDB.databases === "function") {
    assert.equal(await storage.legacyVaultDatabaseExists(), false);
  }

  const key = await storage.unlockDevelopmentVault();
  await storage.sealObject(key, "interview:synthetic-er-1", "CE", {
    id: "synthetic-er-1",
    candidate: { name: "Synthetic Legacy Candidate" }
  });
  await storage.sealObject(key, "private-guidance-CE", "CE", {
    guidance: "Synthetic private Guidance"
  });

  assert.equal(await storage.legacyVaultDatabaseExists(), true);
  const before = await storage.countRecords();
  const metadata = await storage.listSealedRecordMetadata();
  assert.equal(metadata.length, 2);
  assert.deepEqual(metadata.map(item => item.id).sort(), [
    "interview:synthetic-er-1",
    "private-guidance-CE"
  ]);
  assert.equal(metadata.every(item => Object.keys(item).sort().join(",") ===
    ["id", "module", "schemaVersion", "updatedAt"].sort().join(",")), true);
  assert.equal("cipher" in metadata[0], false);
  assert.equal("candidate" in metadata[0], false);
  assert.equal(await storage.countRecords(), before);

  await resetDb();
});
