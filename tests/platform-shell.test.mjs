import test from "node:test";
import assert from "node:assert/strict";
import { createModuleRegistry } from "../platform/module-registry.mjs";
import { createInterviewLifecycle } from "../platform/interview-lifecycle.mjs";

function adapter(moduleId = "TEST") {
  return {
    moduleId,
    label: "Test module",
    department: "Test",
    profiles: [{ id: "RANK_A", label: "Rank A" }],
    resolvePurpose: ({ purpose }) => {
      if (!["Initial", "Promotion"].includes(purpose)) throw new Error("Invalid purpose");
      return purpose;
    },
    createDraft: async ({ profile, purpose, now, initialData }) => ({
      id: "record-1", module: moduleId, profileId: profile.id, purpose,
      status: "Draft", createdAt: now, updatedAt: now, ...initialData
    }),
    validateRecord: async record => {
      if (record.module !== moduleId) throw new Error("wrong module");
      if (!record.profileId) throw new Error("missing profile");
      return true;
    },
    renderReport: async () => "module-owned report",
    projectRegisterEntry: async record => ({
      id: record.id, moduleId: record.module, profileId: record.profileId,
      rankLabel: "Rank A", purposeLabel: record.purpose,
      candidateDisplayName: record.candidateLabel ?? "Synthetic candidate",
      interviewDate: "2026-12-15", updatedAt: record.updatedAt,
      status: record.status, interviewerLabel: ""
    })
  };
}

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

test("registry validates adapters and prevents duplicate module registration", () => {
  const registry = createModuleRegistry();
  registry.register(adapter());
  assert.equal(registry.get("TEST").label, "Test module");
  assert.equal(registry.resolveProfile("TEST", "RANK_A").id, "RANK_A");
  assert.throws(() => registry.register(adapter()), /already registered/);
  assert.throws(() => registry.resolveProfile("TEST", "UNKNOWN"), /Unknown profile/);
});

test("lifecycle delegates domain creation and validation to its module adapter", async () => {
  const registry = createModuleRegistry().register(adapter());
  const lifecycle = createInterviewLifecycle({
    registry,
    repository: memoryRepository(),
    clock: () => new Date("2026-12-15T10:00:00.000Z")
  });
  const created = await lifecycle.create({
    moduleId: "TEST", profileId: "RANK_A", purpose: "Promotion",
    initialData: { candidateLabel: "Synthetic candidate" }
  });
  assert.equal(created.status, "Draft");
  assert.equal(created.purpose, "Promotion");
  assert.equal((await lifecycle.open(created.id)).id, created.id);
});

test("lifecycle protects immutable identity and only completes Draft records", async () => {
  const registry = createModuleRegistry().register(adapter());
  const repository = memoryRepository();
  const lifecycle = createInterviewLifecycle({ registry, repository });
  const created = await lifecycle.create({ moduleId: "TEST", profileId: "RANK_A", purpose: "Initial" });
  await assert.rejects(() => lifecycle.update(created.id, { module: "OTHER" }), /lifecycle-controlled/);
  const completed = await lifecycle.complete(created.id);
  assert.equal(completed.status, "Completed");
  const edited = await lifecycle.update(created.id, { notes: "Updated after completion" });
  assert.equal(edited.status, "Completed");
  assert.equal(edited.notes, "Updated after completion");
  await assert.rejects(() => lifecycle.complete(created.id), /Only Draft/);
});

test("lifecycle archives and restores records without changing business status", async () => {
  const registry = createModuleRegistry().register(adapter());
  const repository = memoryRepository();
  const lifecycle = createInterviewLifecycle({
    registry, repository, clock: () => new Date("2026-12-15T12:00:00.000Z")
  });
  const created = await lifecycle.create({ moduleId: "TEST", profileId: "RANK_A", purpose: "Initial" });
  const completed = await lifecycle.complete(created.id);
  const archived = await lifecycle.archive(created.id);
  assert.equal(archived.status, "Completed");
  assert.equal(archived.archivedAt, "2026-12-15T12:00:00.000Z");
  const restored = await lifecycle.unarchive(created.id);
  assert.equal(restored.status, "Completed");
  assert.equal(restored.archivedAt, null);
  const edited = await lifecycle.update(created.id, { notes: "Updated after restore" });
  assert.equal(edited.notes, "Updated after restore");
  const archivedAgain = await lifecycle.archive(created.id);
  await assert.rejects(
    () => lifecycle.update(created.id, { notes: "must stay unchanged" }),
    /Archived interviews must be unarchived/
  );
  assert.equal(archivedAgain.status, "Completed");
});
