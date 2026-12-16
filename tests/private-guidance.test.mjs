import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { validatePrivateGuidanceImport } from "../platform/private-guidance.mjs";

async function bank(name) {
  return JSON.parse(await readFile(new URL(`../data/${name}-question-bank.json`, import.meta.url), "utf8"));
}
const banks = {
  CE: await bank("ce"),
  EOW: await bank("eow"),
  OOW: await bank("oow"),
  MST: await bank("mst")
};

function ceSource() {
  const records = banks.CE.sections.flatMap(section => section.questions.map(question => ({
    question_id: question.id,
    question_text: question.question,
    expected_answer: "Synthetic CE expected answer.",
    acceptable_alternatives: "Synthetic CE alternatives.",
    suggested_follow_up: "Synthetic CE follow-up?",
    critical_red_flags: "Synthetic CE red flag.",
    key_technical_points: "Synthetic CE key points.",
    evaluation_guidance: "Synthetic CE evaluation guidance.",
    accidentalCandidateData: "MUST NOT BE STORED"
  })));
  return { format: "CE-PRIVATE-AUDITOR-GUIDANCE", records, source_file_name: "synthetic-private-file.json" };
}
function eowSource() {
  const guidance_by_question_id = {};
  for (const section of banks.EOW.sections) {
    for (const question of section.questions) {
      guidance_by_question_id[question.id] = {
        expected_answer: "Synthetic EOW expected answer.",
        acceptable_alternatives: "Synthetic EOW alternatives.",
        suggested_follow_up: "Synthetic EOW follow-up?",
        critical_red_flags: "Synthetic EOW red flag.",
        key_technical_points: "Synthetic EOW key points.",
        evaluation_guidance: {
          fourth_engineer: "Synthetic 4E evaluation.",
          third_engineer: "Synthetic 3E evaluation.",
          second_engineer: "Synthetic 2E evaluation."
        },
        accidentalCandidateData: "MUST NOT BE STORED"
      };
    }
  }
  return {
    schema: "engine_interview_private_guidance_import_v1",
    module: "EOW",
    guidance_by_question_id,
    source_file_name: "synthetic-private-file.json"
  };
}
function oowSource() {
  const records = banks.OOW.sections.flatMap(section => section.questions.map(question => ({
    question_id: question.id,
    question_text: question.question,
    expected_answer: "Synthetic OOW expected answer.",
    key_points_to_verify: "Synthetic OOW points.",
    auditor_hint: "Synthetic OOW interviewer hint.",
    follow_up_question: "Synthetic OOW follow-up?",
    critical_error_red_flag: "Synthetic OOW red flag.",
    reference: "Synthetic OOW reference.",
    accidentalCandidateData: "MUST NOT BE STORED"
  })));
  return {
    format: "OOW-PRIVATE-AUDITOR-GUIDANCE",
    version: 1,
    bank_id: "FORM-001-OOW-REV1-2026-09",
    fields: [
      "expected_answer", "key_points_to_verify", "auditor_hint",
      "follow_up_question", "critical_error_red_flag", "reference"
    ],
    record_count: 700,
    records,
    source_file_name: "synthetic-private-file.json"
  };
}
function mstSource() {
  const guidance = banks.MST.questions.filter(question => question.id !== "10.76").map(question => ({
    id: question.id,
    questionText: question.text,
    questionRevision: question.revision,
    expectedAnswer: "Synthetic MST expected answer.",
    acceptableAlternatives: "Synthetic MST alternatives.",
    suggestedFollowUp: "Synthetic MST follow-up?",
    criticalRedFlags: "Synthetic MST red flags.",
    accidentalCandidateData: "MUST NOT BE STORED"
  }));
  const reviewIndex = {
    format: "MST-AUDITOR-GUIDANCE-REVIEW-INDEX",
    version: 1,
    notes: "Synthetic review notes.",
    entries: banks.MST.questions.map(question => ({
      id: question.id,
      section: question.section,
      active: question.active,
      source: "Synthetic non-normative source.",
      professionalReviewRequired: true,
      codeApplicabilityCheck: false,
      accidentalCandidateData: "MUST NOT BE STORED"
    }))
  };
  return {
    privateImport: {
      format: "MST-AUDITOR-GUIDANCE",
      version: 1,
      guidance
    },
    reviewIndex
  };
}

