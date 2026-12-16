import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createModuleRegistry } from "../platform/module-registry.mjs";
import { createInterviewLifecycle } from "../platform/interview-lifecycle.mjs";
import {
  EOW_FORM_REVISION,
  EOW_GRADES,
  EOW_PROFILES,
  createEOWAdapter,
  getEOWQuestionDisplayType,
  validateEOWQuestionBank
} from "../modules/eow/adapter.mjs";

const questionBank = JSON.parse(await readFile(
  new URL("../data/eow-question-bank.json", import.meta.url),
  "utf8"
));

function makeAdapter(overrides = {}) {
  let nextId = 0;
  return createEOWAdapter({
    questionBank,
    random: () => 0,
    idFactory: () => `eow-synthetic-${++nextId}`,
    ...overrides
  });
}

function profile(id) {
  const value = EOW_PROFILES.find(item => item.id === id);
  assert.ok(value, `Missing test profile: ${id}`);
  return value;
}

async function createDraft(adapter, profileId = "2E_WATCH", purpose = "Newcomer") {
  return adapter.createDraft({
    profile: profile(profileId),
    purpose,
    now: "2026-12-15T10:00:00.000Z"
  });
}

function sequence(questionId) {
  return Number(String(questionId).match(/\.(\d+)$/)?.[1]);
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

test("EOW public bank matches nine approved sections and the 662-question baseline", () => {
  const stats = validateEOWQuestionBank(questionBank);
  assert.equal(stats.version, "1.1.1");
  assert.equal(stats.formReference, "Form 001 EOW Rev.2 / 12-2026");
  assert.equal(stats.sectionCount, 9);
  assert.equal(stats.questionCount, 662);
  assert.deepEqual(stats.questionTypeCounts, {
    "Knowledge Check": 331,
    "Scenario-Based": 331
  });
  assert.equal(new Set(questionBank.sections.flatMap(section => section.questions.map(q => q.id))).size, 662);
  assert.equal(questionBank.auditor_guidance_in_public_bank, false);
});

test("EOW adapter exposes three rank profiles and the approved Rev.2 form", () => {
  const adapter = makeAdapter();
  assert.equal(adapter.moduleId, "EOW");
  assert.equal(adapter.department, "Engine Department");
  assert.equal(adapter.profiles.length, 3);
  assert.equal(adapter.bankVersion, "1.1.1");
  assert.equal(adapter.sourceRevision, "Form 001 EOW Rev.2 / 12-2026");
  assert.equal(adapter.bankStats.questionCount, 662);
  assert.equal(EOW_FORM_REVISION, "Rev.2 / 12-2026");
});

test("EOW creation selects one question per section and retains the legacy EOW record shape", async () => {
  const adapter = makeAdapter();
  const record = await createDraft(adapter);

  assert.equal(record.module, "EOW");
  assert.equal(record.profileId, "2E_WATCH");
  assert.equal(record.formRevision, "Rev.2 / 12-2026");
  assert.equal(record.status, "Draft");
  assert.equal(record.candidate.rank, "Second Engineer");
  assert.equal(record.candidate.date, "2026-12-15");
  assert.equal(record.questions.length, 9);
  assert.deepEqual(record.questions.map(item => item.section_number), Array.from({ length: 9 }, (_, i) => i + 1));
  assert.equal(new Set(record.questions.map(item => item.question_id)).size, 9);
  assert.equal(record.contracts.length, 3);
  assert.equal(record.experience.length, 6);
  assert.deepEqual(record.conclusion, { acceptable: "" });
  assert.deepEqual(record.interviewDetails, {
    officeMode: "Face to Face",
    purpose: "Newcomer",
    completedByName: "",
    completedByPosition: "",
    completedByDate: "2026-12-15"
  });
  assert.equal(record.questions[0].section_id, "EOW-01");
  assert.equal(record.questions[0].question_type, "knowledge_check");
  assert.equal(await adapter.validateRecord(record), true);
});

test("EOW rank filtering applies only to sections 8 and 9 with the approved ID ranges", async () => {
  const adapter = makeAdapter();

  const second = await createDraft(adapter, "2E_WATCH");
  const third = await createDraft(adapter, "3E_WATCH", "Promotion");
  const fourth = await createDraft(adapter, "4E_WATCH");

  for (const record of [second, third, fourth]) {
    assert.equal(record.questions.length, 9);
    for (const q of record.questions.filter(item => item.section_number <= 7)) {
      assert.ok(q.question_id, "Sections 1–7 retain the unfiltered section pool.");
    }
  }

  for (const [record, min, max] of [
    [second, 1, 50],
    [third, 51, 100],
    [fourth, 101, 150]
  ]) {
    for (const q of record.questions.filter(item => item.section_number >= 8)) {
      assert.ok(sequence(q.question_id) >= min && sequence(q.question_id) <= max);
    }
    assert.equal(await adapter.validateRecord(record), true);
  }

  assert.equal(third.interviewDetails.purpose, "Promotion");
});

test("EOW replacement is confined to the same section and clears the replaced assessment", async () => {
  const adapter = makeAdapter({ random: () => 0.5 });
  const record = await createDraft(adapter);
  record.questions[2].comment = "Synthetic comment";
  record.questions[2].evaluation = "Good";
  record.questions[2].grade = "Good";
  record.questions[3].comment = "Preserve this comment";

  const replacementId = "EOW-03.50";
  const next = await adapter.replaceQuestion(record, 3, replacementId);
  assert.equal(next.questions[2].question_id, replacementId);
  assert.equal(next.questions[2].comment, "");
  assert.equal(next.questions[2].evaluation, "");
  assert.equal(next.questions[2].grade, "");
  assert.equal(next.questions[3].comment, "Preserve this comment");
  assert.equal(next.questions[3].question_id, record.questions[3].question_id);
  assert.equal(record.questions[2].comment, "Synthetic comment", "replacement must not mutate the original record");

  await assert.rejects(
    () => adapter.replaceQuestion(record, 3, "EOW-04.01"),
    /not eligible/
  );
});

test("EOW rank change replaces only now-ineligible section 8/9 questions", async () => {
  const adapter = makeAdapter();
  const record = await createDraft(adapter, "2E_WATCH");
  record.questions[6].comment = "Retain section 7 comment";
  record.questions[7].comment = "Old-rank section 8 comment";
  record.questions[7].evaluation = "Good";
  record.questions[7].grade = "Good";
  record.questions[8].comment = "Old-rank section 9 comment";

  const third = await adapter.changeRank(record, "Third Engineer");
  assert.equal(third.candidate.rank, "Third Engineer");
  assert.equal(third.profileId, "2E_WATCH", "profile identity remains lifecycle-controlled");
  assert.ok(sequence(third.questions[7].question_id) >= 51 && sequence(third.questions[7].question_id) <= 100);
  assert.ok(sequence(third.questions[8].question_id) >= 51 && sequence(third.questions[8].question_id) <= 100);
  assert.equal(third.questions[7].comment, "");
  assert.equal(third.questions[7].evaluation, "");
  assert.equal(third.questions[7].grade, "");
  assert.equal(third.questions[8].comment, "");
  assert.equal(third.questions[6].comment, "Retain section 7 comment");
  assert.equal(record.candidate.rank, "Second Engineer", "rank change must not mutate the original record");

  const fourth = await adapter.changeRank(third, "Fourth Engineer");
  assert.ok(sequence(fourth.questions[7].question_id) >= 101 && sequence(fourth.questions[7].question_id) <= 150);
  assert.ok(sequence(fourth.questions[8].question_id) >= 101 && sequence(fourth.questions[8].question_id) <= 150);
});

test("EOW grade vocabulary and question type labels are preserved", () => {
  assert.deepEqual(EOW_GRADES, ["", "Excellent", "Very Good", "Good", "Satisfactory", "Below Satisfactory"]);
  assert.equal(getEOWQuestionDisplayType({ type: "Knowledge Check" }), "Knowledge Check");
  assert.equal(getEOWQuestionDisplayType({ type: "Scenario-Based" }), "Scenario-Based");
});

test("EOW validator enforces rank eligibility, report data and completion requirements", async () => {
  const adapter = makeAdapter();
  const record = await createDraft(adapter);

  const wrongRankQuestion = structuredClone(record);
  const thirdEngineerQuestion = questionBank.sections[7].questions[50];
  wrongRankQuestion.questions[7].question_id = thirdEngineerQuestion.id;
  wrongRankQuestion.questions[7].question_text = thirdEngineerQuestion.question;
  wrongRankQuestion.questions[7].question_type = "knowledge_check";
  await assert.rejects(() => adapter.validateRecord(wrongRankQuestion), /not eligible for Second Engineer/);

  const invalidMethod = structuredClone(record);
  invalidMethod.interviewDetails.officeMode = "Remote";
  await assert.rejects(() => adapter.validateRecord(invalidMethod), /interview method/);

  const incomplete = { ...record, status: "Completed" };
  await assert.rejects(() => adapter.validateRecord(incomplete), /Candidate name is required/);

  const wrongRank = structuredClone(record);
  wrongRank.candidate.rank = "Chief Engineer";
  await assert.rejects(() => adapter.validateRecord(wrongRank), /candidate rank/);
});

test("EOW bank validation rejects public Guidance leakage and changed counts", () => {
  const leaked = structuredClone(questionBank);
  leaked.sections[0].questions[0].expected_answer = "Private guidance";
  assert.throws(() => validateEOWQuestionBank(leaked), /private Guidance field/);

  const changed = structuredClone(questionBank);
  changed.sections[3].questions.pop();
  assert.throws(() => validateEOWQuestionBank(changed), /approved section structure/);
});

test("EOW adapter plugs into lifecycle, dedicated report renderer and safe register projection", async () => {
  let renderedArguments = null;
  const adapter = makeAdapter({
    reportRenderer: async (record, interviewerProfile, targetWindow) => {
      renderedArguments = { id: record.id, interviewerProfile, targetWindow };
      return { module: record.module, renderer: "EOW-test-renderer" };
    }
  });
  const registry = createModuleRegistry().register(adapter);
  const lifecycle = createInterviewLifecycle({
    registry,
    repository: memoryRepository(),
    clock: () => new Date("2026-12-15T11:00:00.000Z")
  });
  const record = await lifecycle.create({
    moduleId: "EOW",
    profileId: "3E_WATCH",
    purpose: "Newcomer"
  });
  const updated = await lifecycle.update(record.id, {
    candidate: { ...record.candidate, name: "Synthetic Candidate", vessel: "Synthetic Vessel" },
    interviewDetails: {
      ...record.interviewDetails,
      completedByName: "Synthetic Interviewer",
      completedByPosition: "Chief Engineer",
      completedByDate: "2026-12-15"
    }
  });

  const projection = await adapter.projectRegisterEntry(updated);
  assert.equal(projection.moduleId, "EOW");
  assert.equal(projection.rankLabel, "Third Engineer");
  assert.equal(projection.purposeLabel, "Newcomer");
  assert.equal(projection.candidateDisplayName, "Synthetic Candidate");
  assert.equal(projection.interviewerLabel, "Synthetic Interviewer — Chief Engineer");
  assert.equal("idNumber" in projection, false);
  assert.equal("questions" in projection, false);

  const interviewerProfile = { name: "Synthetic Name", position: "Fleet Manager" };
  const targetWindow = { synthetic: true };
  const report = await adapter.renderReport(updated, { interviewerProfile, targetWindow });
  assert.deepEqual(report, { module: "EOW", renderer: "EOW-test-renderer" });
  assert.deepEqual(renderedArguments, {
    id: updated.id,
    interviewerProfile,
    targetWindow
  });

  const completed = await lifecycle.complete(record.id);
  assert.equal(completed.status, "Completed");
});
