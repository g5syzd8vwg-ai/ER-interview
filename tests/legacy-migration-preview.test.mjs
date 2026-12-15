import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createSeafarerModuleRegistry } from "../platform/create-seafarer-module-registry.mjs";
import {
  previewERMigration,
  previewMSTMigration
} from "../platform/legacy-migration-preview.mjs";
import { CE_PROFILES } from "../modules/ce/adapter.mjs";
import { EOW_PROFILES } from "../modules/eow/adapter.mjs";
import { OOW_PROFILES } from "../modules/oow/adapter.mjs";
import { MST_PROFILES } from "../modules/mst/adapter.mjs";

async function bank(name) {
  return JSON.parse(await readFile(new URL(`../data/${name}-question-bank.json`, import.meta.url), "utf8"));
}
const questionBanks = {
  CE: await bank("ce"),
  EOW: await bank("eow"),
  OOW: await bank("oow"),
  MST: await bank("mst")
};

function makeRegistry() {
  let id = 0;
  return createSeafarerModuleRegistry({
    questionBanks,
    random: () => 0,
    idFactory: () => `migration-synthetic-${++id}`
  });
}

async function makeLegacyCE(registry) {
  const record = await registry.get("CE").createDraft({
    profile: CE_PROFILES[0],
    purpose: "Initial",
    now: "2026-12-15T10:00:00.000Z"
  });
  record.purpose = "Chief Engineer — Initial Interview";
  delete record.archivedAt;
  return { id: `interview:${record.id}`, module: "CE", schemaVersion: 1, record };
}

async function makeLegacyEOW(registry) {
  const record = await registry.get("EOW").createDraft({
    profile: EOW_PROFILES[0],
    purpose: "Newcomer",
    now: "2026-12-15T10:05:00.000Z"
  });
  delete record.archivedAt;
  return { id: `interview:${record.id}`, module: "EOW", schemaVersion: 1, record };
}

async function makeLegacyMST(registry, purpose = "newcomer") {
  const record = await registry.get("MST").createDraft({
    profile: MST_PROFILES[0],
    purpose,
    initialData: { rank: purpose === "promotion" ? "Chief Officer" : "Master" },
    now: "2026-12-15T10:10:00.000Z"
  });
  delete record.module;
  delete record.profileId;
  delete record.formRevision;
  delete record.archivedAt;
  return record;
}

test("ER migration preview maps unlocked CE/EOW records without changing their source objects", async () => {
  const registry = makeRegistry();
  const ce = await makeLegacyCE(registry);
  const eow = await makeLegacyEOW(registry);
  const beforeCE = structuredClone(ce.record);
  const beforeEOW = structuredClone(eow.record);

  const preview = await previewERMigration({
    legacyObjects: [ce, eow],
    registry
  });

  assert.equal(preview.source, "ER");
  assert.equal(preview.readOnly, true);
  assert.equal(preview.sourceMutationPerformed, false);
  assert.equal(preview.targetWritePerformed, false);
  assert.equal(preview.sourceDeletionPerformed, false);
  assert.deepEqual(preview.counts, { total: 2, ready: 2, conflicts: 0, needsReview: 0 });
  assert.equal(preview.items[0].preparedRecord.module, "CE");
  assert.equal(preview.items[0].preparedRecord.purpose, "Newcomer");
  assert.equal(preview.items[0].preparedRecord.formRevision, "Rev.2 / Dec.2026");
  assert.equal(preview.items[1].preparedRecord.module, "EOW");
  assert.equal(preview.items[1].preparedRecord.interviewDetails.purpose, "Newcomer");
  assert.equal(preview.items[1].preparedRecord.formRevision, "Rev.2 / 12-2026");
  assert.deepEqual(ce.record, beforeCE);
  assert.deepEqual(eow.record, beforeEOW);
});

