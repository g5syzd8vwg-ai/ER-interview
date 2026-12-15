/**
 * Officer of the Watch (OOW) module adapter.
 *
 * Source contract: OOW unified question bank v1.0.0 and Form 001 OOW
 * Rev.1 / 09-2026. Two rank profiles (Second / Third Officer); Initial /
 * Promotion is selected separately. The official form prints Initial as
 * "Newcomer", so the adapter normalizes that label at record creation.
 *
 * Public bank records contain no Auditor Guidance. Private Guidance is handled
 * by modules/oow/guidance.mjs and must be stored only in the encrypted Vault.
 */

export const OOW_MODULE_ID = "OOW";
export const OOW_FORM_REVISION = "Rev.1 / 09-2026";
export const OOW_BANK_ID = "FORM-001-OOW-REV1-2026-09";
export const OOW_SCHEMA_NAME = "oow_interview_unified_question_bank";
export const OOW_SCHEMA_VERSION = "1.0.0";
export const OOW_GRADES = Object.freeze([
  "",
  "Excellent",
  "Very Good",
  "Good",
  "Satisfactory",
  "Below Satisfactory"
]);
export const OOW_RANKS = Object.freeze(["Second Officer", "Third Officer"]);
export const OOW_METHODS = Object.freeze([
  "Office (Face to Face)",
  "Web Camera",
  "Telephone"
]);
export const OOW_PURPOSES = Object.freeze(["Newcomer", "Promotion"]);

export const OOW_PROFILES = Object.freeze([
  Object.freeze({
    id: "OOW_SECOND_OFFICER",
    label: "Second Officer",
    rank: "Second Officer",
    purposes: Object.freeze(["Initial", "Promotion"])
  }),
  Object.freeze({
    id: "OOW_THIRD_OFFICER",
    label: "Third Officer",
    rank: "Third Officer",
    purposes: Object.freeze(["Initial", "Promotion"])
  })
]);

export const OOW_INTERVIEW_POINT_DEFINITIONS = Object.freeze([
  Object.freeze({ id: "OOW-IP-01", area: "Navigation (BTM, COLREG, etc.)", references: "item 1,2,3 -" }),
  Object.freeze({ id: "OOW-IP-02", area: "Passage Planning, UKC", references: "item 1,5 -" }),
  Object.freeze({ id: "OOW-IP-03", area: "Charts & publications correction", references: "item 1 -" }),
  Object.freeze({ id: "OOW-IP-04", area: "GMDSS equipment maintenance", references: "item 4,9 -" }),
  Object.freeze({ id: "OOW-IP-05", area: "Medical logbook and medical chest", references: "item 12-" }),
  Object.freeze({ id: "OOW-IP-06", area: "Garbage management plan", references: "item 7 -" }),
  Object.freeze({ id: "OOW-IP-07", area: "Gas detection equipment", references: "item 11 -" }),
  Object.freeze({ id: "OOW-IP-08", area: "Emergency Response", references: "item 4,6,9 -" }),
  Object.freeze({ id: "OOW-IP-09", area: "Permit to work, Risk Management", references: "item 13 -" }),
  Object.freeze({
    id: "OOW-IP-10",
    area: "Spoken English by nominated assessor. Practical scenarios: communication with a pilot, understanding helm orders, reporting an emergency, VHF communication, conducting a briefing and passing information to crew members.",
    references: ""
  })
]);

const SECTION_QUESTION_COUNT = 50;
const GUIDANCE_FIELDS = Object.freeze([
  "expected_answer",
  "key_points_to_verify",
  "auditor_hint",
  "follow_up_question",
  "critical_error_red_flag",
  "reference"
]);
const PROFILE_BY_ID = new Map(OOW_PROFILES.map(profile => [profile.id, profile]));

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireString(value, label, { allowEmpty = true } = {}) {
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) {
    throw new TypeError(`OOW record: ${label} must be ${allowEmpty ? "a string" : "a non-empty string"}.`);
  }
}

function isDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isTimestamp(value) {
  return typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value) &&
    !Number.isNaN(Date.parse(value));
}

function clone(value) {
  return structuredClone(value);
}

function normalizePurpose(profile, purpose) {
  const sourceProfile = PROFILE_BY_ID.get(profile?.id);
  if (!sourceProfile || sourceProfile.rank !== profile.rank || sourceProfile.label !== profile.label) {
    throw new Error("Unknown or mismatched OOW profile.");
  }
  if (purpose === "Initial" || purpose === "Newcomer") return "Newcomer";
  if (purpose === "Promotion") return "Promotion";
  throw new Error("OOW purpose must be Initial/Newcomer or Promotion.");
}

