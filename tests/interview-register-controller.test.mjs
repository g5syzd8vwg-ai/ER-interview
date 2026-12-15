import test from "node:test";
import assert from "node:assert/strict";
import { createInterviewRegisterController } from "../platform/interview-register-controller.mjs";

function fixture() {
  const record = {
    id:"record-1", module:"CE", profileId:"CE1", purpose:"Initial",
    candidateLabel:"Synthetic Candidate", status:"Draft",
    createdAt:"2026-12-15T10:00:00.000Z", updatedAt:"2026-12-15T10:00:00.000Z",
    interviewDate:"2026-12-15"
  };
  let stored = structuredClone(record);
  const adapter = {
    projectRegisterEntry: async r => ({
      id:r.id, moduleId:r.module, profileId:r.profileId,
      rankLabel:"Chief Engineer", purposeLabel:r.purpose,
      candidateDisplayName:r.candidateLabel, interviewDate:r.interviewDate,
      updatedAt:r.updatedAt, status:r.status, interviewerLabel:"",
      archivedAt:r.archivedAt ?? ""
    }),
    validateRecord: async () => true
  };
  const registry = { get: id => id === "CE" ? adapter : null };
  const repository = {
    async listAll() { return [structuredClone(stored)]; },
    async get(id) { return id === stored.id ? structuredClone(stored) : null; },
    async update(id, next) { if (id !== stored.id) throw new Error("missing"); stored=structuredClone(next); }
  };
  const lifecycle = {
    async open(id) { return id === stored.id ? structuredClone(stored) : null; },
    async archive(id) { stored={...stored,archivedAt:"2026-12-15T11:00:00.000Z"}; return structuredClone(stored); },
    async unarchive(id) { stored={...stored,archivedAt:null}; return structuredClone(stored); }
  };
  return { controller:createInterviewRegisterController({registry,repository,lifecycle}), adapter };
}

test("controller requires unlock and clears search/projections on lock", async () => {
  const {controller}=fixture();
  assert.throws(()=>controller.query(),/unlocked/);
  const unlocked=await controller.unlock();
  assert.equal(unlocked.indexedCount,1);
  controller.setQuery("Synthetic", {moduleId:"CE"});
  assert.equal(controller.query().total,1);
  controller.lock();
  assert.throws(()=>controller.snapshot(),/unlocked/);
  assert.throws(()=>controller.setQuery("x"),/unlocked/);
});

test("controller routes opened record through its owning module adapter", async () => {
  const {controller,adapter}=fixture();
  await controller.unlock();
  const opened=await controller.open("record-1");
  assert.equal(opened.moduleId,"CE");
  assert.equal(opened.adapter,adapter);
  assert.equal(opened.record.id,"record-1");
});

test("controller refreshes register after archive and unarchive", async () => {
  const {controller}=fixture();
  await controller.unlock();
  await controller.archive("record-1");
  assert.equal(controller.query().total,0);
  controller.setQuery("", {archive:"Archived"});
  assert.equal(controller.query().total,1);
  await controller.unarchive("record-1");
  controller.setQuery("", {archive:"Active"});
  assert.equal(controller.query().total,1);
});