test("ER migration preview exposes ID collisions and does not choose a destructive resolution", async () => {
  const registry = makeRegistry();
  const ce = await makeLegacyCE(registry);
  const preview = await previewERMigration({
    legacyObjects: [ce],
    registry,
    targetRecords: [{ id: ce.record.id, module: "CE" }]
  });
  assert.equal(preview.counts.conflicts, 1);
  assert.equal(preview.items[0].status, "conflict");
  assert.deepEqual(preview.items[0].availableResolutions, [
    "replace_existing", "import_as_copy", "cancel"
  ]);
  assert.ok(preview.items[0].preparedRecord);
});

test("ER migration preview marks unknown source metadata and invalid source keys for review", async () => {
  const registry = makeRegistry();
  const ce = await makeLegacyCE(registry);
  const invalidModule = { ...ce, module: "MST" };
  const invalidSchema = { ...ce, schemaVersion: 2 };
  const metadataPreview = await previewERMigration({
    legacyObjects: [invalidModule],
    registry
  });
  assert.equal(metadataPreview.counts.needsReview, 1);
  assert.match(metadataPreview.items[0].reasons.join(" "), /matching CE or EOW/);
  await assert.rejects(
    () => previewERMigration({ legacyObjects: [invalidSchema], registry }),
    /schema version 1/
  );
});

test("MST migration preview preserves Bank and Settings as separate encrypted auxiliary payloads", async () => {
  const registry = makeRegistry();
  const record = await makeLegacyMST(registry);
  const legacyBank = {
    questions: [{ id: "custom.synthetic", text: "Synthetic bank content" }],
    archivedIds: ["10.77"],
    revisions: { "10.77": [{ revision: 1, text: "Synthetic revision" }] },
    guidance: { "10.77": { expectedAnswer: "Synthetic private guidance" } }
  };
  const settings = { workerUrl: "https://synthetic.invalid", signatureDataUrl: "data:image/png;base64,synthetic" };
  const snapshot = {
    schemaVersion: 1,
    bankRevision: "initial-source-partial",
    entries: {
      [`interview:${record.id}`]: record,
      bank: legacyBank,
      settings
    }
  };
  const original = structuredClone(snapshot);
  const preview = await previewMSTMigration({ snapshot, registry });

  assert.deepEqual(preview.counts, { total: 1, ready: 1, conflicts: 0, needsReview: 0 });
  assert.deepEqual([...preview.auxiliaryKeys].sort(), ["bank", "settings"]);
  assert.deepEqual(preview.auxiliary.bank, legacyBank);
  assert.deepEqual(preview.auxiliary.settings, settings);
  assert.equal(preview.items[0].preparedRecord.module, "MST");
  assert.equal(preview.items[0].preparedRecord.profileId, "MST_RANK_SELECTION");
  assert.equal(preview.items[0].preparedRecord.formRevision, "Rev.2 / 11-2026");
  assert.deepEqual(snapshot, original);
  assert.equal(preview.sourceDeletionPerformed, false);
  assert.equal(preview.targetWritePerformed, false);
});

test("MST migration preserves custom approved legacy question snapshots without activating them", async () => {
  const registry = makeRegistry();
  const record = await makeLegacyMST(registry);
  const legacyQuestion = {
    id: "1.99",
    section: 1,
    text: "Synthetic approved legacy custom question retained exactly.",
    revision: 2,
    approved: true,
    active: false
  };
  record.sections["1"] = {
    questionId: legacyQuestion.id,
    questionText: legacyQuestion.text,
    questionRevision: legacyQuestion.revision,
    comment: "Synthetic historical comment",
    grade: "Good"
  };
  const legacyBank = {
    questions: [legacyQuestion],
    archivedIds: [],
    revisions: {},
    reservedIds: { "1": ["1.99"] },
    activeOverrides: {},
    guidance: {}
  };
  const snapshot = {
    schemaVersion: 1,
    entries: {
      ["interview:" + record.id]: record,
      bank: legacyBank
    }
  };
  const preview = await previewMSTMigration({ snapshot, registry });
  assert.equal(preview.counts.ready, 1);
  const prepared = preview.items[0].preparedRecord;
  assert.deepEqual(prepared.legacyQuestionSnapshots["1"], {
    source: "legacy-bank",
    approved: true,
    id: "1.99",
    text: legacyQuestion.text,
    revision: 2
  });
  assert.equal(await registry.get("MST").validateRecord(prepared), true);
  const replacement = registry.get("MST").eligibleQuestions(1)[0];
  const updated = await registry.get("MST").replaceQuestion(prepared, 1, replacement.id);
  assert.equal(updated.legacyQuestionSnapshots, undefined);
  assert.equal(updated.sections["1"].questionId, replacement.id);
});