function validateRecommendedTime(question) {
  const expected = question.question_type === "knowledge_check"
    ? { min: 15, max: 30 }
    : { min: 30, max: 60 };
  const actual = question.recommended_answer_time_seconds;
  if (!isObject(actual) || actual.min !== expected.min || actual.max !== expected.max) return false;
  return true;
}

function makeQuestionSnapshot(section, question) {
  return {
    section_number: section.section_number,
    section_id: `OOW-${String(section.section_number).padStart(2, "0")}`,
    section_title: section.section_name,
    question_id: question.id,
    topic: question.topic,
    question_type: question.question_type,
    question_text: question.question,
    answer_time_seconds: question.answer_time_seconds,
    recommended_answer_time_seconds: clone(question.recommended_answer_time_seconds),
    comment: "",
    evaluation: "",
    grade: ""
  };
}

function todayFromTimestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError("OOW draft creation time must be a valid timestamp.");
  return date.toISOString().slice(0, 10);
}

/**
 * Validate the public OOW bank only. Private guidance values must be removed
 * from the public records and supplied through the encrypted Vault import.
 */
export function validateOOWQuestionBank(bank) {
  if (!isObject(bank)) throw new TypeError("OOW question bank must be an object.");
  if (bank.schema_name !== OOW_SCHEMA_NAME || bank.schema_version !== OOW_SCHEMA_VERSION) {
    throw new Error("Unsupported OOW question-bank schema.");
  }
  if (bank.bank_id !== OOW_BANK_ID) throw new Error("Unexpected OOW question-bank ID.");
  if (bank.source_form !== "Form 001 OOW — Rev.1 / 09-2026") {
    throw new Error("OOW bank must reference Form 001 Rev.1 / 09-2026.");
  }
  if (bank.bank_status !== "owner_approved") {
    throw new Error("OOW question bank must remain owner-approved.");
  }
  if (bank.statistics?.section_count !== 14 || bank.statistics?.question_count !== 700 ||
      bank.statistics?.approved_questions !== 700 || bank.statistics?.active_questions !== 700) {
    throw new Error("OOW bank statistics must remain at 14 sections / 700 approved active questions.");
  }
  if (!Array.isArray(bank.sections) || bank.sections.length !== 14) {
    throw new Error("OOW bank must contain exactly 14 sections.");
  }
  if (bank.integration_rules?.load_only_approved_active_questions !== true ||
      bank.integration_rules?.required_question_status !== "approved" ||
      bank.integration_rules?.required_question_active !== true ||
      bank.integration_rules?.question_id_is_immutable_primary_key !== true) {
    throw new Error("OOW bank eligibility and immutable-ID rules are not present.");
  }

  const allIds = new Set();
  const distribution = { knowledge_check: 0, scenario_based: 0 };
  for (let index = 0; index < bank.sections.length; index += 1) {
    const section = bank.sections[index];
    const expectedNumber = index + 1;
    if (section.section_number !== expectedNumber || section.approval_status !== "owner_approved" ||
        section.active !== true || section.total_questions !== SECTION_QUESTION_COUNT ||
        !section.section_name || !Array.isArray(section.questions) ||
        section.questions.length !== SECTION_QUESTION_COUNT) {
      throw new Error(`OOW section ${expectedNumber} does not match the approved section structure.`);
    }
    let knowledgeCount = 0;
    let scenarioCount = 0;
    for (const question of section.questions) {
      if (!isObject(question) || typeof question.id !== "string" ||
          !question.id.startsWith(`OOW-${String(expectedNumber).padStart(2, "0")}.`) ||
          typeof question.section !== "string" || question.section !== String(expectedNumber) ||
          typeof question.question !== "string" || !question.question.trim() ||
          question.status !== "approved" || question.active !== true) {
        throw new Error(`OOW section ${expectedNumber} contains an invalid or ineligible question.`);
      }
      if (allIds.has(question.id)) throw new Error(`Duplicate OOW question ID: ${question.id}`);
      allIds.add(question.id);
      if (!["knowledge_check", "scenario_based"].includes(question.question_type)) {
        throw new Error(`OOW question ${question.id} has an unsupported type.`);
      }
      if (!validateRecommendedTime(question)) {
        throw new Error(`OOW question ${question.id} has an inconsistent recommended answer time.`);
      }
      if (question.topic !== null && typeof question.topic !== "string") {
        throw new Error(`OOW question ${question.id} has an invalid topic value.`);
      }
      if (question.answer_time_seconds !== null && typeof question.answer_time_seconds !== "string") {
        throw new Error(`OOW question ${question.id} has an invalid source answer-time value.`);
      }
      if ("auditor_guidance" in question || GUIDANCE_FIELDS.some(field => field in question)) {
        throw new Error(`Public OOW question ${question.id} contains private Auditor Guidance.`);
      }
      if (question.question_type === "knowledge_check") {
        knowledgeCount += 1;
        distribution.knowledge_check += 1;
      } else {
        scenarioCount += 1;
        distribution.scenario_based += 1;
      }
    }
    if (knowledgeCount !== 25 || scenarioCount !== 25 ||
        section.question_type_counts?.knowledge_check !== 25 ||
        section.question_type_counts?.scenario_based !== 25) {
      throw new Error(`OOW section ${expectedNumber} must contain 25 Knowledge Check and 25 Scenario-Based questions.`);
    }
  }

  if (allIds.size !== 700 || distribution.knowledge_check !== 350 || distribution.scenario_based !== 350) {
    throw new Error("OOW bank must contain 700 unique questions with a 350 / 350 type distribution.");
  }
  return Object.freeze({
    bankId: bank.bank_id,
    schemaVersion: bank.schema_version,
    sectionCount: bank.sections.length,
    questionCount: allIds.size,
    questionTypeCounts: Object.freeze({ ...distribution }),
    guidanceInline: false
  });
}

