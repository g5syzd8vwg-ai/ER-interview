import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createInterviewLifecycle } from "../platform/interview-lifecycle.mjs";
import {
  createSeafarerModuleRegistry,
  SEAFARER_MODULE_IDS
} from "../platform/create-seafarer-module-registry.mjs";

async function loadBank(name) {
  return JSON.parse(await readFile(new URL(`../data/${name}-question-bank.json`, import.meta.url), "utf8"));
}

const questionBanks = {
  CE: await loadBank("ce"),
  EOW: await loadBank("eow"),
  OOW: await loadBank("oow"),
  MST: await loadBank("mst")
};

function memoryRepository() {
  const records = new Map();
  return {
    async insert(record) {
      if (records.has(record.id)) throw new Error("duplicate id");
      records.set(record.id, structuredClone(record));
    },
    async get(id) {
      const value = records.get(id);
      return value ? structuredClone(value) : null;
    },
    async update(id, record) {
      if (!records.has(id)) throw new Error("not found");
      records.set(id, structuredClone(record));
    }
  };
}

test("the composition factory registers exactly the four independent modules", () => {
  let id = 0;
  const registry = createSeafarerModuleRegistry({
    questionBanks,
    random: () => 0,
    idFactory: () => `composition-${++id}`
  });
  assert.deepEqual(SEAFARER_MODULE_IDS, ["CE", "EOW", "OOW", "MST"]);
  assert.deepEqual(registry.list().map(adapter => adapter.moduleId), ["CE", "EOW", "OOW", "MST"]);
  assert.equal(registry.get("CE").bankStats.questionCount, 700);
  assert.equal(registry.get("EOW").bankStats.questionCount, 662);
  assert.equal(registry.get("OOW").bankStats.questionCount, 700);
  assert.equal(registry.get("MST").bankStats.approvedCount, 658);
  assert.equal(registry.get("MST").bankStats.activeCount, 609);
  assert.deepEqual(registry.list().map(adapter => adapter.profiles.length), [4, 3, 2, 1]);
});

test("all four adapters create independent Draft records through the shared lifecycle", async () => {
  let id = 0;
  const renderers = Object.fromEntries(["CE", "EOW", "OOW", "MST"].map(moduleId => [
    moduleId,
    async record => ({ moduleId: record.module, report: "synthetic" })
  ]));
  const registry = createSeafarerModuleRegistry({
    questionBanks,
    reportRenderers: renderers,
    random: () => 0.1,
    idFactory: () => `unified-${++id}`
  });
  const lifecycle = createInterviewLifecycle({
    registry,
    repository: memoryRepository(),
    clock: () => new Date("2026-12-15T12:00:00.000Z")
  });

  const cases = [
    { moduleId: "CE", profileId: "CE_INITIAL", purpose: "Initial" },
    { moduleId: "EOW", profileId: "2E_WATCH", purpose: "Newcomer" },
    { moduleId: "OOW", profileId: "OOW_SECOND_OFFICER", purpose: "Initial" },
    { moduleId: "MST", profileId: "MST_RANK_SELECTION", purpose: "Newcomer", initialData: { rank: "Master" } }
  ];
  const records = [];
  for (const item of cases) {
    records.push(await lifecycle.create(item));
  }

  assert.deepEqual(records.map(record => record.module), ["CE", "EOW", "OOW", "MST"]);
  assert.equal(new Set(records.map(record => record.id)).size, 4);
  assert.deepEqual(records.map(record => record.status), ["Draft", "Draft", "Draft", "Draft"]);
  for (const record of records) {
    const adapter = registry.get(record.module);
    assert.equal(await adapter.validateRecord(record), true);
    const projection = await adapter.projectRegisterEntry(record);
    assert.equal(projection.moduleId, record.module);
    assert.equal(projection.id, record.id);
    assert.equal("questions" in projection, false);
    const report = await adapter.renderReport(record);
    assert.deepEqual(report, { moduleId: record.module, report: "synthetic" });
  }
});

test("composition factory rejects missing or unrecognized module banks", () => {
  assert.throws(() => createSeafarerModuleRegistry({ questionBanks: { CE: questionBanks.CE } }), /Missing public Question Bank/);
  assert.throws(() => createSeafarerModuleRegistry({
    questionBanks: { ...questionBanks, UNKNOWN: {} },
    reportRenderers: { UNKNOWN: async () => null }
  }), /Unknown report renderer module/);
});
