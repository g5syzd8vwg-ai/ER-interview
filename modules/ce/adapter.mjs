/**
 * Chief Engineer module adapter.
 *
 * Domain behavior is derived from the existing CE PWA and public CE bank.
 * The adapter is intentionally independent of the application shell, Vault,
 * and EOW/OOW/MST modules. Auditor Guidance is not loaded or stored here.
 */

export const CE_MODULE_ID = "CE";
export const CE_FORM_REVISION = "Rev.2 / Dec.2026";
export const CE_BANK_ID = "FORM-001-CE-REV2-2026-12";
export const CE_SCHEMA_NAME = "ce_interview_public_question_bank";
export const CE_SCHEMA_VERSION = "1.0.0";
export const CE_GRADES = Object.freeze([
  "",
  "Excellent",
  "Very Good",
  "Good",
  "Satisfactory",
  "Below Satisfactory"
]);

export const CE_PROFILES = Object.freeze([
  Object.freeze({
    id: "CE_INITIAL",
    label: "Chief Engineer — Initial Interview",
    rank: "Chief Engineer",
    purposes: Object.freeze(["Initial"])
  }),
  Object.freeze({
    id: "2E_INITIAL",
    label: "Second Engineer — Initial Interview",
    rank: "Second Engineer",
    purposes: Object.freeze(["Initial"])
  }),
  Object.freeze({
    id: "2E_PROMOTION",
    label: "Promotion to Second Engineer",
    rank: "Second Engineer",
    purposes: Object.freeze(["Promotion"])
  }),
  Object.freeze({
    id: "CE_PROMOTION",
    label: "Promotion to Chief Engineer",
    rank: "Chief Engineer",
    purposes: Object.freeze(["Promotion"])
  })
]);

const GUIDANCE_ONLY_FIELDS = new Set([
  "expected_answer",
  "acceptable_alternatives",
  "suggested_follow_up",
  "critical_red_flags",
  "key_technical_points",
  "evaluation_guidance"
]);

const EXPERIENCE_AREAS = Object.freeze([
  "Ship Type Experience",
  "Trading Area Experience",
  "2 Stroke / 4 Stroke Experience",
  "Main Engine Experience",
  "Auxiliary Engine Experience"
]);

const INSPECTION_AREAS = Object.freeze([
  "Paris MOU, Tokyo MOU, etc.",
  "USCG",
  "RightShip",
  "Classification attendance",
  "Dry Dock experience — specify shipyard / vessel age",
  "Delivery of newbuilding — specify shipyard",
  "Experience with multinational crew"
]);

