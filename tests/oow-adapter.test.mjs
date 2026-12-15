import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createModuleRegistry } from "../platform/module-registry.mjs";
import { createInterviewLifecycle } from "../platform/interview-lifecycle.mjs";
import {
  OOW_FORM_REVISION,
  OOW_GRADES,
  OOW_INTERVIEW_POINT_DEFINITIONS,
  OOW_PROFILES,
  createOOWAdapter,
  getOOWQuestionDisplayType,
  validateOOWQuestionBank
} from "../modules/oow/adapter.mjs";
import {
  OOW_GUIDANCE_FIELDS,
  createOOWGuidanceIndex
} from "../modules/oow/guidance.mjs";

const questionBank = JSON.parse(await readFile(
  new URL("../data/oow-question-bank.json", import.meta.url),
  "utf8"
));

function makeAdapter(overrides = {}) {
  let nextId = 0;
  return createOOWAdapter({
    questionBank,
    random: () => 0,
    idFactory: () => `oow-synthetic-${++nextId}`,
    ...overrides
  });
}

function profile(id) {
  const value = OOW_PROFILES.find(item => item.id === id);
  assert.ok(value, `Missing OOW profile: ${id}`);
  return value;
}

async function createDraft(adapter, profileId = "OOW_SECOND_OFFICER", purpose = "Initial") {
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

function syntheticGuidanceImport() {
  const records = questionBank.sections.flatMap(section => section.questions.map(question => ({
    question_id: question.id,
    question_text: question.question,
    expected_answer: "Synthetic expected answer.",
    key_points_to_verify: "Synthetic key points.",
    auditor_hint: "Synthetic interviewer hint.",
    follow_up_question: "Synthetic follow-up?",
    critical_error_red_flag: "Synthetic critical error.",
    reference: "Synthetic reference."
  })));
  return {
    format: "OOW-PRIVATE-AUDITOR-GUIDANCE",
    version: 1,
    bank_id: "FORM-001-OOW-REV1-2026-09",
    title: "Synthetic OOW Guidance",
    record_count: records.length,
    fields: [...OOW_GUIDANCE_FIELDS],
    records
  };
}

test("OOW public bank preserves all 700 approved active questions but contains no Guidance values", () => {
  const stats = validateOOWQuestionBank(questionBank);
  assert.deepEqual(stats, {
    bankId: "FORM-001-OOW-REV1-2026-09",
    schemaVersion: "1.0.0",
    sectionCount: 14,
    questionCount: 700,
    questionTypeCounts: { knowledge_check: 350, scenario_based: 350 },
    guidanceInline: false
  });
  assert.equal(questionBank.statistics.question_count, 700);
  assert.equal(questionBank.statistics.approved_questions, 700);
  assert.equal(questionBank.statistics.active_questions, 700);
  assert.equal(new Set(questionBank.sections.flatMap(section => section.questions.map(q => q.id))).size, 700);
  for (const section of questionBank.sections) {
    for (const question of section.questions) {
      assert.equal("auditor_guidance" in question, false);
      assert.equal(question.status, "approved");
      assert.equal(question.active, true);
    }
  }
});

test("OOW adapter exposes two rank profiles with Initial/Promotion purpose options", () => {
  const adapter = makeAdapter();
  assert.equal(adapter.moduleId, "OOW");
  assert.equal(adapter.department, "Deck Department");
  assert.equal(adapter.profiles.length, 2);
  assert.deepEqual(adapter.profiles.map(item => item.id), ["OOW_SECOND_OFFICER", "OOW_THIRD_OFFICER"]);
  assert.deepEqual(adapter.profiles.map(item => item.purposes), [
    ["Initial", "Promotion"], ["Initial", "Promotion"]
  ]);
  assert.equal(adapter.bankStats.questionCount, 700);
  assert.equal(adapter.sourceRevision, "Form 001 OOW — Rev.1 / 09-2026");
  assert.equal(OOW_FORM_REVISION, "Rev.1 / 09-2026");
});

test("OOW creation selects one approved active question from every one of the 14 sections", async () => {
  const adapter = makeAdapter();
  const record = await createDraft(adapter);

  assert.equal(record.module, "OOW");
  assert.equal(record.profileId, "OOW_SECOND_OFFICER");
  assert.equal(record.candidate.rank, "Second Officer");
  assert.equal(record.formRevision, "Rev.1 / 09-2026");
  assert.equal(record.status, "Draft");
  assert.equal(record.purpose, "Newcomer");
  assert.equal(record.interviewDetails.purpose, "Newcomer");
  assert.equal(record.questions.length, 14);
  assert.deepEqual(record.questions.map(item => item.section_number), Array.from({length:14},(_,i)=>i+1));
  assert.equal(new Set(record.questions.map(item=>item.question_id)).size, 14);
  for (const item of record.questions) {
    const source = questionBank.sections[item.section_number-1].questions.find(q=>q.id===item.question_id);
    assert.ok(source);
    assert.equal(item.question_text, source.question);
    assert.equal(item.question_type, source.question_type);
    assert.deepEqual(item.recommended_answer_time_seconds, source.recommended_answer_time_seconds);
    assert.equal(item.answer_time_seconds, source.answer_time_seconds);
    assert.equal(item.comment, "");
    assert.equal(item.evaluation, "");
    assert.equal(item.grade, "");
    assert.equal("auditor_guidance" in item, false);
  }
  assert.equal(record.contracts.length, 3);
  assert.equal(record.interviewPoints.length, 10);
  assert.equal(record.questions.length, 14);
  assert.deepEqual(record.conclusion, {acceptable:""});
  assert.deepEqual(record.interviewDetails, {
    method:"Office (Face to Face)",
    purpose:"Newcomer",
    completedByName:"",
    completedByPosition:"",
    completedByDate:"2026-12-15"
  });
  assert.equal(await adapter.validateRecord(record), true);
});

test("OOW Initial is recorded as Newcomer; Promotion remains Promotion", async () => {
  const adapter = makeAdapter();
  const initial = await createDraft(adapter, "OOW_SECOND_OFFICER", "Initial");
  const promotion = await createDraft(adapter, "OOW_THIRD_OFFICER", "Promotion");
  assert.equal(initial.purpose, "Newcomer");
  assert.equal(promotion.purpose, "Promotion");
  assert.equal(promotion.candidate.rank, "Third Officer");
  await assert.rejects(
    () => adapter.createDraft({
      profile: profile("OOW_SECOND_OFFICER"),
      purpose: "Invalid purpose",
      now: "2026-12-15T10:00:00.000Z"
    }),
    /Initial\/Newcomer or Promotion/
  );
});

test("OOW replacement is confined to the same section and clears only that question's assessment", async () => {
  const adapter = makeAdapter({random:()=>0.5});
  const record = await createDraft(adapter);
  record.questions[0].comment = "Synthetic candidate comment";
  record.questions[0].evaluation = "Good";
  record.questions[0].grade = "Good";
  record.questions[1].comment = "Keep this comment";

  const replacement = questionBank.sections[0].questions[49].id;
  const next = await adapter.replaceQuestion(record, 1, replacement);
  assert.equal(next.questions[0].question_id, replacement);
  assert.equal(next.questions[0].comment, "");
  assert.equal(next.questions[0].evaluation, "");
  assert.equal(next.questions[0].grade, "");
  assert.equal(next.questions[1].comment, "Keep this comment");
  assert.equal(record.questions[0].comment, "Synthetic candidate comment");
  await assert.rejects(
    () => adapter.replaceQuestion(record, 1, "OOW-02.01"),
    /not eligible/
  );
});

test("OOW interview-point definitions match the ten Form 001 rows", async () => {
  const adapter = makeAdapter();
  const record = await createDraft(adapter);
  assert.equal(OOW_INTERVIEW_POINT_DEFINITIONS.length, 10);
  assert.equal(record.interviewPoints[0].area, "Navigation (BTM, COLREG, etc.)");
  assert.match(record.interviewPoints[9].area, /Spoken English by nominated assessor/);
  assert.match(record.interviewPoints[9].area, /communication with a pilot/);
  assert.ok(record.interviewPoints.every(item=>item.comments===""));
});

test("OOW grade vocabulary and question display types are preserved", () => {
  assert.deepEqual(OOW_GRADES, ["", "Excellent", "Very Good", "Good", "Satisfactory", "Below Satisfactory"]);
  assert.equal(getOOWQuestionDisplayType({question_type:"knowledge_check"}), "Knowledge Check");
  assert.equal(getOOWQuestionDisplayType({question_type:"scenario_based"}), "Scenario-Based");
});

test("OOW record validator rejects cross-section questions, public Guidance and invalid form data", async () => {
  const adapter = makeAdapter();
  const record = await createDraft(adapter);

  const wrongSection = structuredClone(record);
  wrongSection.questions[0].question_id = "OOW-02.01";
  await assert.rejects(()=>adapter.validateRecord(wrongSection), /not approved and active in its section/);

  const invalidMethod = structuredClone(record);
  invalidMethod.interviewDetails.method = "Teams";
  await assert.rejects(()=>adapter.validateRecord(invalidMethod), /interview method/);

  const changedPoint = structuredClone(record);
  changedPoint.interviewPoints[0].area = "Changed item";
  await assert.rejects(()=>adapter.validateRecord(changedPoint), /does not match Form 001/);

  const noCandidate = {...record,status:"Completed"};
  await assert.rejects(()=>adapter.validateRecord(noCandidate), /Candidate name is required/);

  const wrongRank = structuredClone(record);
  wrongRank.candidate.rank = "Third Officer";
  await assert.rejects(()=>adapter.validateRecord(wrongRank), /does not match the selected rank profile/);

  const publicLeak = JSON.parse(JSON.stringify(questionBank));
  publicLeak.sections[0].questions[0].auditor_guidance = {expected_answer:"Do not publish"};
  assert.throws(()=>validateOOWQuestionBank(publicLeak), /contains private Auditor Guidance/);
});

test("OOW Guidance index accepts separate six-field records and rejects mismatches", () => {
  const payload = syntheticGuidanceImport();
  const index = createOOWGuidanceIndex(payload, questionBank);
  assert.equal(index.size, 700);
  assert.equal(index.has("OOW-01.01"), true);
  assert.equal(index.get("OOW-01.01").expected_answer, "Synthetic expected answer.");
  assert.equal(index.get("OOW-01.01").question_id, "OOW-01.01");
  assert.equal(index.get("UNKNOWN"), null);
  assert.equal(Object.isFrozen(index.get("OOW-01.01")), true);

  const duplicate = syntheticGuidanceImport();
  duplicate.records[1].question_id = duplicate.records[0].question_id;
  assert.throws(()=>createOOWGuidanceIndex(duplicate, questionBank), /duplicate/);

  const mismatch = syntheticGuidanceImport();
  mismatch.records[0].question_text = "Changed wording";
  assert.throws(()=>createOOWGuidanceIndex(mismatch, questionBank), /text mismatch/);

  const incomplete = syntheticGuidanceImport();
  incomplete.records[0].reference = "";
  assert.throws(()=>createOOWGuidanceIndex(incomplete, questionBank), /missing OOW Guidance field reference/);
});

test("OOW adapter integrates with lifecycle, independent report renderer and safe register projection", async () => {
  let rendered = false;
  const adapter = makeAdapter({
    reportRenderer: async (record, targetWindow) => {
      rendered = true;
      return {module:record.module,id:record.id,targetWindow};
    }
  });
  const registry = createModuleRegistry().register(adapter);
  const lifecycle = createInterviewLifecycle({
    registry,
    repository: memoryRepository(),
    clock:()=>new Date("2026-12-15T11:00:00.000Z")
  });
  const record = await lifecycle.create({
    moduleId:"OOW",
    profileId:"OOW_THIRD_OFFICER",
    purpose:"Initial"
  });
  const updated = await lifecycle.update(record.id,{
    candidate:{...record.candidate,name:"Synthetic Candidate",vessel:"Synthetic Vessel"},
    interviewDetails:{
      ...record.interviewDetails,
      method:"Web Camera",
      completedByName:"Synthetic Interviewer",
      completedByPosition:"Master",
      completedByDate:"2026-12-15"
    }
  });
  const projection = await adapter.projectRegisterEntry(updated);
  assert.equal(projection.moduleId,"OOW");
  assert.equal(projection.rankLabel,"Third Officer");
  assert.equal(projection.purposeLabel,"Newcomer");
  assert.equal(projection.candidateDisplayName,"Synthetic Candidate");
  assert.equal(projection.interviewerLabel,"Synthetic Interviewer — Master");
  assert.equal("idNumber" in projection,false);
  assert.equal("questions" in projection,false);
  assert.equal("interviewPoints" in projection,false);

  const targetWindow = {synthetic:true};
  const reportResult = await adapter.renderReport(updated,{targetWindow});
  assert.equal(rendered,true);
  assert.deepEqual(reportResult,{module:"OOW",id:updated.id,targetWindow});

  const completed = await lifecycle.complete(record.id);
  assert.equal(completed.status,"Completed");
});
