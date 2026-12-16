/**
 * Module-specific private Auditor Guidance import boundary.
 *
 * The module schemas are deliberately kept different. This facade validates
 * them against their Guidance-free public banks, returns a sanitized payload
 * for encrypted Vault storage, and never modifies a candidate interview.
 */
import {
  CE_GUIDANCE_FIELDS,
  createCEGuidanceIndex
} from "../modules/ce/guidance.mjs";
import {
  EOW_GUIDANCE_FIELDS,
  createEOWGuidanceIndex
} from "../modules/eow/guidance.mjs";
import {
  OOW_GUIDANCE_FIELDS,
  createOOWGuidanceIndex
} from "../modules/oow/guidance.mjs";
import {
  MST_GUIDANCE_FIELDS,
  createMSTGuidanceIndex
} from "../modules/mst/guidance.mjs";

const MODULES = Object.freeze(["CE", "EOW", "OOW", "MST"]);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function clone(value) { return structuredClone(value); }

function normalizedIndex(moduleId, index, entries, reviewStatus) {
  const values = Object.freeze(entries.map(entry => Object.freeze(clone(entry))));
  // JSON packages may encode the same Question ID as either a number or
  // a string. Normalize both sides so valid private Guidance is not silently
  // hidden by a JavaScript Map key-type mismatch.
  const map = new Map(values.map(entry => [
    String(moduleId === "MST" ? entry.id : entry.question_id),
    entry
  ]));
  return Object.freeze({
    moduleId,
    count: index.size,
    reviewStatus,
    get(questionId) { return map.get(String(questionId)) ?? null; },
    has(questionId) { return map.has(String(questionId)); },
    entries: values
  });
}

function validateCE(source, bank) {
  const index = createCEGuidanceIndex(source, bank);
  const records = source.records.map(record => ({
    question_id: record.question_id,
    question_text: record.question_text,
    ...Object.fromEntries(CE_GUIDANCE_FIELDS.map(field => [field, record[field]]))
  }));
  return {
    count: index.size,
    reviewStatus: "Private interviewer reference",
    payload: { format: "CE-PRIVATE-AUDITOR-GUIDANCE", records },
    index: normalizedIndex("CE", index, records, "Private interviewer reference")
  };
}

function validateEOW(source, bank) {
  const index = createEOWGuidanceIndex(source, bank);
  const guidance = {};
  for (const [id, record] of Object.entries(source.guidance_by_question_id)) {
    guidance[id] = Object.fromEntries(EOW_GUIDANCE_FIELDS.map(field => {
      const value = record[field];
      return [field, field === "evaluation_guidance"
        ? Object.fromEntries(["fourth_engineer", "third_engineer", "second_engineer"].map(rank => [rank, value[rank]]))
        : value];
    }));
  }
  const entries = Object.entries(guidance).map(([question_id, value]) => ({ question_id, ...value }));
  return {
    count: index.size,
    reviewStatus: "Private interviewer reference — rank-specific evaluation guidance",
    payload: {
      schema: "engine_interview_private_guidance_import_v1",
      module: "EOW",
      guidance_by_question_id: guidance
    },
    index: normalizedIndex("EOW", index, entries, "Private interviewer reference — rank-specific evaluation guidance")
  };
}

function validateOOW(source, bank) {
  const index = createOOWGuidanceIndex(source, bank);
  const records = source.records.map(record => ({
    question_id: record.question_id,
    question_text: record.question_text,
    ...Object.fromEntries(OOW_GUIDANCE_FIELDS.map(field => [field, record[field]]))
  }));
  const payload = {
    format: "OOW-PRIVATE-AUDITOR-GUIDANCE",
    version: 1,
    bank_id: "FORM-001-OOW-REV1-2026-09",
    record_count: records.length,
    fields: [...OOW_GUIDANCE_FIELDS],
    records
  };
  return {
    count: index.size,
    reviewStatus: "Private interviewer reference",
    payload,
    index: normalizedIndex("OOW", index, records, "Private interviewer reference")
  };
}

function validateMST(source, bank) {
  if (!isObject(source) || !isObject(source.privateImport) || !isObject(source.reviewIndex)) {
    throw new Error("MST Guidance import requires both the private Guidance file and its review index.");
  }
  const index = createMSTGuidanceIndex(source.privateImport, source.reviewIndex, bank);
  const reviewById = new Map(source.reviewIndex.entries.map(entry => [entry.id, entry]));
  const records = source.privateImport.guidance.map(record => {
    const review = reviewById.get(record.id);
    return {
      id: record.id,
      questionText: record.questionText,
      questionRevision: Number(record.questionRevision),
      reviewStatus: "OWNER APPROVED — PRIVATE INTERVIEWER REFERENCE",
      professionalReviewRequired: true,
      codeApplicabilityCheck: review?.codeApplicabilityCheck,
      ...Object.fromEntries(MST_GUIDANCE_FIELDS.map(field => [field, record[field]]))
    };
  });
  const reviewEntries = source.reviewIndex.entries.map(entry => ({
    id: entry.id,
    section: entry.section,
    active: entry.active,
    source: entry.source,
    professionalReviewRequired: entry.professionalReviewRequired,
    codeApplicabilityCheck: entry.codeApplicabilityCheck
  }));
  const payload = {
    privateImport: {
      format: "MST-AUDITOR-GUIDANCE",
      version: 1,
      guidance: records
    },
    reviewIndex: {
      format: "MST-AUDITOR-GUIDANCE-REVIEW-INDEX",
      version: 1,
      ...(typeof source.reviewIndex.notes === "string" ? { notes: source.reviewIndex.notes } : {}),
      entries: reviewEntries
    }
  };
  const lookup = normalizedIndex(
    "MST",
    index,
    records,
    "OWNER APPROVED — PRIVATE INTERVIEWER REFERENCE"
  );
  return {
    count: index.size,
    reviewStatus: "OWNER APPROVED — PRIVATE INTERVIEWER REFERENCE",
    payload,
    index: Object.freeze({
      ...lookup,
      reviewRequired: false,
      hasUnreviewedDraftGuidance: false
    })
  };
}

/**
 * Validates and strips each source package down to the approved Guidance
 * fields. The returned payload is intended only for the encrypted private
 * asset store and must never be embedded in interview records or PDFs.
 */
export function validatePrivateGuidanceImport(moduleId, source, questionBanks) {
  if (!MODULES.includes(moduleId)) throw new Error("Unknown private Guidance module: " + moduleId);
  if (!questionBanks || !isObject(questionBanks[moduleId])) {
    throw new Error("Missing public Question Bank for private Guidance module " + moduleId + ".");
  }
  let result;
  if (moduleId === "CE") result = validateCE(source, questionBanks.CE);
  else if (moduleId === "EOW") result = validateEOW(source, questionBanks.EOW);
  else if (moduleId === "OOW") result = validateOOW(source, questionBanks.OOW);
  else result = validateMST(source, questionBanks.MST);

  return Object.freeze({
    moduleId,
    assetId: "private-guidance:" + moduleId,
    count: result.count,
    reviewStatus: result.reviewStatus,
    payload: Object.freeze(result.payload),
    index: result.index
  });
}

export const PRIVATE_GUIDANCE_MODULES = MODULES;