const PROFILE_BY_ID = new Map(CE_PROFILES.map(profile => [profile.id, profile]));

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireString(value, label, { allowEmpty = true } = {}) {
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) {
    throw new TypeError(`CE record: ${label} must be ${allowEmpty ? "a string" : "a non-empty string"}.`);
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

function makeQuestionSnapshot(section, question) {
  return {
    section_number: section.section_number,
    section_id: section.section_id || `CE-${String(section.section_number).padStart(2, "0")}`,
    section_title: section.section_name || section.title,
    question_id: question.id,
    question_type: question.question_type,
    question_text: question.question,
    comment: "",
    evaluation: "",
    grade: ""
  };
}

/**
 * Validate the frozen public-bank baseline before an adapter can be created.
 * This protects the CE adapter against accidental bank replacement or a
 * public/private Guidance boundary violation.
 */
export function validateCEQuestionBank(bank) {
  if (!isObject(bank)) throw new TypeError("CE question bank must be an object.");
  if (bank.schema_name !== CE_SCHEMA_NAME || bank.schema_version !== CE_SCHEMA_VERSION) {
    throw new Error("Unsupported CE question-bank schema.");
  }
  if (bank.bank_id !== CE_BANK_ID) throw new Error("Unexpected CE question-bank ID.");
  if (bank.source_revision !== "Form 001 CE - Rev.2 / Dec.2026" ||
      bank.pwa_revision !== CE_FORM_REVISION) {
    throw new Error("CE bank revision must remain Rev.2 / Dec.2026.");
  }
  if (bank.auditor_guidance_included !== false) {
    throw new Error("CE public bank must not contain Auditor Guidance.");
  }
  if (!Array.isArray(bank.sections) || bank.sections.length !== 14 || bank.total_sections !== 14) {
    throw new Error("CE bank must contain exactly 14 competencies.");
  }

  const allIds = new Set();
  let total = 0;
  for (let index = 0; index < bank.sections.length; index += 1) {
    const section = bank.sections[index];
    const expectedNumber = index + 1;
    if (section.section_number !== expectedNumber || section.active !== true ||
        section.approval_status !== "owner_approved" || !Array.isArray(section.questions)) {
      throw new Error(`CE competency ${expectedNumber} is not an active owner-approved section.`);
    }
    if (section.questions.length !== 50) {
      throw new Error(`CE competency ${expectedNumber} must contain exactly 50 questions.`);
    }
    let eligibleInSection = 0;
    for (const question of section.questions) {
      if (!isObject(question) || typeof question.id !== "string" ||
          !question.id.startsWith(`CE-${String(expectedNumber).padStart(2, "0")}.`) ||
          typeof question.question !== "string" || !question.question.trim()) {
        throw new Error(`CE competency ${expectedNumber} contains an invalid question record.`);
      }
      if (allIds.has(question.id)) throw new Error(`Duplicate CE question ID: ${question.id}`);
      allIds.add(question.id);
      for (const field of Object.keys(question)) {
        if (GUIDANCE_ONLY_FIELDS.has(field)) {
          throw new Error(`Public CE question ${question.id} contains private Guidance field ${field}.`);
        }
      }
      if (question.active === true && question.status === "approved") {
        if (!["knowledge_check", "scenario_based"].includes(question.question_type)) {
          throw new Error(`Unsupported CE question type for ${question.id}.`);
        }
        eligibleInSection += 1;
      }
      total += 1;
    }
    if (eligibleInSection !== 50) {
      throw new Error(`CE competency ${expectedNumber} must have 50 approved active questions.`);
    }
  }
  if (total !== 700 || bank.total_questions !== 700 || allIds.size !== 700) {
    throw new Error("CE bank baseline must contain 700 unique question records.");
  }
  return Object.freeze({
    bankId: bank.bank_id,
    schemaVersion: bank.schema_version,
    competencyCount: bank.sections.length,
    questionCount: total,
    eligibleQuestionCount: allIds.size
  });
}

function canonicalPurpose(profile, purpose) {
  const sourceProfile = PROFILE_BY_ID.get(profile?.id);
  if (!sourceProfile || sourceProfile.rank !== profile.rank || sourceProfile.label !== profile.label) {
    throw new Error("Unknown or mismatched CE profile.");
  }
  const canonical = purpose === "Initial" || purpose === "Newcomer"
    ? "Newcomer"
    : purpose === "Promotion"
      ? "Promotion"
      : "";
  const expected = sourceProfile.id.endsWith("_INITIAL") ? "Newcomer" : "Promotion";
  if (canonical !== expected) {
    throw new Error(`Purpose ${String(purpose)} is not valid for CE profile ${sourceProfile.id}.`);
  }
  return canonical;
}

function todayFromTimestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError("CE draft creation time must be a valid timestamp.");
  return date.toISOString().slice(0, 10);
}

export function getCEQuestionDisplayType(question, sectionNumber) {
  if (question?.question_type === "knowledge_check") return "Knowledge Check";
  if (question?.question_type !== "scenario_based") {
    throw new Error("Unsupported CE question type.");
  }
  // Preserves the existing CE application display mapping.
  return Number(sectionNumber) >= 12 ? "Fault Identification" : "Scenario-Based";
}

/**
 * Factory receives the already-loaded public CE bank. No private Guidance,
 * storage module, or application-global state is read by this adapter.
 */
