/**
 * Private CE Auditor Guidance validator.
 * Does not load data from storage or alter the public Question Bank.
 */
export const CE_GUIDANCE_FORMAT = "CE-PRIVATE-AUDITOR-GUIDANCE";
export const CE_GUIDANCE_FIELDS = Object.freeze([
  "expected_answer",
  "acceptable_alternatives",
  "suggested_follow_up",
  "critical_red_flags",
  "key_technical_points",
  "evaluation_guidance"
]);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function createCEGuidanceIndex(privateImport, publicBank) {
  if (!isObject(privateImport) || privateImport.format !== CE_GUIDANCE_FORMAT ||
      !Array.isArray(privateImport.records)) {
    throw new Error("Unsupported CE private Auditor Guidance format.");
  }
  if (!isObject(publicBank) || publicBank.bank_id !== "FORM-001-CE-REV2-2026-12" ||
      !Array.isArray(publicBank.sections)) {
    throw new TypeError("Validated public CE Question Bank is required.");
  }
  const questions = new Map();
  for (const section of publicBank.sections) {
    for (const question of section.questions || []) {
      questions.set(question.id, question.question);
    }
  }
  if (questions.size !== 700 || privateImport.records.length !== 700) {
    throw new Error("CE Guidance must contain exactly 700 records for the 700-question bank.");
  }
  const records = new Map();
  for (const record of privateImport.records) {
    const id = record?.question_id;
    if (!isObject(record) || typeof id !== "string" || !id || records.has(id)) {
      throw new Error("CE Guidance contains a missing or duplicate Question ID.");
    }
    if (!questions.has(id) || record.question_text !== questions.get(id)) {
      throw new Error("CE Guidance question wording/ID mismatch: " + id);
    }
    const clean = { question_id: id, question_text: record.question_text };
    for (const field of CE_GUIDANCE_FIELDS) {
      if (typeof record[field] !== "string" || !record[field].trim()) {
        throw new Error(id + ": missing CE Guidance field " + field + ".");
      }
      clean[field] = record[field];
    }
    records.set(id, Object.freeze(clean));
  }
  if (records.size !== questions.size) {
    throw new Error("CE Guidance coverage mismatch: " + records.size + "/" + questions.size + ".");
  }
  return Object.freeze({
    size: records.size,
    get(id) { return records.get(id) ?? null; },
    has(id) { return records.has(id); },
    questionIds() { return Object.freeze([...records.keys()]); }
  });
}
