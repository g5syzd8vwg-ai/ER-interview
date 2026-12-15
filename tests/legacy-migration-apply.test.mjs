import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createSeafarerModuleRegistry } from "../platform/create-seafarer-module-registry.mjs";
import { prepareLegacyMigrationBatch } from "../platform/legacy-migration-apply.mjs";

async function bank(name) {
  return JSON.parse(await readFile(new URL(`../data/${name}-question-bank.json`, import.meta.url), "utf8"));
}
const banks = {
  CE: await bank("ce"),
  EOW: await bank("eow"),
  OOW: await bank("oow"),
  MST: await bank("mst")
};
function makeRegistry() {
  let id = 0;
  return createSeafarerModuleRegistry({
    questionBanks: banks,
    random: () => 0.1,
    idFactory: () => `migration-apply-${++id}`
  });
}
async function ceRecord(registry) {
  return registry.get("CE").createDraft({
    profile: registry.resolveProfile("CE", "CE_INITIAL"),
    purpose: "Newcomer",
    now: "2026-12-15T10:00:00.000Z"
  });
}
function item(record, status = "ready") {
  return {
    source: "ER",
    sourceKey: "interview:" + record.id,
    sourceId: record.id,
    moduleId: record.module,
    candidateDisplayName: "Synthetic Candidate",
    interviewDate: record.candidate.date,
    legacyStatus: record.status,
    questionCount: Array.isArray(record.questions) ? record.questions.length : Object.keys(record.sections || {}).length,
    status,
    reasons: [],
    availableResolutions: status === "conflict"
      ? ["replace_existing", "import_as_copy", "cancel"]
      : ["import", "cancel"],
    preparedRecord: record
  };
}

test("migration preparation requires explicit per-record resolution and preserves import identity", async () => {
  const registry = makeRegistry();
  const record = await ceRecord(registry);
  const preview = { source: "ER", readOnly: true, items: [item(record)] };
  await assert.rejects(() => prepareLegacyMigrationBatch({
    preview,
    resolutions: {},
    registry,
    migrationId: "migration-test",
    sourceDigest: "sha256:test",
    idFactory: () => "copy-test"
  }), /explicit supported resolution/);

  const batch = await prepareLegacyMigrationBatch({
    preview,
    resolutions: { [record.id]: "import" },
    registry,
    migrationId: "migration-test",
    sourceDigest: "sha256:test",
    idFactory: () => "copy-test"
  });
  assert.equal(batch.counts.import, 1);
  assert.equal(batch.entries[0].targetId, record.id);
  assert.equal(batch.entries[0].record.id, record.id);
  assert.equal(batch.entries[0].sourceKey, "interview:" + record.id);
});

test("Import as Copy assigns a new ID without mutating the preview source record", async () => {
  const registry = makeRegistry();
  const record = await ceRecord(registry);
  const before = structuredClone(record);
  const preview = { source: "ER", readOnly: true, items: [item(record, "conflict")] };
  const batch = await prepareLegacyMigrationBatch({
    preview,
    resolutions: { [record.id]: "import_as_copy" },
    registry,
    migrationId: "migration-copy-test",
    sourceDigest: "sha256:copy-test",
    idFactory: () => "copy-test-new-id"
  });
  assert.equal(batch.entries[0].resolution, "import_as_copy");
  assert.equal(batch.entries[0].record.id, "copy-test-new-id");
  assert.equal(batch.entries[0].sourceId, record.id);
  assert.deepEqual(record, before);
});

test("MST migration is blocked while legacy auxiliary assets lack a retention path", async () => {
  const registry = makeRegistry();
  const profile = registry.resolveProfile("MST", "MST_RANK_SELECTION");
  const record = await registry.get("MST").createDraft({
    profile,
    purpose: "Newcomer",
    initialData: { rank: "Master" },
    now: "2026-12-15T10:00:00.000Z"
  });
  const preview = {
    source: "MST",
    readOnly: true,
    auxiliaryKeys: ["bank", "settings"],
    items: [{
      ...item(record),
      source: "MST",
      sourceKey: "interview:" + record.id,
      moduleId: "MST"
    }]
  };
  await assert.rejects(() => prepareLegacyMigrationBatch({
    preview,
    resolutions: { [record.id]: "import" },
    registry,
    migrationId: "mst-migration-test",
    sourceDigest: "sha256:mst-test",
    idFactory: () => "copy-mst"
  }), /Bank, revisions, private Guidance and settings/);
});
