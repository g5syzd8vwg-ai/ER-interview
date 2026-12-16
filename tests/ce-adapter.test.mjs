import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createModuleRegistry } from "../platform/module-registry.mjs";
import { createInterviewLifecycle } from "../platform/interview-lifecycle.mjs";
import {
  CE_FORM_REVISION,
  CE_PROFILES,
  CE_GRADES,
  createCEAdapter,
  getCEQuestionDisplayType,
  validateCEQuestionBank
} from "../modules/ce/adapter.mjs";

const questionBank = JSON.parse(await readFile(
  new URL("../data/ce-question-bank.json", import.meta.url),
  "utf8"
));

function makeAdapter(overrides = {}) {
  let nextId = 0;
  return createCEAdapter({
    questionBank,
    random: () => 0,
    idFactory: () => `ce-synthetic-${++nextId}`,
    ...overrides
  });
}

function profile(id) {
  const value = CE_PROFILES.find(item => item.id === id);
  assert.ok(value, `Missing test profile: ${id}`);
  return value;
}

async function createDraft(adapter, profileId = "CE_INITIAL", purpose = "Initial") {
  return adapter.createDraft({
    profile: profile(profileId),
    purpose,
    now: "2026-12-15T10:00:00.000Z"
  });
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

test("CE public bank matches the frozen 14-competency / 700-question baseline", () => {
  const stats = validateCEQuestionBank(questionBank);
  assert.deepEqual(stats, {
    bankId: "FORM-001-CE-REV2-2026-12",
    schemaVersion: "1.0.0",
    competencyCount: 14,
    questionCount: 700,
    eligibleQuestionCount: 700
  });
  assert.equal(questionBank.auditor_guidance_included, false);
});

test("CE adapter exposes the four source profiles and the approved form revision", () => {
  const adapter = makeAdapter();
  assert.equal(adapter.moduleId, "CE");
  assert.equal(adapter.department, "Engine Department");
  assert.equal(adapter.bankId, "FORM-001-CE-REV2-2026-12");
  assert.equal(adapter.sourceRevision, "Form 001 CE - Rev.2 / Dec.2026");
  assert.equal(adapter.profiles.length, 4);
  assert.equal(adapter.bankStats.questionCount, 700);
  assert.equal(CE_FORM_REVISION, "Rev.2 / Dec.2026");
});

test("CE interview creation selects exactly one approved question from each competency", async () => {
  const adapter = makeAdapter();
  const record = await createDraft(adapter);
  assert.equal(record.module, "CE");
  assert.equal(record.profileId, "CE_INITIAL");
  assert.equal(record.formRevision, "Rev.2 / Dec.2026");
  assert.equal(record.status, "Draft");
  assert.equal(record.purpose, "Newcomer");
  assert.equal(record.candidate.rank, "Chief Engineer");
  assert.equal(record.candidate.date, "2026-12-15");
  assert.equal(record.questions.length, 14);
  assert.deepEqual(record.questions.map(item => item.section_number), Array.from({ length: 14 }, (_, i) => i + 1));
  assert.equal(new Set(record.questions.map(item => item.question_id)).size, 14);
  for (const item of record.questions) {
    const source = questionBank.sections[item.section_number - 1].questions.find(q => q.id === item.question_id);
    assert.ok(source);
    assert.equal(source.status, "approved");
    assert.equal(source.active, true);
    assert.equal(item.question_text, source.question);
    assert.equal(item.question_type, source.question_type);
    assert.equal(item.comment, "");
    assert.equal(item.evaluation, "");
    assert.equal(item.grade, "");
  }
  assert.equal(record.contracts.length, 3);
  assert.equal(record.experienceAssessment.length, 5);
  assert.equal(record.inspectionExperience.length, 7);
  assert.equal(record.acceptable, "");
  assert.equal(record.interviewer.date, "2026-12-15");
  assert.equal(await adapter.validateRecord(record), true);
});

test("CE profile and purpose mapping retains Form 001 Newcomer / Promotion values", async () => {
  const adapter = makeAdapter();
  assert.equal(adapter.resolvePurpose({ profile: profile("CE_INITIAL"), purpose: "Initial" }), "Newcomer");
  assert.equal(adapter.resolvePurpose({ profile: profile("2E_INITIAL"), purpose: "Initial" }), "Newcomer");
  assert.equal(adapter.resolvePurpose({ profile: profile("2E_PROMOTION"), purpose: "Promotion" }), "Promotion");
  assert.equal(adapter.resolvePurpose({ profile: profile("CE_PROMOTION"), purpose: "Promotion" }), "Promotion");
  await assert.rejects(
    () => adapter.createDraft({
      profile: profile("CE_INITIAL"), purpose: "Promotion", now: "2026-12-15T10:00:00.000Z"
    }),
    /not valid/
  );
  await assert.rejects(
    () => adapter.createDraft({
      profile: profile("CE_PROMOTION"), purpose: "Initial", now: "2026-12-15T10:00:00.000Z"
    }),
    /not valid/
  );
});

test("CE question replacement is restricted to the same competency and clears its assessment", async () => {
  const adapter = makeAdapter({ random: () => 0.5 });
  const record = await createDraft(adapter);
  record.questions[0].comment = "Synthetic assessor comment";
  record.questions[0].evaluation = "Good";
  record.questions[0].grade = "Good";
  record.questions[1].comment = "Keep this comment";
  const replacementId = questionBank.sections[0].questions[49].id;
  const next = await adapter.replaceQuestion(record, 1, replacementId);

  assert.notEqual(next.questions[0].question_id, record.questions[0].question_id);
  assert.equal(next.questions[0].question_id, replacementId);
  assert.equal(next.questions[0].comment, "");
  assert.equal(next.questions[0].evaluation, "");
  assert.equal(next.questions[0].grade, "");
  assert.equal(next.questions[1].comment, "Keep this comment");
  assert.equal(next.questions[1].question_id, record.questions[1].question_id);
  assert.equal(record.questions[0].comment, "Synthetic assessor comment", "replacement must not mutate the original record");

  const otherSectionQuestion = questionBank.sections[1].questions[0].id;
  await assert.rejects(
    () => adapter.replaceQuestion(record, 1, otherSectionQuestion),
    /not eligible/
  );
});

test("CE grade vocabulary and legacy question display mapping are preserved", () => {
  assert.deepEqual(CE_GRADES, ["", "Excellent", "Very Good", "Good", "Satisfactory", "Below Satisfactory"]);
  assert.equal(getCEQuestionDisplayType({ question_type: "knowledge_check" }, 14), "Knowledge Check");
  assert.equal(getCEQuestionDisplayType({ question_type: "scenario_based" }, 11), "Scenario-Based");
  assert.equal(getCEQuestionDisplayType({ question_type: "scenario_based" }, 12), "Fault Identification");
  assert.equal(getCEQuestionDisplayType({ question_type: "scenario_based" }, 14), "Fault Identification");
});

test("CE record validation rejects altered question text, invalid grades and incomplete completed records", async () => {
  const adapter = makeAdapter();
  const record = await createDraft(adapter);

  const alteredText = structuredClone(record);
  alteredText.questions[0].question_text += " altered";
  await assert.rejects(() => adapter.validateRecord(alteredText), /does not match source bank/);

  const invalidGrade = structuredClone(record);
  invalidGrade.questions[0].evaluation = "Outstanding";
  await assert.rejects(() => adapter.validateRecord(invalidGrade), /unsupported grade/);

  const noCandidateName = { ...record, status: "Completed" };
  await assert.rejects(() => adapter.validateRecord(noCandidateName), /Candidate name is required/);

  const wrongRank = structuredClone(record);
  wrongRank.candidate.rank = "Second Engineer";
  await assert.rejects(() => adapter.validateRecord(wrongRank), /does not match the selected profile/);
});

test("CE bank validation blocks changed eligibility and any public Guidance field", () => {
  const inactive = structuredClone(questionBank);
  inactive.sections[0].questions[0].active = false;
  assert.throws(() => validateCEQuestionBank(inactive), /50 approved active questions/);

  const leaked = structuredClone(questionBank);
  leaked.sections[0].questions[0].expected_answer = "Private guidance must not be public.";
  assert.throws(() => validateCEQuestionBank(leaked), /private Guidance field/);
});

test("CE adapter plugs into the shared lifecycle, report renderer and register projection", async () => {
  let rendered = false;
  const adapter = makeAdapter({
    reportRenderer: async record => {
      rendered = true;
      return { module: record.module, id: record.id, renderer: "CE-test-renderer" };
    }
  });
  const registry = createModuleRegistry().register(adapter);
  const lifecycle = createInterviewLifecycle({
    registry,
    repository: memoryRepository(),
    clock: () => new Date("2026-12-15T11:00:00.000Z")
  });

  const record = await lifecycle.create({
    moduleId: "CE",
    profileId: "CE_INITIAL",
    purpose: "Initial"
  });
  const updated = await lifecycle.update(record.id, {
    candidate: { ...record.candidate, name: "Synthetic Candidate", vessel: "Synthetic Vessel" },
    interviewer: { name: "Synthetic Interviewer", position: "Technical Superintendent", date: "2026-12-15" }
  });
  const projection = await adapter.projectRegisterEntry(updated);
  assert.deepEqual(Object.keys(projection).sort(), [
    "archivedAt", "candidateDisplayName", "id", "interviewDate", "interviewerLabel",
    "moduleId", "profileId", "purposeLabel", "rankLabel", "status", "updatedAt"
  ].sort());
  assert.equal(projection.moduleId, "CE");
  assert.equal(projection.rankLabel, "Chief Engineer");
  assert.equal(projection.purposeLabel, "Newcomer");
  assert.equal(projection.candidateDisplayName, "Synthetic Candidate");
  assert.equal(projection.interviewerLabel, "Synthetic Interviewer — Technical Superintendent");
  assert.equal("idNumber" in projection, false);
  assert.equal("questions" in projection, false);

  const report = await adapter.renderReport(updated);
  assert.equal(rendered, true);
  assert.deepEqual(report, {
    module: "CE",
    id: updated.id,
    renderer: "CE-test-renderer"
  });

  const completed = await lifecycle.complete(record.id);
  assert.equal(completed.status, "Completed");
});
