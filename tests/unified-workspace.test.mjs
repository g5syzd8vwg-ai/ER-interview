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

const questionBanks = {
  CE: await bank("ce"),
  EOW: await bank("eow"),
  OOW: await bank("oow"),
  MST: await bank("mst")
};

test("unified workspace connects all four adapters to encrypted Vault, lifecycle and register", async () => {
  let id = 0;
  const workspace = createUnifiedInterviewWorkspace({
    questionBanks,
    dbName: "unified-workspace-integration-test",
    random: () => 0.1,
    idFactory: () => `workspace-synthetic-${++id}`,
    clock: () => new Date("2026-12-15T16:00:00.000Z"),
    reportRenderers: Object.fromEntries(["CE", "EOW", "OOW", "MST"].map(moduleId => [
      moduleId,
      async (record, options = {}) => ({
        renderedFor: record.module,
        recordId: record.id,
        signatureIncluded: record.module === "MST" && Boolean(options.signatureDataUrl)
      })
    ]))
  });

  let restoredWorkspace;
  try {
    await workspace.createVault("synthetic-unified-vault-passphrase");
    assert.equal(workspace.isUnlocked, true);
    await workspace.changeUnlockPin("synthetic-unified-vault-passphrase", "4826");
    const syntheticSignature = "data:image/png;base64,aGVsbG8=";
    await workspace.setMSTInterviewerSignature(syntheticSignature);
    assert.equal((await workspace.getMSTInterviewerSignature()).dataUrl, syntheticSignature);
    await assert.rejects(
      () => workspace.setMSTInterviewerSignature("data:image/jpeg;base64,aGVsbG8="),
      /PNG data URL/
    );
    assert.deepEqual(
      { initialized: (await workspace.getStatus()).initialized, unlocked: (await workspace.getStatus()).unlocked },
      { initialized: true, unlocked: true }
    );
    await assert.rejects(
      () => workspace.createVault("5931"),
      /already exists/
    );

    const selections = [
      { moduleId: "CE", profileId: "CE_INITIAL", purpose: "Initial" },
      { moduleId: "EOW", profileId: "2E_WATCH", purpose: "Newcomer" },
      { moduleId: "OOW", profileId: "OOW_SECOND_OFFICER", purpose: "Initial" },
      { moduleId: "MST", profileId: "MST_RANK_SELECTION", purpose: "Newcomer", initialData: { rank: "Master" } }
    ];
    const records = [];
    for (const selection of selections) {
      records.push(await workspace.createInterview(selection));
    }

    assert.deepEqual(records.map(record => record.module), ["CE", "EOW", "OOW", "MST"]);
    assert.equal((await workspace.register.snapshot()).indexedCount, 4);

    const ce = records[0];
    const ceReplacement = workspace.registry.get("CE").eligibleQuestions(1)
      .find(question => question.id !== ce.questions[0].question_id);
    await workspace.updateInterview(ce.id, {
      questions: ce.questions.map((question, index) => index === 0
        ? { ...question, comment: "Synthetic previous comment", evaluation: "Good", grade: "Good" }
        : question)
    });
    const replacedCE = await workspace.replaceQuestion(ce.id, 1, ceReplacement.id);
    assert.equal(replacedCE.questions[0].question_id, ceReplacement.id);
    assert.equal(replacedCE.questions[0].comment, "");
    assert.equal(replacedCE.questions[0].evaluation, "");
    assert.equal(replacedCE.questions[0].grade, "");

    const mstInactive = workspace.registry.get("MST").approvedQuestionsForForm(13)
      .find(question => question.id === "10.76");
    assert.ok(mstInactive, "approved inactive IMSBC question is available for manual selection");
    const replacedMST = await workspace.replaceQuestion(records[3].id, 13, mstInactive.id);
    assert.equal(replacedMST.sections["13"].questionId, "10.76");

    await workspace.archiveInterview(records[1].id);
    assert.equal(workspace.register.setQuery("", { archive: "Archived" }).total, 1);
    await workspace.unarchiveInterview(records[1].id);
    assert.equal(workspace.register.setQuery("", { archive: "Active" }).total, 4);

    await workspace.updateInterview(ce.id, {
      candidate: { ...ce.candidate, name: "Synthetic Candidate" }
    });
    const result = workspace.register.setQuery("synthetic candidate");
    assert.equal(result.total, 1);
    assert.equal(result.entries[0].moduleId, "CE");

    const report = await workspace.renderReport(records[3].id, {
      signatureDataUrl: (await workspace.getMSTInterviewerSignature()).dataUrl
    });
    assert.deepEqual(report, {
      renderedFor: "MST",
      recordId: records[3].id,
      signatureIncluded: true
    });

    await workspace.completeInterview(ce.id);
    assert.equal((await workspace.openInterview(ce.id)).record.status, "Completed");

    workspace.lock();
    assert.equal(workspace.isUnlocked, false);
    assert.throws(() => workspace.register.snapshot(), /Vault must be unlocked/);
    await assert.rejects(() => workspace.openInterview(ce.id), /Vault must be unlocked/);

    await workspace.unlockVault("4826");
    assert.equal((await workspace.register.snapshot()).indexedCount, 4);
    assert.equal((await workspace.getMSTInterviewerSignature()).dataUrl, syntheticSignature);
    assert.equal(workspace.register.setQuery("synthetic candidate").total, 1);

    const assetSnapshot = await workspace.repository.exportBackupSnapshot();
    assert.equal(assetSnapshot.sealedPrivateAssets.length, 1);
    assert.equal(JSON.stringify(assetSnapshot.sealedPrivateAssets).includes(syntheticSignature), false);
    assert.equal(JSON.stringify(assetSnapshot.sealedPrivateAssets).includes("aGVsbG8="), false);
    const archive = await workspace.createBackup("synthetic-backup-passphrase");
    assert.equal(archive.includes("Synthetic Candidate"), false);
    const verified = await inspectUnifiedVaultBackup(archive, "synthetic-backup-passphrase");
    assert.equal(verified.recordCount, 4);

    const freshEOW = await workspace.registry.get("EOW").createDraft({
      profile: workspace.registry.resolveProfile("EOW", "3E_WATCH"),
      purpose: "Newcomer",
      now: "2026-12-15T17:05:00.000Z"
    });
    const legacyCE = structuredClone(ce);
    const legacyEOWExisting = structuredClone(records[1]);
    const migrationPreview = await workspace.previewERMigration([
      { id: "interview:" + legacyEOWExisting.id, module: "EOW", schemaVersion: 1, record: legacyEOWExisting },
      { id: "interview:" + legacyCE.id, module: "CE", schemaVersion: 1, record: legacyCE },
      { id: "interview:" + freshEOW.id, module: "EOW", schemaVersion: 1, record: freshEOW }
    ]);
    assert.deepEqual(migrationPreview.counts, { total: 3, ready: 1, conflicts: 2, needsReview: 0 });
    const migrationBatch = await workspace.prepareLegacyMigration({
      preview: migrationPreview,
      resolutions: {
        [legacyEOWExisting.id]: "replace_existing",
        [legacyCE.id]: "import_as_copy",
        [freshEOW.id]: "import"
      },
      migrationId: "synthetic-er-migration-0001",
      sourceDigest: "sha256:synthetic-er-source-digest",
      idFactory: () => "copy-synthetic-ce"
    });
    const migrationResult = await workspace.applyLegacyMigrationBatch(
      migrationBatch,
      archive,
      "synthetic-backup-passphrase"
    );
    assert.deepEqual(
      {
        imported: migrationResult.importedCount,
        replaced: migrationResult.replacedCount,
        copied: migrationResult.copiedCount,
        skipped: migrationResult.skippedCount,
        total: migrationResult.recordCount
      },
      { imported: 1, replaced: 1, copied: 1, skipped: 0, total: 3 }
    );
    assert.equal((await workspace.repository.count()), 6);
    assert.ok(await workspace.repository.get("copy-synthetic-ce"));
    assert.ok(await workspace.repository.get(freshEOW.id));
    const migrationLedger = await workspace.repository.listMigrationLedger();
    assert.equal(migrationLedger.length, 1);
    assert.equal(JSON.stringify(migrationLedger).includes("Synthetic Candidate"), false);
    await assert.rejects(
      () => workspace.applyLegacyMigrationBatch(
        migrationBatch,
        archive,
        "synthetic-backup-passphrase"
      ),
      /already been committed/
    );

    const freshEOW2 = await workspace.registry.get("EOW").createDraft({
      profile: workspace.registry.resolveProfile("EOW", "4E_WATCH"),
      purpose: "Newcomer",
      now: "2026-12-15T17:10:00.000Z"
    });
    const stalePreview = await workspace.previewERMigration([
      { id: "interview:" + freshEOW2.id, module: "EOW", schemaVersion: 1, record: freshEOW2 }
    ]);
    const staleBatch = await workspace.prepareLegacyMigration({
      preview: stalePreview,
      resolutions: { [freshEOW2.id]: "import" },
      migrationId: "synthetic-er-migration-stale",
      sourceDigest: "sha256:synthetic-stale-source"
    });
    await assert.rejects(
      () => workspace.applyLegacyMigrationBatch(
        staleBatch,
        archive,
        "synthetic-backup-passphrase"
      ),
      /Vault changed after the pre-migration backup/
    );
    assert.equal(await workspace.repository.count(), 6);

    // Private Guidance assets are part of the backup baseline used by migration.
    await workspace.repository.putPrivateAsset({
      id: "private-guidance:CE",
      module: "CE",
      payload: { generation: "baseline-before-migration" }
    });
    const assetBaselineArchive = await workspace.createBackup("synthetic-backup-passphrase");
    const freshEOW3 = await workspace.registry.get("EOW").createDraft({
      profile: workspace.registry.resolveProfile("EOW", "2E_WATCH"),
      purpose: "Promotion",
      now: "2026-12-15T17:20:00.000Z"
    });
    const assetStalePreview = await workspace.previewERMigration([
      { id: "interview:" + freshEOW3.id, module: "EOW", schemaVersion: 1, record: freshEOW3 }
    ]);
    const assetStaleBatch = await workspace.prepareLegacyMigration({
      preview: assetStalePreview,
      resolutions: { [freshEOW3.id]: "import" },
      migrationId: "synthetic-er-migration-private-asset-stale",
      sourceDigest: "sha256:synthetic-private-asset-stale-source"
    });
    await workspace.repository.putPrivateAsset({
      id: "private-guidance:CE",
      module: "CE",
      payload: { generation: "changed-after-backup" }
    });
    await assert.rejects(
      () => workspace.applyLegacyMigrationBatch(
        assetStaleBatch,
        assetBaselineArchive,
        "synthetic-backup-passphrase"
      ),
      /Vault changed after the pre-migration backup/
    );
    assert.equal(await workspace.repository.count(), 6);

    // MST legacy auxiliary data must be retained atomically in encrypted
    // private assets, but must not silently replace the active public bank
    // or apply legacy user settings to the new workspace.
    const legacyMST = await workspace.registry.get("MST").createDraft({
      profile: workspace.registry.resolveProfile("MST", "MST_RANK_SELECTION"),
      purpose: "Newcomer",
      initialData: { rank: "Master" },
      now: "2026-12-15T17:30:00.000Z"
    });
    delete legacyMST.module;
    delete legacyMST.profileId;
    delete legacyMST.formRevision;
    delete legacyMST.archivedAt;
    const legacyBank = {
      revision: "synthetic-legacy-bank-r7",
      customQuestions: [{ id: "legacy-custom-1", text: "Synthetic retained question" }],
      archivedIds: ["10.76"],
      privateGuidance: { "10.1": { expectedAnswer: "Synthetic private text" } }
    };
    const legacySettings = {
      theme: "dark",
      randomSelection: false,
      interviewer: "Synthetic legacy interviewer"
    };
    const mstPreview = await workspace.previewMSTMigration({
      schemaVersion: 1,
      entries: {
        ["interview:" + legacyMST.id]: legacyMST,
        bank: legacyBank,
        settings: legacySettings
      }
    });
    assert.deepEqual([...mstPreview.auxiliaryKeys].sort(), ["bank", "settings"]);
    const mstBackup = await workspace.createBackup("synthetic-mst-backup-passphrase");
    const mstBatch = await workspace.prepareLegacyMigration({
      preview: mstPreview,
      resolutions: { [legacyMST.id]: "import" },
      migrationId: "synthetic-mst-migration-0001",
      sourceDigest: "sha256:synthetic-mst-source"
    });
    assert.equal(mstBatch.counts.retainedAuxiliaryAssetCount, 2);
    const mstResult = await workspace.applyLegacyMigrationBatch(
      mstBatch,
      mstBackup,
      "synthetic-mst-backup-passphrase"
    );
    assert.equal(mstResult.recordCount, 1);
    assert.equal(mstResult.retainedAuxiliaryAssetCount, 2);
    assert.ok(await workspace.repository.get(legacyMST.id));
    const retainedMetadata = await workspace.listRetainedMSTAuxiliary();
    assert.deepEqual(retainedMetadata.map(asset => asset.sourceKey).sort(), ["bank", "settings"]);
    assert.ok(retainedMetadata.every(asset => asset.encrypted && asset.activation === "retained_only_not_applied"));
    const retainedBank = await workspace.getRetainedMSTAuxiliary("bank");
    const retainedSettings = await workspace.getRetainedMSTAuxiliary("settings");
    assert.deepEqual(retainedBank.payload.retainedPayload, legacyBank);
    assert.deepEqual(retainedSettings.payload.retainedPayload, legacySettings);
    assert.equal(retainedBank.payload.activation, "retained_only_not_applied");
    const retainedSnapshot = await workspace.repository.exportBackupSnapshot();
    const retainedJson = JSON.stringify(retainedSnapshot.sealedPrivateAssets);
    assert.equal(retainedJson.includes("Synthetic retained question"), false);
    assert.equal(retainedJson.includes("Synthetic legacy interviewer"), false);
    assert.equal((await workspace.repository.listMigrationLedger()).length, 2);
    const postMigrationArchive = await workspace.createBackup("synthetic-post-migration-backup-passphrase");

    await assert.rejects(
      () => inspectUnifiedVaultBackup(archive, "wrong-synthetic-backup-passphrase"),
      /Backup verification failed/
    );

    restoredWorkspace = createUnifiedInterviewWorkspace({
      questionBanks,
      dbName: "unified-workspace-restore-test",
      random: () => 0.1,
      idFactory: () => `restored-synthetic-${id + 1}`,
      clock: () => new Date("2026-12-15T17:00:00.000Z"),
      reportRenderers: Object.fromEntries(["CE", "EOW", "OOW", "MST"].map(moduleId => [
        moduleId,
        async record => ({ renderedFor: record.module, recordId: record.id })
      ]))
    });
    await assert.rejects(
      () => restoredWorkspace.restoreBackup(archive, "synthetic-backup-passphrase", "wrong-vault-passphrase"),
      /Vault restore verification failed/
    );
    const restored = await restoredWorkspace.restoreBackup(
      postMigrationArchive,
      "synthetic-post-migration-backup-passphrase",
      "synthetic-unified-vault-passphrase"
    );
    assert.equal(restored.recordCount, 7);
    assert.equal((await restoredWorkspace.register.snapshot()).indexedCount, 7);
    assert.equal(restoredWorkspace.register.setQuery("synthetic candidate").total, 1);
    const restoredAuxiliary = await restoredWorkspace.listRetainedMSTAuxiliary();
    assert.deepEqual(restoredAuxiliary.map(asset => asset.sourceKey).sort(), ["bank", "settings"]);
    await restoredWorkspace.deleteInterview(legacyMST.id);
    assert.equal((await restoredWorkspace.register.snapshot()).indexedCount, 6);
    assert.equal(await restoredWorkspace.openInterview(legacyMST.id), null);
    assert.deepEqual(
      (await restoredWorkspace.getRetainedMSTAuxiliary("bank")).payload.retainedPayload,
      legacyBank
    );
    restoredWorkspace.lock();
    await assert.rejects(
      () => restoredWorkspace.getRetainedMSTAuxiliary("bank"),
      /Unlock the Unified Vault/
    );
    await assert.rejects(
      () => restoredWorkspace.restoreBackup(
        archive,
        "synthetic-backup-passphrase",
        "synthetic-unified-vault-passphrase"
      ),
      /target is not empty/
    );
  } finally {
    await workspace.close();
    if (restoredWorkspace) await restoredWorkspace.close();
    for (const name of ["unified-workspace-integration-test", "unified-workspace-restore-test"]) {
      await new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase(name);
        request.onsuccess = resolve;
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error("Test database deletion was blocked."));
      });
    }
  }
});
