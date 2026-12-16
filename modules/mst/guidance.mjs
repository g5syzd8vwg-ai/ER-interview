/**
 * Private MST Auditor Guidance validator.
 *
 * Source archive is a separate owner-held private package. It must never be
 * copied into public Question Bank JSON, candidate-facing UI, official PDF,
 * or repository assets. The caller is responsible for sealing its payload in
 * the encrypted Vault. This module does not read or write storage.
 *
 * Owner-approved private Guidance. It is interviewer reference only; it must
 * never assign grades or generate interview conclusions automatically.
 */

export const MST_GUIDANCE_FORMAT = "MST-AUDITOR-GUIDANCE";
export const MST_GUIDANCE_VERSION = 1;
export const MST_GUIDANCE_REVIEW_FORMAT = "MST-AUDITOR-GUIDANCE-REVIEW-INDEX";
export const MST_GUIDANCE_FIELDS = Object.freeze([
  "expectedAnswer",
  "acceptableAlternatives",
  "suggestedFollowUp",
  "criticalRedFlags"
]);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/**
 * Validates private Guidance and the review index against the public MST bank.
 * Returns an in-memory lookup marked owner-approved. It remains advisory
 * interviewer reference and must never assign grades or conclusions.
 */
export function createMSTGuidanceIndex(privateImport, reviewIndex, publicBank) {
  if (!isObject(privateImport) || privateImport.format !== MST_GUIDANCE_FORMAT ||
      privateImport.version !== MST_GUIDANCE_VERSION || !Array.isArray(privateImport.guidance)) {
    throw new Error("Unsupported MST private Auditor Guidance format.");
  }
  if (!isObject(reviewIndex) || reviewIndex.format !== MST_GUIDANCE_REVIEW_FORMAT ||
      reviewIndex.version !== 1 || !Array.isArray(reviewIndex.entries)) {
    throw new Error("MST Guidance review index is required.");
  }
  if (!isObject(publicBank) || !Array.isArray(publicBank.questions)) {
    throw new TypeError("Validated public MST question bank is required.");
  }
  if (privateImport.guidance.length !== 657 || reviewIndex.entries.length !== 658) {
    throw new Error("MST Guidance must contain 657 included records; the review index must cover all 658 approved Question IDs.");
  }

  const sourceQuestions = new Map(publicBank.questions.map(question => [question.id, question]));
  const reviewById = new Map();
  for (const review of reviewIndex.entries) {
    if (!isObject(review) || typeof review.id !== "string" || reviewById.has(review.id)) {
      throw new Error(`MST Guidance review index contains a missing or duplicate ID: ${review?.id ?? "(empty)"}`);
    }
    if (!sourceQuestions.has(review.id) || review.section !== sourceQuestions.get(review.id).section) {
      throw new Error(`MST Guidance review index does not match Question Bank ID ${review.id}.`);
    }
    if (review.professionalReviewRequired !== true || review.codeApplicabilityCheck !== false &&
        typeof review.codeApplicabilityCheck !== "boolean") {
      throw new Error(`MST Guidance review status is invalid for ${review.id}.`);
    }
    reviewById.set(review.id, review);
  }

  const guidance = new Map();
  for (const record of privateImport.guidance) {
    if (!isObject(record) || typeof record.id !== "string" || guidance.has(record.id)) {
      throw new Error(`MST private Guidance contains a missing or duplicate ID: ${record?.id ?? "(empty)"}`);
    }
    const question = sourceQuestions.get(record.id);
    const review = reviewById.get(record.id);
    if (!question || !review) throw new Error(`MST private Guidance ID is not approved: ${record.id}`);
    if (record.questionText !== question.text || Number(record.questionRevision) !== Number(question.revision)) {
      throw new Error(`MST Guidance source wording/revision mismatch: ${record.id}`);
    }
    const clean = {
      id: record.id,
      questionText: record.questionText,
      questionRevision: Number(record.questionRevision),
      reviewStatus: "OWNER APPROVED — PRIVATE INTERVIEWER REFERENCE",
      professionalReviewRequired: true,
      codeApplicabilityCheck: review.codeApplicabilityCheck
    };
    for (const field of MST_GUIDANCE_FIELDS) {
      if (typeof record[field] !== "string" || !record[field].trim()) {
        throw new Error(`${record.id}: missing MST Guidance field ${field}.`);
      }
      clean[field] = record[field];
    }
    guidance.set(record.id, deepFreeze(clean));
  }
  for (const [id, question] of sourceQuestions) {
    if (question.active !== false && !guidance.has(id)) {
      throw new Error(`MST Guidance is missing active Question ID ${id}.`);
    }
  }
  if (reviewById.size !== sourceQuestions.size || guidance.size !== 657 || guidance.has("10.76")) {
    throw new Error("MST Guidance must contain 657 included records and omit excluded inactive Question ID 10.76.");
  }

  return Object.freeze({
    size: guidance.size,
    reviewRequired: false,
    hasUnreviewedDraftGuidance: false,
    get(id) {
      return guidance.get(id) ?? null;
    },
    has(id) {
      return guidance.has(id);
    }
  });
}
