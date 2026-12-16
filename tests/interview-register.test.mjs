import test from "node:test";
import assert from "node:assert/strict";
import { buildInterviewRegister, queryInterviewRegister } from "../platform/interview-register.mjs";

const makeRecord = (id, module = "CE", overrides = {}) => ({
  id, module, profileId: "PROFILE", status: "Draft",
  candidate: { name: "Candidate " + id },
  ...overrides
});
const makeAdapter = (moduleId, project = record => ({
  id: record.id, moduleId, profileId: record.profileId,
  rankLabel: "Chief Engineer", purposeLabel: "Initial",
  candidateDisplayName: record.candidate.name,
  interviewDate: "2026-12-10", updatedAt: "2026-12-11T10:00:00.000Z",
  status: record.status, interviewerLabel: "A. Interviewer",
  archivedAt: record.archivedAt ?? ""
})) => ({ projectRegisterEntry: project });
const makeRegistry = adapters => ({ get: id => adapters[id] ?? null });

test("register builds isolated projections from decrypted records across modules", async () => {
  const records = [makeRecord("1", "CE"), makeRecord("2", "MST")];
  const registry = makeRegistry({ CE: makeAdapter("CE"), MST: makeAdapter("MST", r => ({
    ...makeAdapter("MST").projectRegisterEntry(r), rankLabel: "CO — Chief Officer"
  })) });
  const result = await buildInterviewRegister(records, registry);
  assert.equal(result.indexedCount, 2);
  assert.equal(result.unavailableCount, 0);
  assert.equal(result.entries[1].rankLabel, "CO — Chief Officer");
  assert.equal("candidate" in result.entries[0], false);
});

test("a bad adapter projection is isolated and does not leak record payload", async () => {
  const records = [makeRecord("ok", "CE"), makeRecord("bad", "MST")];
  const registry = makeRegistry({
    CE: makeAdapter("CE"),
    MST: makeAdapter("MST", () => ({ id: "wrong", moduleId: "MST" }))
  });
  const result = await buildInterviewRegister(records, registry);
  assert.equal(result.indexedCount, 1);
  assert.equal(result.unavailableCount, 1);
  assert.equal(result.entries[1].candidateDisplayName, "Unavailable record");
  assert.equal("candidate" in result.entries[1], false);
});

test("search is case-insensitive and restricted to approved projection fields", async () => {
  const records = [makeRecord("1"), makeRecord("2")];
  const registry = makeRegistry({ CE: makeAdapter("CE", r => ({
    ...makeAdapter("CE").projectRegisterEntry(r),
    candidateDisplayName: r.id === "1" ? "Alice Smith" : "Bob Jones",
    interviewerLabel: "Captain Brown"
  })) });
  const { entries } = await buildInterviewRegister(records, registry);
  assert.equal(queryInterviewRegister(entries, { search: "  ALICE   smith " }).total, 1);
  assert.equal(queryInterviewRegister(entries, { search: "question text" }).total, 0);
});

test("module, status, date and archive filters compose with AND semantics", () => {
  const entries = [
    { id:"1", moduleId:"CE", profileId:"CE1", purposeLabel:"Initial", candidateDisplayName:"A", interviewerLabel:"", rankLabel:"CE", interviewDate:"2026-12-01", updatedAt:"2026-12-02", status:"Draft", archivedAt:"" },
    { id:"2", moduleId:"MST", profileId:"MST1", purposeLabel:"Promotion", candidateDisplayName:"B", interviewerLabel:"", rankLabel:"CO — Chief Officer", interviewDate:"2026-12-10", updatedAt:"2026-12-11", status:"Completed", archivedAt:"2026-12-12T00:00:00.000Z" }
  ];
  assert.equal(queryInterviewRegister(entries, { moduleId:"MST", status:"Completed", archive:"Archived", dateFrom:"2026-12-10", dateTo:"2026-12-10" }).total, 1);
  assert.equal(queryInterviewRegister(entries, { archive:"Active" }).total, 1);
  assert.equal(queryInterviewRegister(entries, { archive:"Archived" }).total, 1);
});

test("sorts newest interview first and paginates with supported page sizes", () => {
  const entries = Array.from({length: 30}, (_, i) => ({
    id:String(i).padStart(2,"0"), moduleId:"CE", profileId:"P", purposeLabel:"Initial",
    candidateDisplayName:"Candidate", interviewerLabel:"", rankLabel:"CE",
    interviewDate:new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
    updatedAt:"2026-12-01T00:00:00.000Z", status:"Draft", archivedAt:""
  }));
  const result = queryInterviewRegister(entries, { page:2, pageSize:25 });
  assert.equal(result.total, 30);
  assert.equal(result.pageCount, 2);
  assert.equal(result.entries.length, 5);
  assert.equal(result.entries[0].id, "04");
});

test("rejects invalid pagination and date ranges", () => {
  assert.throws(() => queryInterviewRegister([], { page:0 }), /Page/);
  assert.throws(() => queryInterviewRegister([], { pageSize:10 }), /Page size/);
  assert.throws(() => queryInterviewRegister([], { dateFrom:"2026-12-20", dateTo:"2026-12-01" }), /after dateTo/);
});
