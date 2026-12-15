/**
 * Private OOW Auditor Guidance contract.
 *
 * Keep source Guidance in its separate private JSON import and encrypted Vault
 * record. Never include this module's data in public banks, interview records
 * intended for candidate display, official PDF reports, logs, or Git artifacts.
 */

export const OOW_GUIDANCE_FORMAT = "OOW-PRIVATE-AUDITOR-GUIDANCE";
export const OOW_GUIDANCE_VERSION = 1;
export const OOW_GUIDANCE_FIELDS = Object.freeze([
  "expected_answer",
  "key_points_to_verify",
  "auditor_hint",
  "follow_up_question",
  "critical_error_red_flag",
  "reference"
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
 * Validate a private Guidance import against the public, Guidance-free bank.
 * Returns only a validated in-memory lookup. Caller must seal the source
 * payload in the encrypted Vault; this module has no persistence capability.
 */
export function createOOWGuidanceIndex(privateImport, publicBank) {
  if (!isObject(privateImport)) throw new TypeError("OOW private Guidance import must be an object.");
  if (privateImport.format !== OOW_GUIDANCE_FORMAT ||
      privateImport.version !== OOW_GUIDANCE_VERSION ||
      privateImport.bank_id !== "FORM-001-OOW-REV1-2026-09") {
    throw new Error("Unsupported OOW private Auditor Guidance format.");
  }
  if (!Array.isArray(privateImport.fields) ||
      JSON.stringify(privateImport.fields) !== JSON.stringify(OOW_GUIDANCE_FIELDS)) {
    throw new Error("OOW Guidance import must declare the six approved Guidance fields.");
  }
  if (!isObject(publicBank) || !Array.isArray(publicBank.sections)) {
    throw new TypeError("A validated public OOW question bank is required.");
  }
  const questions = new Map();
  for (const section of publicBank.sections) {
    for (const question of section.questions ?? []) {
      questions.set(question.id, question.question);
    }
  }
  if (questions.size !== 700 || privateImport.record_count !== 700 ||
      !Array.isArray(privateImport.records) || privateImport.records.length !== 700) {
    throw new Error("OOW Guidance must contain exactly 700 records for the 700-question bank.");
  }

  const index = new Map();
  for (const record of privateImport.records) {
    if (!isObject(record) || typeof record.question_id !== "string" ||
        index.has(record.question_id)) {
      throw new Error(`OOW Guidance contains a missing or duplicate Question ID: ${record?.question_id ?? "(empty)"}`);
    }
    const sourceText = questions.get(record.question_id);
    if (typeof sourceText !== "string") {
      throw new Error(`Unknown OOW Guidance Question ID: ${record.question_id}`);
    }
    if (record.question_text !== sourceText) {
      throw new Error(`OOW Guidance question text mismatch: ${record.question_id}`);
    }
    const clean = { question_id: record.question_id };
    for (const field of OOW_GUIDANCE_FIELDS) {
      if (typeof record[field] !== "string" || !record[field].trim()) {
        throw new Error(`${record.question_id}: missing OOW Guidance field ${field}.`);
      }
      clean[field] = record[field];
    }
    index.set(record.question_id, deepFreeze(clean));
  }
  if (index.size !== questions.size) {
    throw new Error(`OOW Guidance coverage mismatch: ${index.size}/${questions.size}.`);
  }

  return Object.freeze({
    size: index.size,
    get(questionId) {
      return index.get(questionId) ?? null;
    },
    has(questionId) {
      return index.has(questionId);
    },
    questionIds() {
      return Object.freeze([...index.keys()]);
    }
  });
}