test("MST rank-purpose aliases are normalized only for approved pairs; unsupported legacy ranks require review", async () => {
  const registry = makeRegistry();
  const chiefOfficer = await makeLegacyMST(registry, "promotion");
  chiefOfficer.candidate.rank = "Chief officer";
  const chiefOfficerAlias = await makeLegacyMST(registry, "promotion");
  chiefOfficerAlias.candidate.rank = "promotion for Chief officer";
  const promotionToMaster = await makeLegacyMST(registry, "promotion");
  promotionToMaster.candidate.rank = "promotion to Master";
  const preview = await previewMSTMigration({
    snapshot: {
      schemaVersion: 1,
      entries: {
        ["interview:" + chiefOfficer.id]: chiefOfficer,
        ["interview:" + chiefOfficerAlias.id]: chiefOfficerAlias,
        ["interview:" + promotionToMaster.id]: promotionToMaster
      }
    },
    registry
  });
  assert.equal(preview.items[0].status, "ready");
  assert.equal(preview.items[0].preparedRecord.candidate.rank, "Chief Officer");
  assert.equal(preview.items[1].status, "ready");
  assert.equal(preview.items[1].preparedRecord.candidate.rank, "Chief Officer");
  assert.equal(preview.items[1].preparedRecord.legacySourceRank, "promotion for Chief officer");
  assert.equal(preview.items[2].status, "needs_review");
  assert.match(preview.items[2].reasons.join(" "), /rank\/purpose combination/);
});

test("MST migration preview preserves conflicts and flags invalid/incomplete old interviews without inventing defaults", async () => {
  const registry = makeRegistry();
  const valid = await makeLegacyMST(registry, "promotion");
  const blankPurpose = await makeLegacyMST(registry, "newcomer");
  blankPurpose.purpose = "";
  const snapshot = {
    schemaVersion: 1,
    entries: {
      [`interview:${valid.id}`]: valid,
      [`interview:${blankPurpose.id}`]: blankPurpose
    }
  };
  const preview = await previewMSTMigration({
    snapshot,
    registry,
    targetRecords: [{ id: valid.id }]
  });
  assert.equal(preview.counts.conflicts, 1);
  assert.equal(preview.counts.needsReview, 1);
  assert.equal(preview.items[0].status, "conflict");
  assert.deepEqual(preview.items[0].availableResolutions, [
    "replace_existing", "import_as_copy", "cancel"
  ]);
  assert.equal(preview.items[1].status, "needs_review");
  assert.equal(preview.items[1].preparedRecord, null);
  assert.match(preview.items[1].reasons.join(" "), /Newcomer or Promotion/);
});

test("MST migration preview rejects unsupported keys and mismatched interview record keys", async () => {
  const registry = makeRegistry();
  await assert.rejects(
    () => previewMSTMigration({
      snapshot: { schemaVersion: 1, entries: { unexpected: {} } },
      registry
    }),
    /unsupported top-level key/
  );
  await assert.rejects(
    () => previewMSTMigration({
      snapshot: { schemaVersion: 1, entries: { "interview:wrong": { id: "different" } } },
      registry
    }),
    /key\/ID mismatch/
  );
});
