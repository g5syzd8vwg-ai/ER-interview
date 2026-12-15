/**
 * Private EOW Auditor Guidance validator.
 * Does not load data from storage or alter the public Question Bank.
 */
export const EOW_GUIDANCE_SCHEMA = "engine_interview_private_guidance_import_v1";
export const EOW_GUIDANCE_FIELDS = Object.freeze([
  "expected_answer",
  "acceptable_alternatives",
  "suggested_follow_up",
  "critical_red_flags",
  "key_technical_points",
  "evaluation_guidance"
]);
export const EOW_GUIDANCE_RANKS = Object.freeze([
  "fourth_engineer",
  "third_engineer",
  "second_engineer"
]);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function createEOWGuidanceIndex(privateImport, publicBank) {
  if (!isObject(privateImport) || privateImport.schema !== EOW_GUIDANCE_SCHEMA ||
      privateImport.module !== "EOW" ||
      !isObject(privateImport.guidance_by_question_id)) {
    throw new Error("Unsupported EOW private Auditor Guidance format.");
  }
  if (!isObject(publicBank) || !Array.isArray(publicBank.sections)) {
    throw new TypeError("Validated public EOW Question Bank is required.");
  }
  const questions = new Map();
  for (const section of publicBank.sections) {
    for (const question of section.questions || []) questions.set(question.id, question.question);
  }
  if (questions.size !== 662 ||
      Object.keys(privateImport.guidance_by_question_id).length !== 662) {
    throw new Error("EOW Guidance must contain exactly 662 records for the 662-question bank.");
  }
  const records = new Map();
  for (const [id, source] of Object.entries(privateImport.guidance_by_question_id)) {
    if (!questions.has(id) || !isObject(source)) {
      throw new Error("Unknown or invalid EOW Guidance Question ID: " + id);
    }
    const clean = {};
    for (const field of EOW_GUIDANCE_FIELDS) {
      if (field === "evaluation_guidance") {
        const evaluation = source[field];
        if (!isObject(evaluation) ||
            !EOW_GUIDANCE_RANKS.every(rank =>
              typeof evaluation[rank] === "string" && evaluation[rank].trim())) {
          throw new Error(id + ": evaluation guidance must include all three ranks.");
        }
        clean[field] = Object.fromEntries(EOW_GUIDANCE_RANKS.map(rank => [rank, evaluation[rank]]));
      } else {
        if (typeof source[field] !== "string" || !source[field].trim()) {
          throw new Error(id + ": missing EOW Guidance field " + field + ".");
        }
        clean[field] = source[field];
      }
    }
    records.set(id, Object.freeze(clean));
  }
  if (records.size !== questions.size) {
    throw new Error("EOW Guidance coverage mismatch: " + records.size + "/" + questions.size + ".");
  }
  return Object.freeze({
    size: records.size,
    get(id) { return records.get(id) ?? null; },
    has(id) { return records.has(id); },
    questionIds() { return Object.freeze([...records.keys()]); }
  });
}
