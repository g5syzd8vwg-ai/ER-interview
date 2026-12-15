import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import "fake-indexeddb/auto";
import { createUnifiedInterviewWorkspace } from "../platform/create-unified-interview-workspace.mjs";
import { inspectUnifiedVaultBackup } from "../platform/unified-vault-backup.mjs";

if (!globalThis.crypto) Object.defineProperty(globalThis, "crypto", { value: webcrypto });
globalThis.btoa ??= value => Buffer.from(value, "binary").toString("base64");
globalThis.atob ??= value => Buffer.from(value, "base64").toString("binary");

async function bank(name) {
  return JSON.parse(await readFile(new URL(`../data/${name}-question-bank.json`, import.meta.url), "utf8"));
}
const banks = {
  CE: await bank("ce"),
  EOW: await bank("eow"),
  OOW: await bank("oow"),
  MST: await bank("mst")
};

function makeCEGuidance() {
  const records = banks.CE.sections.flatMap(section => section.questions.map(question => ({
    question_id: question.id,
    question_text: question.question,
    expected_answer: "Synthetic confidential CE answer — must remain encrypted.",
    acceptable_alternatives: "Synthetic acceptable alternatives.",
    suggested_follow_up: "Synthetic follow-up?",
    critical_red_flags: "Synthetic red flags.",
    key_technical_points: "Synthetic technical points.",
    evaluation_guidance: "Synthetic evaluation notes."
  })));
  return { format: "CE-PRIVATE-AUDITOR-GUIDANCE", records };
}
async function deleteDatabase(name) {
  await new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = resolve;
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Test database deletion was blocked."));
  });
}
function makeWorkspace(dbName) {
  return createUnifiedInterviewWorkspace({
    questionBanks: banks,
    dbName,
    random: () => 0.1,
    idFactory: () => "synthetic-private-guidance-record",
    clock: () => new Date("2026-12-15T17:00:00.000Z")
  });
}

test("private Guidance is encrypted in a separate Vault asset store and included in backup/restore", async () => {
  const source = makeWorkspace("unified-private-guidance-source");
  const target = makeWorkspace("unified-private-guidance-target");
  try {
    await source.createVault("synthetic-vault-passphrase");
    const imported = await source.importPrivateGuidance("CE", makeCEGuidance());
    assert.equal(imported.count, 700);
    assert.equal(imported.moduleId, "CE");

    const lookup = await source.getPrivateGuidance("CE");
    assert.equal(lookup.count, 700);
    assert.equal(
      lookup.get("CE-01.01").expected_answer,
      "Synthetic confidential CE answer — must remain encrypted."
    );

    assert.equal(await source.repository.count(), 0, "private Guidance must not become an interview record");
    const status = await source.repository.getStatus();
    assert.equal(status.privateAssetCount, 1);
    const metadata = await source.repository.listPrivateAssetMetadata();
    assert.equal(metadata.length, 1);
    assert.deepEqual(Object.keys(metadata[0]).sort(), ["id", "module", "schemaVersion", "updatedAt"]);
    assert.equal(metadata[0].id, "private-guidance:CE");

    await assert.rejects(
      () => source.importPrivateGuidance("MST", makeCEGuidance()),
      /Unsupported MST private Auditor Guidance format/
    );
    await assert.rejects(() => source.getPrivateGuidance("EOW"), /missing/);

    const archive = await source.createBackup("synthetic-backup-passphrase");
    assert.equal(archive.includes("Synthetic confidential CE answer"), false);
    const verified = await inspectUnifiedVaultBackup(archive, "synthetic-backup-passphrase");
    assert.equal(verified.recordCount, 0);
    assert.equal(verified.privateAssetCount, 1);
    assert.equal(verified.snapshot.sealedPrivateAssets.length, 1);

    const restored = await target.restoreBackup(
      archive,
      "synthetic-backup-passphrase",
      "synthetic-vault-passphrase"
    );
    assert.equal(restored.recordCount, 0);
    assert.equal(restored.privateAssetCount, 1);
    const restoredGuidance = await target.getPrivateGuidance("CE");
    assert.equal(restoredGuidance.count, 700);
    assert.equal(
      restoredGuidance.get("CE-01.01").expected_answer,
      "Synthetic confidential CE answer — must remain encrypted."
    );
    assert.equal((await target.repository.getStatus()).privateAssetCount, 1);

    target.lock();
    await assert.rejects(() => target.getPrivateGuidance("CE"), /Vault must be unlocked/);
  } finally {
    await source.close();
    await target.close();
    await deleteDatabase("unified-private-guidance-source");
    await deleteDatabase("unified-private-guidance-target");
  }
});