export function createCEAdapter({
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
  const bankStats = validateCEQuestionBank(questionBank);
  if (typeof random !== "function") throw new TypeError("random must be a function.");
  if (typeof idFactory !== "function") throw new TypeError("idFactory must be a function.");
  const sections = questionBank.sections;
  const sectionByNumber = new Map(sections.map(section => [section.section_number, section]));

  function eligibleQuestions(sectionNumber) {
    const section = sectionByNumber.get(sectionNumber);
    if (!section) throw new Error(`Unknown CE competency: ${sectionNumber}`);
    return section.questions.filter(question =>
      question.id && question.question && question.active === true && question.status === "approved"
    );
  }

  function chooseQuestion(sectionNumber, excludeId = "") {
    const eligible = eligibleQuestions(sectionNumber).filter(question => question.id !== excludeId);
    if (!eligible.length) throw new Error(`No eligible CE replacement in competency ${sectionNumber}.`);
    const sample = random();
    if (typeof sample !== "number" || sample < 0 || sample >= 1) {
      throw new RangeError("random() must return a number in the range [0, 1).");
    }
    return eligible[Math.floor(sample * eligible.length)];
  }

  async function validateRecord(record) {
    if (!isObject(record)) throw new TypeError("CE interview record must be an object.");
    if (record.module !== CE_MODULE_ID) throw new Error("CE interview record has an invalid module ID.");
    const profile = PROFILE_BY_ID.get(record.profileId);
    if (!profile) throw new Error("CE interview record has an unknown profile ID.");
    if (record.formRevision !== CE_FORM_REVISION) throw new Error("CE interview record has an unsupported form revision.");
    if (!["Draft", "Completed"].includes(record.status)) throw new Error("CE interview status must be Draft or Completed.");
    if (typeof record.id !== "string" || !record.id.trim()) throw new Error("CE interview record ID is required.");
    if (!isTimestamp(record.createdAt) || !isTimestamp(record.updatedAt)) {
      throw new Error("CE interview timestamps must be ISO-8601 UTC timestamps.");
    }
    if (record.purpose !== canonicalPurpose(profile, record.purpose)) {
      throw new Error("CE interview purpose is inconsistent with its profile.");
    }

    if (!isObject(record.candidate)) throw new Error("CE candidate details are required.");
    if (record.candidate.rank !== profile.rank) throw new Error("CE candidate rank does not match the selected profile.");
    for (const field of ["date", "name", "idNumber", "vessel"]) {
      requireString(record.candidate[field], `candidate.${field}`);
    }
    if (!isDate(record.candidate.date)) throw new Error("CE interview date must be a valid YYYY-MM-DD date.");
    if (record.status === "Completed" && !record.candidate.name.trim()) {
      throw new Error("Candidate name is required before a CE interview can be completed.");
    }

    if (!Array.isArray(record.contracts) || record.contracts.length !== 3) {
      throw new Error("CE record must retain exactly three previous-contract rows.");
    }
    for (const [index, contract] of record.contracts.entries()) {
      if (!isObject(contract)) throw new Error(`CE contract row ${index + 1} is invalid.`);
      for (const field of ["company", "vessel", "rankPeriod"]) {
        requireString(contract[field], `contracts[${index}].${field}`);
      }
    }

    if (!Array.isArray(record.experienceAssessment) || record.experienceAssessment.length !== 5) {
      throw new Error("CE record must retain five experience-assessment areas.");
    }
    for (const [index, item] of record.experienceAssessment.entries()) {
      if (!isObject(item)) throw new Error(`CE experience row ${index + 1} is invalid.`);
      requireString(item.remarks, `experienceAssessment[${index}].remarks`);
    }

    if (!Array.isArray(record.inspectionExperience) || record.inspectionExperience.length !== 7) {
      throw new Error("CE record must retain seven inspection-experience rows.");
    }
    for (const [index, item] of record.inspectionExperience.entries()) {
      if (!isObject(item) || typeof item.yes !== "boolean" || typeof item.no !== "boolean") {
        throw new Error(`CE inspection row ${index + 1} must contain Yes/No booleans.`);
      }
      requireString(item.comments, `inspectionExperience[${index}].comments`);
    }

    if (!Array.isArray(record.questions) || record.questions.length !== 14) {
      throw new Error("CE interview must contain exactly one question per competency (14 total).");
    }
    const seenSections = new Set();
    for (const snapshot of record.questions) {
      if (!isObject(snapshot) || !Number.isInteger(snapshot.section_number)) {
        throw new Error("CE question snapshot is invalid.");
      }
      const section = sectionByNumber.get(snapshot.section_number);
      if (!section || seenSections.has(snapshot.section_number)) {
        throw new Error("CE interview must contain one snapshot for each unique competency.");
      }
      seenSections.add(snapshot.section_number);
      const question = eligibleQuestions(snapshot.section_number).find(item => item.id === snapshot.question_id);
      if (!question) throw new Error(`CE question ${snapshot.question_id} is not approved and active in its competency.`);
      const expectedSectionId = section.section_id || `CE-${String(section.section_number).padStart(2, "0")}`;
      if (snapshot.section_id !== expectedSectionId ||
          snapshot.section_title !== (section.section_name || section.title) ||
          snapshot.question_text !== question.question ||
          snapshot.question_type !== question.question_type) {
        throw new Error(`CE question snapshot does not match source bank for ${snapshot.question_id}.`);
      }
      requireString(snapshot.comment, `question ${snapshot.question_id} comment`);
      requireString(snapshot.evaluation, `question ${snapshot.question_id} evaluation`);
      requireString(snapshot.grade, `question ${snapshot.question_id} grade`);
      if (!CE_GRADES.includes(snapshot.evaluation) || !CE_GRADES.includes(snapshot.grade)) {
        throw new Error(`CE question ${snapshot.question_id} contains an unsupported grade.`);
      }
    }

    requireString(record.overallAssessmentComments, "overallAssessmentComments");
    requireString(record.acceptable, "acceptable");
    if (!["", "YES", "NO"].includes(record.acceptable)) throw new Error("CE acceptable value must be YES, NO or empty.");
    requireString(record.remarks, "remarks");
    if (!isObject(record.interviewer)) throw new Error("CE interviewer details are required.");
    for (const field of ["name", "position", "date"]) {
      requireString(record.interviewer[field], `interviewer.${field}`);
    }
    if (record.interviewer.date && !isDate(record.interviewer.date)) {
      throw new Error("CE interviewer date must be a valid YYYY-MM-DD date.");
    }
    if (record.archivedAt != null && !isTimestamp(record.archivedAt)) {
      throw new Error("CE archivedAt must be null or an ISO-8601 UTC timestamp.");
    }
    return true;
  }

  return Object.freeze({
    moduleId: CE_MODULE_ID,
    label: "Chief Engineer",
    department: "Engine Department",
    sourceRevision: "Form 001 CE - Rev.2 / Dec.2026",
    bankId: CE_BANK_ID,
    bankStats,
    profiles: CE_PROFILES,

    resolvePurpose({ profile, purpose }) {
      return canonicalPurpose(profile, purpose);
    },

    eligibleQuestions(sectionNumber) {
      return eligibleQuestions(sectionNumber).map(question => clone(question));
    },

    async createDraft({ profile, purpose, initialData = {}, now }) {
      const resolvedPurpose = canonicalPurpose(profile, purpose);
      if (!isObject(initialData)) throw new TypeError("CE initialData must be an object.");
      if (!isTimestamp(now)) throw new TypeError("CE draft creation time must be an ISO-8601 UTC timestamp.");

      const selected = sections.map(section =>
        makeQuestionSnapshot(section, chooseQuestion(section.section_number))
      );
      const record = {
        ...clone(initialData),
        id: idFactory(),
        module: CE_MODULE_ID,
        profileId: profile.id,
        formRevision: CE_FORM_REVISION,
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
          ...(isObject(initialData.candidate) ? clone(initialData.candidate) : {}),
          rank: profile.rank
        },
        contracts: Array.isArray(initialData.contracts)
          ? clone(initialData.contracts)
          : [{}, {}, {}].map(() => ({ company: "", vessel: "", rankPeriod: "" })),
        experienceAssessment: Array.isArray(initialData.experienceAssessment)
          ? clone(initialData.experienceAssessment)
          : EXPERIENCE_AREAS.map(() => ({ remarks: "" })),
        inspectionExperience: Array.isArray(initialData.inspectionExperience)
          ? clone(initialData.inspectionExperience)
          : INSPECTION_AREAS.map(() => ({ yes: false, no: false, comments: "" })),
        questions: selected,
        overallAssessmentComments: typeof initialData.overallAssessmentComments === "string"
          ? initialData.overallAssessmentComments : "",
        acceptable: ["", "YES", "NO"].includes(initialData.acceptable) ? initialData.acceptable : "",
        remarks: typeof initialData.remarks === "string" ? initialData.remarks : "",
        interviewer: {
          name: "",
          position: "",
          date: todayFromTimestamp(now),
          ...(isObject(initialData.interviewer) ? clone(initialData.interviewer) : {})
        },
        purpose: resolvedPurpose
      };
      // The immutable profile owns rank; initialData cannot override it.
      record.candidate.rank = profile.rank;
      await validateRecord(record);
      return record;
    },

    async replaceQuestion(record, sectionNumber, questionId = "") {
      await validateRecord(record);
      const sectionIndex = record.questions.findIndex(item => item.section_number === sectionNumber);
      if (sectionIndex < 0) throw new Error(`CE interview has no competency ${sectionNumber}.`);
      const current = record.questions[sectionIndex];
      const question = questionId
        ? eligibleQuestions(sectionNumber).find(item => item.id === questionId)
        : chooseQuestion(sectionNumber, current.question_id);
      if (!question) throw new Error(`Question ${questionId} is not eligible in CE competency ${sectionNumber}.`);
      if (question.id === current.question_id) return clone(record);
      const next = clone(record);
      next.questions[sectionIndex] = {
        ...makeQuestionSnapshot(sectionByNumber.get(sectionNumber), question),
        comment: "",
        evaluation: "",
        grade: ""
      };
      await validateRecord(next);
      return next;
    },

    async validateRecord(record) {
      return validateRecord(record);
    },

    async renderReport(record, { targetWindow = null } = {}) {
      await validateRecord(record);
      if (typeof reportRenderer === "function") return reportRenderer(record, targetWindow);
      const { openCeReport } = await import("../../ce-report.js");
      return openCeReport(record, targetWindow);
    },

    async projectRegisterEntry(record) {
      await validateRecord(record);
      const interviewerName = record.interviewer.name.trim();
      const interviewerPosition = record.interviewer.position.trim();
      return Object.freeze({
        id: record.id,
        moduleId: CE_MODULE_ID,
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