test("CE private Guidance validates exact 700 IDs and wording; payload is allow-listed", () => {
  const source = ceSource();
  const result = validatePrivateGuidanceImport("CE", source, banks);
  assert.equal(result.count, 700);
  assert.equal(result.index.has("CE-01.01"), true);
  assert.equal(result.index.get("CE-01.01").expected_answer, "Synthetic CE expected answer.");
  assert.equal(result.index.get(1), null, "Unrelated numeric ID must not resolve to a CE string ID.");
  const numericLookup = result.index.get(String(banks.CE.sections[0].questions[0].id));
  assert.equal(numericLookup.expected_answer, "Synthetic CE expected answer.");
  assert.equal(result.index.has(banks.CE.sections[0].questions[0].id), true,
    "Guidance lookup must normalize equivalent string/number ID representations.");
  assert.equal("source_file_name" in result.payload, false);
  assert.equal("accidentalCandidateData" in result.payload.records[0], false);

  const mismatch = ceSource();
  mismatch.records[0].question_text = "Different question text.";
  assert.throws(() => validatePrivateGuidanceImport("CE", mismatch, banks), /wording\/ID mismatch/);
});

test("EOW private Guidance validates all 662 IDs and rank-specific evaluation", () => {
  const source = eowSource();
  const result = validatePrivateGuidanceImport("EOW", source, banks);
  assert.equal(result.count, 662);
  const firstId = banks.EOW.sections[0].questions[0].id;
  assert.equal(result.index.get(firstId).evaluation_guidance.fourth_engineer, "Synthetic 4E evaluation.");
  assert.equal("source_file_name" in result.payload, false);
  assert.equal("accidentalCandidateData" in result.payload.guidance_by_question_id[firstId], false);
  // The sanitized payload is the exact object written to Vault; it must validate again on reload.
  const reloaded = validatePrivateGuidanceImport("EOW", result.payload, banks);
  assert.equal(reloaded.count, 662);
  assert.equal(reloaded.index.get(firstId).evaluation_guidance.second_engineer, "Synthetic 2E evaluation.");

  const missingRank = eowSource();
  delete missingRank.guidance_by_question_id[firstId].evaluation_guidance.third_engineer;
  assert.throws(() => validatePrivateGuidanceImport("EOW", missingRank, banks), /all three ranks/);
});

test("OOW private Guidance validates 700 records and preserves its six-field contract", () => {
  const source = oowSource();
  const result = validatePrivateGuidanceImport("OOW", source, banks);
  assert.equal(result.count, 700);
  const firstId = banks.OOW.sections[0].questions[0].id;
  assert.equal(result.index.get(firstId).critical_error_red_flag, "Synthetic OOW red flag.");
  assert.equal("source_file_name" in result.payload, false);
  assert.equal("accidentalCandidateData" in result.payload.records[0], false);

  const mismatch = oowSource();
  mismatch.records[0].question_text = "Different question text.";
  assert.throws(() => validatePrivateGuidanceImport("OOW", mismatch, banks), /question text mismatch/);
});

test("MST Guidance requires the review index and remains explicitly draft/unreviewed", () => {
  const source = mstSource();
  const result = validatePrivateGuidanceImport("MST", source, banks);
  assert.equal(result.count, 657);
  assert.equal(result.index.reviewRequired, true);
  assert.equal(result.index.hasUnreviewedDraftGuidance, true);
  assert.match(result.reviewStatus, /NOT APPROVED FOR OPERATIONAL RELIANCE/);
  assert.equal(result.index.get("1.01").expectedAnswer, "Synthetic MST expected answer.");
  assert.equal(result.index.has("10.76"), false, "Excluded inactive question must not have private Guidance.");
  assert.equal("accidentalCandidateData" in result.payload.privateImport.guidance[0], false);
  assert.equal("accidentalCandidateData" in result.payload.reviewIndex.entries[0], false);

  const missingActiveGuidance = mstSource();
  missingActiveGuidance.privateImport.guidance = missingActiveGuidance.privateImport.guidance.filter(record => record.id !== "1.01");
  assert.throws(() => validatePrivateGuidanceImport("MST", missingActiveGuidance, banks), /missing active Question ID 1.01/);

  const missingReview = mstSource();
  missingReview.reviewIndex.entries.pop();
  assert.throws(() => validatePrivateGuidanceImport("MST", missingReview, banks), /658 approved Question IDs/);
});
