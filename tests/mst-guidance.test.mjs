import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  MST_GUIDANCE_FIELDS,
  createMSTGuidanceIndex
} from "../modules/mst/guidance.mjs";

const publicBank = JSON.parse(await readFile(
  new URL("../data/mst-question-bank.json", import.meta.url),
  "utf8"
));

function syntheticSources() {
  const guidance = publicBank.questions.filter(question => question.id !== "10.76").map(question => ({
    id: question.id,
    questionText: question.text,
    questionRevision: question.revision,
    expectedAnswer: "Synthetic expected answer.",
    acceptableAlternatives: "Synthetic acceptable alternative.",
    suggestedFollowUp: "Synthetic follow-up question?",
    criticalRedFlags: "Synthetic critical red flag."
  }));
  const reviewIndex = {
    format: "MST-AUDITOR-GUIDANCE-REVIEW-INDEX",
    version: 1,
    notes: "Owner-approved private interviewer reference; human interviewer retains all assessment responsibility",
    entries: publicBank.questions.map(question => ({
      id: question.id,
      section: question.section,
      active: question.active,
      source: "Newly drafted from question wording and maritime practice",
      professionalReviewRequired: true,
      codeApplicabilityCheck: false
    }))
  };
  return {
    privateImport: {format:"MST-AUDITOR-GUIDANCE",version:1,guidance},
    reviewIndex
  };
}

test("MST Guidance index contains 657 owner-approved records and covers all 658 review IDs", () => {
  const {privateImport,reviewIndex} = syntheticSources();
  const index = createMSTGuidanceIndex(privateImport,reviewIndex,publicBank);
  assert.equal(index.size,657);
  assert.equal(index.reviewRequired,false);
  assert.equal(index.hasUnreviewedDraftGuidance,false);
  assert.equal(index.has("10.76"),false);
  assert.equal(index.has("1.01"),true);
  const entry = index.get("1.01");
  assert.equal(entry.expectedAnswer,"Synthetic expected answer.");
  assert.equal(entry.reviewStatus,"OWNER APPROVED — PRIVATE INTERVIEWER REFERENCE");
  assert.equal(entry.professionalReviewRequired,true);
  assert.equal(entry.codeApplicabilityCheck,false);
  assert.equal(Object.isFrozen(entry),true);
  assert.equal(index.get("unknown"),null);
  assert.deepEqual(MST_GUIDANCE_FIELDS,[
    "expectedAnswer","acceptableAlternatives","suggestedFollowUp","criticalRedFlags"
  ]);
});

test("MST Guidance validator rejects altered wording, revision, missing field and unknown IDs", () => {
  const base = syntheticSources();
  const mismatchText = structuredClone(base);
  mismatchText.privateImport.guidance[0].questionText = "Altered question";
  assert.throws(()=>createMSTGuidanceIndex(mismatchText.privateImport,mismatchText.reviewIndex,publicBank),/wording\/revision mismatch/);

  const mismatchRevision = structuredClone(base);
  mismatchRevision.privateImport.guidance[0].questionRevision += 1;
  assert.throws(()=>createMSTGuidanceIndex(mismatchRevision.privateImport,mismatchRevision.reviewIndex,publicBank),/wording\/revision mismatch/);

  const incomplete = structuredClone(base);
  incomplete.privateImport.guidance[0].criticalRedFlags = "";
  assert.throws(()=>createMSTGuidanceIndex(incomplete.privateImport,incomplete.reviewIndex,publicBank),/missing MST Guidance field/);

  const unknown = structuredClone(base);
  unknown.privateImport.guidance[0].id = "99.99";
  assert.throws(()=>createMSTGuidanceIndex(unknown.privateImport,unknown.reviewIndex,publicBank),/not approved/);
});

test("MST Guidance validator requires complete review flags and rejects duplicate or missing IDs", () => {
  const missingReview = syntheticSources();
  missingReview.reviewIndex.entries[0].professionalReviewRequired = false;
  assert.throws(()=>createMSTGuidanceIndex(missingReview.privateImport,missingReview.reviewIndex,publicBank),/review status is invalid/);

  const duplicate = syntheticSources();
  duplicate.privateImport.guidance[1].id = duplicate.privateImport.guidance[0].id;
  assert.throws(()=>createMSTGuidanceIndex(duplicate.privateImport,duplicate.reviewIndex,publicBank),/duplicate ID/);

  const missing = syntheticSources();
  missing.privateImport.guidance = missing.privateImport.guidance.filter(record => record.id !== "1.01");
  assert.throws(()=>createMSTGuidanceIndex(missing.privateImport,missing.reviewIndex,publicBank),/missing active Question ID 1.01/);
});