export function getOOWQuestionDisplayType(question) {
  if (question?.question_type === "knowledge_check") return "Knowledge Check";
  if (question?.question_type === "scenario_based") return "Scenario-Based";
  throw new Error("Unsupported OOW question type.");
}

export function createOOWAdapter({
  questionBank,
  random = Math.random,
  idFactory = () => {
    if (typeof globalThis.crypto?.randomUUID !== "function") {
      throw new Error("A secure UUID generator must be provided for this environment.");
    }
    return globalThis.crypto.randomUUID();
  },
  reportRenderer = null
} = {}) {
  const bankStats = validateOOWQuestionBank(questionBank);
  if (typeof random !== "function") throw new TypeError("random must be a function.");
  if (typeof idFactory !== "function") throw new TypeError("idFactory must be a function.");
  const sections = questionBank.sections;
  const sectionByNumber = new Map(sections.map(section => [section.section_number, section]));

  function eligibleQuestions(sectionNumber) {
    const section = sectionByNumber.get(sectionNumber);
    if (!section) throw new Error(`Unknown OOW section: ${sectionNumber}`);
    return section.questions.filter(question =>
      question.status === "approved" && question.active === true
    );
  }

  function chooseQuestion(sectionNumber, excludeId = "") {
    const eligible = eligibleQuestions(sectionNumber).filter(question => question.id !== excludeId);
    if (!eligible.length) throw new Error(`No eligible OOW replacement in section ${sectionNumber}.`);
    const sample = random();
    if (typeof sample !== "number" || sample < 0 || sample >= 1) {
      throw new RangeError("random() must return a number in the range [0, 1).");
    }
    return eligible[Math.floor(sample * eligible.length)];
  }

  async function validateRecord(record) {
    if (!isObject(record)) throw new TypeError("OOW interview record must be an object.");
    if (record.module !== OOW_MODULE_ID) throw new Error("OOW interview record has an invalid module ID.");
    const profile = PROFILE_BY_ID.get(record.profileId);
    if (!profile) throw new Error("OOW interview record has an unknown profile ID.");
    if (record.formRevision !== OOW_FORM_REVISION) throw new Error("OOW interview record has an unsupported form revision.");
    if (!["Draft", "Completed"].includes(record.status)) throw new Error("OOW interview status must be Draft or Completed.");
    if (typeof record.id !== "string" || !record.id.trim()) throw new Error("OOW interview record ID is required.");
    if (!isTimestamp(record.createdAt) || !isTimestamp(record.updatedAt)) {
      throw new Error("OOW interview timestamps must be ISO-8601 UTC timestamps.");
    }
    if (record.purpose !== record.interviewDetails?.purpose) {
      throw new Error("OOW purpose and Form 001 interview details must match.");
    }
    if (!OOW_PURPOSES.includes(record.purpose)) throw new Error("OOW purpose must be Newcomer or Promotion.");

    if (!isObject(record.candidate) || record.candidate.rank !== profile.rank) {
      throw new Error("OOW candidate rank does not match the selected rank profile.");
    }
    for (const field of ["date", "name", "idNumber", "vessel"]) {
      requireString(record.candidate[field], `candidate.${field}`);
    }
    if (!isDate(record.candidate.date)) throw new Error("OOW interview date must be a valid YYYY-MM-DD date.");
    if (record.status === "Completed" && !record.candidate.name.trim()) {
      throw new Error("Candidate name is required before an OOW interview can be completed.");
    }

    if (!Array.isArray(record.contracts) || record.contracts.length !== 3) {
      throw new Error("OOW record must retain exactly three previous-contract rows.");
    }
    for (const [index, contract] of record.contracts.entries()) {
      if (!isObject(contract)) throw new Error(`OOW contract row ${index + 1} is invalid.`);
      for (const field of ["company", "vessel", "rankPeriod"]) {
        requireString(contract[field], `contracts[${index}].${field}`);
      }
    }

    if (!Array.isArray(record.interviewPoints) || record.interviewPoints.length !== 10) {
      throw new Error("OOW record must retain all ten Form 001 interview-point rows.");
    }
    for (let i = 0; i < OOW_INTERVIEW_POINT_DEFINITIONS.length; i += 1) {
      const expected = OOW_INTERVIEW_POINT_DEFINITIONS[i];
      const point = record.interviewPoints[i];
      if (!isObject(point) || point.id !== expected.id || point.area !== expected.area ||
          point.references !== expected.references) {
        throw new Error(`OOW interview-point row ${i + 1} does not match Form 001.`);
      }
      requireString(point.comments, `interviewPoints[${i}].comments`);
    }

    if (!Array.isArray(record.questions) || record.questions.length !== 14) {
      throw new Error("OOW interview must contain exactly one selected question per each of 14 sections.");
    }
    const seenSections = new Set();
    for (const snapshot of record.questions) {
      if (!isObject(snapshot) || !Number.isInteger(snapshot.section_number)) {
        throw new Error("OOW question snapshot is invalid.");
      }
      const section = sectionByNumber.get(snapshot.section_number);
      if (!section || seenSections.has(snapshot.section_number)) {
        throw new Error("OOW interview must contain one snapshot for each unique Form 001 section.");
      }
      seenSections.add(snapshot.section_number);
      const question = eligibleQuestions(snapshot.section_number).find(item => item.id === snapshot.question_id);
      if (!question) throw new Error(`OOW question ${snapshot.question_id} is not approved and active in its section.`);
      if (snapshot.section_id !== `OOW-${String(section.section_number).padStart(2, "0")}` ||
          snapshot.section_title !== section.section_name ||
          snapshot.topic !== question.topic ||
          snapshot.question_text !== question.question ||
          snapshot.question_type !== question.question_type ||
          snapshot.answer_time_seconds !== question.answer_time_seconds ||
          JSON.stringify(snapshot.recommended_answer_time_seconds) !== JSON.stringify(question.recommended_answer_time_seconds)) {
        throw new Error(`OOW question snapshot does not match source bank for ${snapshot.question_id}.`);
      }
      requireString(snapshot.comment, `question ${snapshot.question_id} comment`);
      requireString(snapshot.evaluation, `question ${snapshot.question_id} evaluation`);
      requireString(snapshot.grade, `question ${snapshot.question_id} grade`);
      if (!OOW_GRADES.includes(snapshot.evaluation) || !OOW_GRADES.includes(snapshot.grade)) {
        throw new Error(`OOW question ${snapshot.question_id} contains an unsupported grade.`);
      }
    }

    if (!isObject(record.conclusion)) throw new Error("OOW conclusion is required.");
    requireString(record.conclusion.acceptable, "conclusion.acceptable");
    if (!["", "YES", "NO"].includes(record.conclusion.acceptable)) {
      throw new Error("OOW conclusion must be YES, NO or empty.");
    }
    requireString(record.remarks, "remarks");
    if (!isObject(record.interviewDetails)) throw new Error("OOW interview details are required.");
    if (!OOW_METHODS.includes(record.interviewDetails.method)) {
      throw new Error("OOW interview method must be Office (Face to Face), Web Camera or Telephone.");
    }
    if (!OOW_PURPOSES.includes(record.interviewDetails.purpose)) {
      throw new Error("OOW purpose must be Newcomer or Promotion.");
    }
    for (const field of ["completedByName", "completedByPosition", "completedByDate"]) {
      requireString(record.interviewDetails[field], `interviewDetails.${field}`);
    }
    if (record.interviewDetails.completedByDate && !isDate(record.interviewDetails.completedByDate)) {
      throw new Error("OOW completed-by date must be a valid YYYY-MM-DD date.");
    }
    if (record.archivedAt != null && !isTimestamp(record.archivedAt)) {
      throw new Error("OOW archivedAt must be null or an ISO-8601 UTC timestamp.");
    }
    return true;
  }

  return Object.freeze({
    moduleId: OOW_MODULE_ID,
    label: "Officer of the Watch",
    department: "Deck Department",
    sourceRevision: "Form 001 OOW — Rev.1 / 09-2026",
    bankId: OOW_BANK_ID,
    bankStats,
    profiles: OOW_PROFILES,

    resolvePurpose({ profile, purpose }) {
      return normalizePurpose(profile, purpose);
    },

    eligibleQuestions(sectionNumber) {
      return eligibleQuestions(sectionNumber).map(question => clone(question));
    },

    async createDraft({ profile, purpose, initialData = {}, now }) {
      const resolvedPurpose = normalizePurpose(profile, purpose);
      if (!isObject(initialData)) throw new TypeError("OOW initialData must be an object.");
      if (!isTimestamp(now)) throw new TypeError("OOW draft creation time must be an ISO-8601 UTC timestamp.");

      const questions = sections.map(section =>
        makeQuestionSnapshot(section, chooseQuestion(section.section_number))
      );
      const candidateInput = isObject(initialData.candidate) ? clone(initialData.candidate) : {};
      const detailsInput = isObject(initialData.interviewDetails) ? clone(initialData.interviewDetails) : {};
      const record = {
        ...clone(initialData),
        id: idFactory(),
        module: OOW_MODULE_ID,
        profileId: profile.id,
        formRevision: OOW_FORM_REVISION,
        status: "Draft",
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        candidate: {
          date: todayFromTimestamp(now),
          rank: profile.rank,
          name: "",
          idNumber: "",
          vessel: "",
          ...candidateInput,
          rank: profile.rank
        },
        contracts: Array.isArray(initialData.contracts)
          ? clone(initialData.contracts)
          : Array.from({ length: 3 }, () => ({ company: "", vessel: "", rankPeriod: "" })),
        interviewPoints: OOW_INTERVIEW_POINT_DEFINITIONS.map(item => ({
          ...item,
          comments: ""
        })),
        questions,
        conclusion: isObject(initialData.conclusion)
          ? { acceptable: typeof initialData.conclusion.acceptable === "string" ? initialData.conclusion.acceptable : "" }
          : { acceptable: "" },
        remarks: typeof initialData.remarks === "string" ? initialData.remarks : "",
        purpose: resolvedPurpose,
        interviewDetails: {
          method: OOW_METHODS[0],
          purpose: resolvedPurpose,
          completedByName: "",
          completedByPosition: "",
          completedByDate: todayFromTimestamp(now),
          ...detailsInput,
          purpose: resolvedPurpose
        }
      };
      await validateRecord(record);
      return record;
    },

    async replaceQuestion(record, sectionNumber, questionId = "") {
      await validateRecord(record);
      const sectionIndex = record.questions.findIndex(item => item.section_number === sectionNumber);
      if (sectionIndex < 0) throw new Error(`OOW interview has no section ${sectionNumber}.`);
      const current = record.questions[sectionIndex];
      const question = questionId
        ? eligibleQuestions(sectionNumber).find(item => item.id === questionId)
        : chooseQuestion(sectionNumber, current.question_id);
      if (!question) throw new Error(`Question ${questionId} is not eligible in OOW section ${sectionNumber}.`);
      if (question.id === current.question_id) return clone(record);
      const next = clone(record);
      next.questions[sectionIndex] = makeQuestionSnapshot(sectionByNumber.get(sectionNumber), question);
      await validateRecord(next);
      return next;
    },

    async validateRecord(record) {
      return validateRecord(record);
    },

    async renderReport(record, { targetWindow = null } = {}) {
      await validateRecord(record);
      if (typeof reportRenderer === "function") return reportRenderer(record, targetWindow);
      const { openOOWReport } = await import("../../oow-report.js");
      return openOOWReport(record, targetWindow);
    },

    async projectRegisterEntry(record) {
      await validateRecord(record);
      const interviewerName = record.interviewDetails.completedByName.trim();
      const interviewerPosition = record.interviewDetails.completedByPosition.trim();
      return Object.freeze({
        id: record.id,
        moduleId: OOW_MODULE_ID,
        profileId: record.profileId,
        rankLabel: record.candidate.rank,
        purposeLabel: record.purpose,
        candidateDisplayName: record.candidate.name.trim() || "Unnamed candidate",
        interviewDate: record.candidate.date,
        updatedAt: record.updatedAt,
        status: record.status,
        interviewerLabel: [interviewerName, interviewerPosition].filter(Boolean).join(" — "),
        archivedAt: record.archivedAt || ""
      });
    }
  });
}
