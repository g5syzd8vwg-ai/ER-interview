import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createModuleRegistry } from "../platform/module-registry.mjs";
import { createInterviewLifecycle } from "../platform/interview-lifecycle.mjs";
import {
  MST_BANK_REVISION,
  MST_FORM_REVISION,
  MST_FORM_SECTIONS,
  MST_GRADES,
  MST_INITIAL_FIELDS,
  MST_INSPECTION_AREAS,
  MST_METHODS,
  MST_PROFILES,
  MST_PURPOSES,
  MST_RANKS,
  createMSTAdapter,
  validateMSTQuestionBank
} from "../modules/mst/adapter.mjs";

const questionBank = JSON.parse(await readFile(
  new URL("../data/mst-question-bank.json", import.meta.url),
  "utf8"
));

function makeAdapter(overrides = {}) {
  let nextId = 0;
  return createMSTAdapter({
    questionBank,
    random: () => 0,
    idFactory: () => `mst-synthetic-${++nextId}`,
    ...overrides
  });
}

async function createDraft(adapter, rank = "Master", purpose = "Newcomer", initialData = {}) {
  return adapter.createDraft({
    profile: MST_PROFILES[0],
    purpose,
    initialData: { rank, ...initialData },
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

test("MST public bank preserves 658 approved records, 609 active and 49 inactive", () => {
  const stats = validateMSTQuestionBank(questionBank);
  assert.deepEqual(stats, {
    bankRevision: MST_BANK_REVISION,
    formRevision: MST_FORM_REVISION,
    sectionCount: 15,
    questionCount: 658,
    approvedCount: 658,
    activeCount: 609,
    inactiveCount: 49,
    imsbcSupplementCount: 25
  });
  assert.equal(questionBank.questions.length, 658);
  assert.equal(new Set(questionBank.questions.map(q => q.id)).size, 658);
  assert.equal(questionBank.questions.filter(q => q.active).length, 609);
  assert.equal(questionBank.questions.filter(q => !q.active).length, 49);
});

test("MST is one module/profile with separate rank and purpose selectors", () => {
  const adapter = makeAdapter();
  assert.equal(adapter.moduleId, "MST");
  assert.equal(adapter.department, "Deck Department");
  assert.equal(adapter.profiles.length, 1);
  assert.equal(adapter.profiles[0].id, "MST_RANK_SELECTION");
  assert.deepEqual(MST_RANKS, ["Master", "Chief Officer"]);
  assert.deepEqual(MST_PURPOSES, ["Newcomer", "Promotion"]);
  assert.deepEqual(adapter.profiles[0].rankOptions, ["Master", "Chief Officer"]);
  assert.equal(adapter.sourceRevision, "Form 001 MST _ Rev.2 / 11-2026");
  assert.equal(adapter.bankStats.bankRevision, MST_BANK_REVISION);
});

test("MST creation preserves the RC20 record shape and random active question in each mapped form item", async () => {
  const adapter = makeAdapter();
  const record = await createDraft(adapter);

  assert.equal(record.module, "MST");
  assert.equal(record.profileId, "MST_RANK_SELECTION");
  assert.equal(record.formRevision, "Rev.2 / 11-2026");
  assert.equal(record.schemaVersion, 1);
  assert.equal(record.status, "Draft");
  assert.equal(record.candidate.date, "2026-12-15");
  assert.equal(record.candidate.rank, "Master");
  assert.equal(record.purpose, "newcomer");
  assert.equal(record.method, "");
  assert.deepEqual(Object.keys(record.sections), Array.from({length:15},(_,i)=>String(i+1)));
  assert.deepEqual(MST_FORM_SECTIONS.map(x=>x.bankSection), [1,2,3,4,5,6,7,8,9,11,12,13,10,14,15]);

  for (const section of MST_FORM_SECTIONS) {
    const selected = record.sections[String(section.formNo)];
    const source = questionBank.questions.find(q => q.id === selected.questionId);
    assert.ok(source);
    assert.equal(source.approved, true);
    assert.equal(source.active, true, "random selection must never include inactive questions");
    assert.equal(source.section, section.bankSection);
    assert.equal(selected.questionText, source.text);
    assert.equal(selected.questionRevision, source.revision);
    assert.equal(selected.comment, "");
    assert.equal(selected.grade, "");
  }

  assert.equal(record.contracts.length, 3);
  assert.deepEqual(Object.keys(record.initial), [...MST_INITIAL_FIELDS]);
  assert.equal(record.inspections.length, 13);
  assert.deepEqual(record.inspections[0], {choice:"",comments:""});
  assert.equal(record.acceptable, "");
  assert.deepEqual(record.interviewer, {
    name: "Capt. Roman Fedorov",
    position: "HSEQ / Marine Superintendent",
    date: "2026-12-15"
  });
  assert.equal(await adapter.validateRecord(record), true);
});

test("MST purpose normalizes only the source-approved rank/purpose combinations", async () => {
  const adapter = makeAdapter();
  assert.equal(adapter.resolvePurpose({profile:MST_PROFILES[0],purpose:"Newcomer"}), "newcomer");
  assert.equal(adapter.resolvePurpose({profile:MST_PROFILES[0],purpose:"Promotion"}), "promotion");

  const master = await createDraft(adapter,"Master","Newcomer");
  const chiefOfficer = await createDraft(adapter,"Chief Officer","Promotion");
  assert.equal(master.purpose,"newcomer");
  assert.equal(chiefOfficer.purpose,"promotion");
  assert.equal(chiefOfficer.candidate.rank,"Chief Officer");

  await assert.rejects(()=>createDraft(adapter,"Master","Promotion"),/approved Form 001 MST combinations/);
  await assert.rejects(()=>createDraft(adapter,"Chief Officer","Newcomer"),/approved Form 001 MST combinations/);
  await assert.rejects(()=>createDraft(adapter,"Chief Engineer","Newcomer"),/rank must be Master or Chief Officer/);
});

test("MST manual selection can use approved inactive questions, while random pool remains active-only", async () => {
  const adapter = makeAdapter({random:()=>0.5});
  const record = await createDraft(adapter);
  const formNo = 13;
  const approvedCargo = adapter.approvedQuestionsForForm(formNo);
  const activeCargo = adapter.eligibleQuestions(formNo);
  assert.equal(approvedCargo.length,70);
  assert.equal(activeCargo.length,43);
  const inactive = approvedCargo.find(q=>q.active===false);
  assert.ok(inactive);

  record.sections[String(formNo)].comment = "Synthetic comment";
  record.sections[String(formNo)].grade = "Good";
  record.sections["12"].comment = "Preserve unrelated comment";
  const next = await adapter.replaceQuestion(record,formNo,inactive.id);
  assert.equal(next.sections[String(formNo)].questionId,inactive.id);
  assert.equal(next.sections[String(formNo)].questionText,inactive.text);
  assert.equal(next.sections[String(formNo)].comment,"");
  assert.equal(next.sections[String(formNo)].grade,"");
  assert.equal(next.sections["12"].comment,"Preserve unrelated comment");
  assert.equal(record.sections[String(formNo)].comment,"Synthetic comment");
  assert.equal(adapter.eligibleQuestions(formNo).some(q=>q.id===inactive.id),false);

  await assert.rejects(()=>adapter.replaceQuestion(record,formNo,"1.01"),/not approved in MST Form 001 item 13/);
});

test("MST replacement is section-mapped and resets only the selected competency assessment", async () => {
  const adapter = makeAdapter({random:()=>0.3});
  const record = await createDraft(adapter);
  record.sections["10"].comment = "Bridge comments";
  record.sections["10"].grade = "Very Good";
  record.sections["13"].comment = "Cargo comments";
  const bridge = adapter.approvedQuestionsForForm(10).find(q=>q.active && q.id!=="11.01");
  assert.ok(bridge);
  const next = await adapter.replaceQuestion(record,10,bridge.id);
  assert.equal(next.sections["10"].questionId,bridge.id);
  assert.equal(next.sections["10"].comment,"");
  assert.equal(next.sections["10"].grade,"");
  assert.equal(next.sections["13"].comment,"Cargo comments");
  assert.equal(next.sections["13"].questionId,record.sections["13"].questionId);
  await assert.rejects(()=>adapter.replaceQuestion(record,10,"12.01"),/not approved/);
  assert.equal(record.sections["10"].comment,"Bridge comments");
});

test("MST grade vocabulary, inspection list and original method options are preserved", () => {
  assert.deepEqual(MST_GRADES, ["","Excellent","Very Good","Good","Satisfactory","Below Satisfactory"]);
  assert.equal(MST_INSPECTION_AREAS.length,13);
  assert.equal(MST_INSPECTION_AREAS[0],"Paris MOU, Tokyo MOU, USCG");
  assert.equal(MST_INSPECTION_AREAS[12],"Familiar with e-log");
  assert.deepEqual(MST_METHODS, ["","office","camera","telephone"]);
});

test("MST validator accepts free completion with no Acceptable conclusion and rejects altered snapshots", async () => {
  const adapter = makeAdapter();
  const record = await createDraft(adapter);
  const completed = {...record,status:"Completed",candidate:{...record.candidate,name:"Synthetic Candidate"}};
  completed.acceptable = "";
  assert.equal(await adapter.validateRecord(completed),true);

  const altered = structuredClone(record);
  altered.sections["1"].questionText += " changed";
  await assert.rejects(()=>adapter.validateRecord(altered),/does not match an approved source record/);

  const invalidGrade = structuredClone(record);
  invalidGrade.sections["1"].grade = "Outstanding";
  await assert.rejects(()=>adapter.validateRecord(invalidGrade),/unsupported grade/);

  const invalidMethod = structuredClone(record);
  invalidMethod.method = "teams";
  await assert.rejects(()=>adapter.validateRecord(invalidMethod),/method must be/);

  const invalidInspection = structuredClone(record);
  invalidInspection.inspections[0].choice = "N/A";
  await assert.rejects(()=>adapter.validateRecord(invalidInspection),/unsupported choice/);

  const invalidConclusion = structuredClone(record);
  invalidConclusion.acceptable = "yes - AI";
  await assert.rejects(()=>adapter.validateRecord(invalidConclusion),/conclusion must be/);
});

test("MST bank validator protects IMSBC supplement and approved/active counts", () => {
  const altered = structuredClone(questionBank);
  altered.questions.find(q=>q.id==="10.77").active = true;
  assert.throws(()=>validateMSTQuestionBank(altered),/609 active \/ 49 inactive/);

  const changedMap = structuredClone(questionBank);
  changedMap.sectionMapping[9].bankSection = 10;
  assert.throws(()=>validateMSTQuestionBank(changedMap),/mapping mismatch/);

  const activeSupplement = structuredClone(questionBank);
  activeSupplement.questions.find(q=>q.id==="10.76").active = true;
  assert.throws(()=>validateMSTQuestionBank(activeSupplement),/609 active \/ 49 inactive/);
});

test("MST adapter integrates with common lifecycle, report injection and sanitized register projection", async () => {
  let reportOptions = null;
  const adapter = makeAdapter({
    reportRenderer: async (record,options) => {
      reportOptions = options;
      return {module:record.module,id:record.id,renderer:"MST-test-renderer"};
    }
  });
  const registry = createModuleRegistry().register(adapter);
  const lifecycle = createInterviewLifecycle({
    registry,
    repository: memoryRepository(),
    clock:()=>new Date("2026-12-15T11:00:00.000Z")
  });
  const record = await lifecycle.create({
    moduleId:"MST",
    profileId:"MST_RANK_SELECTION",
    purpose:"Promotion",
    initialData:{rank:"Chief Officer"}
  });
  const updated = await lifecycle.update(record.id,{
    candidate:{...record.candidate,name:"Synthetic Candidate",vessel:"Synthetic Vessel"},
    method:"camera",
    interviewer:{name:"Synthetic Interviewer",position:"Fleet Manager",date:"2026-12-15"}
  });

  const projection = await adapter.projectRegisterEntry(updated);
  assert.equal(projection.moduleId,"MST");
  assert.equal(projection.rankLabel,"Chief Officer");
  assert.equal(projection.purposeLabel,"Promotion");
  assert.equal(projection.candidateDisplayName,"Synthetic Candidate");
  assert.equal(projection.interviewerLabel,"Synthetic Interviewer — Fleet Manager");
  assert.equal("idNumber" in projection,false);
  assert.equal("sections" in projection,false);
  assert.equal("questions" in projection,false);

  const report = await adapter.renderReport(updated,{includeAnnex:true,signatureDataUrl:"data:image/png;base64,synthetic"});
  assert.deepEqual(report,{module:"MST",id:updated.id,renderer:"MST-test-renderer"});
  assert.deepEqual(reportOptions,{
    includeAnnex:true,
    signatureDataUrl:"data:image/png;base64,synthetic",
    targetWindow:null
  });

  const completed = await lifecycle.complete(record.id);
  assert.equal(completed.status,"Completed");
});
