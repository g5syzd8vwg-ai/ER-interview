/**
 * Engine Watchkeeping (EOW) module adapter.
 *
 * Mirrors the audited EOW PWA record shape and its rank-driven selector.
 * The EOW public bank and CE bank remain separate. Auditor Guidance is not
 * read, copied, or emitted by this adapter.
 */

export const EOW_MODULE_ID = "EOW";
export const EOW_FORM_REVISION = "Rev.2 / 12-2026";
export const EOW_BANK_VERSION = "1.1.1";
export const EOW_GRADES = Object.freeze([
  "",
  "Excellent",
  "Very Good",
  "Good",
  "Satisfactory",
  "Below Satisfactory"
]);
export const EOW_RANKS = Object.freeze([
  "Second Engineer",
  "Third Engineer",
  "Fourth Engineer"
]);

export const EOW_PROFILES = Object.freeze([
  Object.freeze({
    id: "2E_WATCH",
    label: "Second Engineer — Watchkeeping",
    rank: "Second Engineer",
    purposes: Object.freeze(["Newcomer", "Promotion"])
  }),
  Object.freeze({
    id: "3E_WATCH",
    label: "Third Engineer — Watchkeeping",
    rank: "Third Engineer",
    purposes: Object.freeze(["Newcomer", "Promotion"])
  }),
  Object.freeze({
    id: "4E_WATCH",
    label: "Fourth Engineer — Watchkeeping",
    rank: "Fourth Engineer",
    purposes: Object.freeze(["Newcomer", "Promotion"])
  })
]);

const SECTION_COUNTS = Object.freeze([50, 50, 50, 62, 50, 50, 50, 150, 150]);
const RANK_RANGES = Object.freeze({
  "Second Engineer": Object.freeze([1, 50]),
  "Third Engineer": Object.freeze([51, 100]),
  "Fourth Engineer": Object.freeze([101, 150])
});
const PROFILE_BY_ID = new Map(EOW_PROFILES.map(profile => [profile.id, profile]));
const GUIDANCE_ONLY_FIELDS = new Set([
  "expected_answer",
  "acceptable_alternatives",
  "suggested_follow_up",
  "critical_red_flags",
  "key_technical_points",
  "evaluation_guidance"
]);
const INTERVIEW_METHODS = new Set(["Face to Face", "Web Camera", "Telephone"]);
const PURPOSES = new Set(["Newcomer", "Promotion"]);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireString(value, label, { allowEmpty = true } = {}) {
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) {
    throw new TypeError(`EOW record: ${label} must be ${allowEmpty ? "a string" : "a non-empty string"}.`);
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

function normalizeQuestionType(value) {
  if (value === "Knowledge Check") return "knowledge_check";
  if (value === "Scenario-Based") return "scenario_based";
  throw new Error(`Unsupported EOW question type: ${String(value)}`);
}

function makeQuestionSnapshot(section, question) {
  return {
    section_number: section.section_number,
    section_id: section.section_id || `EOW-${String(section.section_number).padStart(2, "0")}`,
    section_title: section.title || section.section_name || `Section ${section.section_number}`,
    question_id: question.id,
    question_type: normalizeQuestionType(question.type),
    question_text: question.question,
    comment: "",
    evaluation: "",
    grade: ""
  };
}

function canonicalPurpose(profile, purpose) {
  const sourceProfile = PROFILE_BY_ID.get(profile?.id);
  if (!sourceProfile || sourceProfile.rank !== profile.rank || sourceProfile.label !== profile.label) {
    throw new Error("Unknown or mismatched EOW profile.");
  }
  if (!PURPOSES.has(purpose)) throw new Error("EOW purpose must be Newcomer or Promotion.");
  return purpose;
}

function questionSequence(id) {
  const match = typeof id === "string" ? id.match(/\.(\d+)$/) : null;
  return match ? Number(match[1]) : NaN;
}

function todayFromTimestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError("EOW draft creation time must be a valid timestamp.");
  return date.toISOString().slice(0, 10);
}

/**
 * Check the official EOW public question baseline. Unlike CE, the EOW source
 * question records do not use per-question active/status flags; the audited
 * source selector accepts each question with an ID and non-empty wording.
 */
export function validateEOWQuestionBank(bank) {
  if (!isObject(bank)) throw new TypeError("EOW question bank must be an object.");
  if (bank.schema_version !== EOW_BANK_VERSION) throw new Error("Unsupported EOW question-bank version.");
  if (bank.form_reference !== "Form 001 EOW Rev.2 / 12-2026") {
    throw new Error("EOW bank must reference Form 001 Rev.2 / 12-2026.");
  }
  if (bank.auditor_guidance_in_public_bank !== false) {
    throw new Error("EOW public bank must not contain Auditor Guidance.");
  }
  if (!Array.isArray(bank.sections) || bank.sections.length !== 9 || bank.section_count !== 9) {
    throw new Error("EOW bank must contain exactly nine sections.");
  }

  const allIds = new Set();
  const distribution = { "Knowledge Check": 0, "Scenario-Based": 0 };
  let total = 0;
  for (let index = 0; index < bank.sections.length; index += 1) {
    const section = bank.sections[index];
    const expectedNumber = index + 1;
    if (section.section_number !== expectedNumber || typeof section.section_id !== "string" ||
        !section.section_id.trim() || typeof section.title !== "string" ||
        !Array.isArray(section.questions) || section.questions.length !== SECTION_COUNTS[index]) {
      throw new Error(`EOW section ${expectedNumber} does not match the approved section structure.`);
    }
    if (section.question_count !== undefined && section.question_count !== SECTION_COUNTS[index]) {
      throw new Error(`EOW section ${expectedNumber} question_count does not match its source records.`);
    }

    for (const question of section.questions) {
      if (!isObject(question) || typeof question.id !== "string" ||
          !question.id.startsWith(`${section.section_id}.`) ||
          typeof question.question !== "string" || !question.question.trim()) {
        throw new Error(`EOW section ${expectedNumber} contains an invalid question record.`);
      }
      if (allIds.has(question.id)) throw new Error(`Duplicate EOW question ID: ${question.id}`);
      allIds.add(question.id);
      if (!Object.prototype.hasOwnProperty.call(distribution, question.type)) {
        throw new Error(`EOW question ${question.id} has an unsupported question type.`);
      }
      for (const field of Object.keys(question)) {
        if (GUIDANCE_ONLY_FIELDS.has(field)) {
          throw new Error(`Public EOW question ${question.id} contains private Guidance field ${field}.`);
        }
      }
      distribution[question.type] += 1;
      total += 1;
    }
  }

  if (total !== 662 || bank.total_question_count !== 662 || allIds.size !== 662) {
    throw new Error("EOW bank baseline must contain 662 unique question records.");
  }
  if (distribution["Knowledge Check"] !== 331 || distribution["Scenario-Based"] !== 331) {
    throw new Error("EOW question distribution must remain 331 Knowledge Check / 331 Scenario-Based.");
  }

  return Object.freeze({
    version: bank.schema_version,
    formReference: bank.form_reference,
    sectionCount: bank.sections.length,
    questionCount: total,
    questionTypeCounts: Object.freeze({ ...distribution })
  });
}

export function getEOWQuestionDisplayType(question) {
  return normalizeQuestionType(question?.type) === "knowledge_check"
    ? "Knowledge Check"
    : "Scenario-Based";
}

export function createEOWAdapter({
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
  const bankStats = validateEOWQuestionBank(questionBank);
  if (typeof random !== "function") throw new TypeError("random must be a function.");
  if (typeof idFactory !== "function") throw new TypeError("idFactory must be a function.");
  const sections = questionBank.sections;
  const sectionByNumber = new Map(sections.map(section => [section.section_number, section]));

  function eligibleQuestions(sectionNumber, rank) {
    const section = sectionByNumber.get(sectionNumber);
    if (!section) throw new Error(`Unknown EOW section: ${sectionNumber}`);
    const base = section.questions.filter(question =>
      question.id && typeof question.question === "string" && question.question.trim()
    );
    if (sectionNumber < 8) return base;
    const range = RANK_RANGES[rank];
    if (!range) throw new Error(`Unsupported EOW rank: ${String(rank)}`);
    return base.filter(question => {
      const sequence = questionSequence(question.id);
      return sequence >= range[0] && sequence <= range[1];
    });
  }

  function chooseQuestion(sectionNumber, rank, excludeId = "") {
    const eligible = eligibleQuestions(sectionNumber, rank).filter(question => question.id !== excludeId);
    if (!eligible.length) throw new Error(`No eligible EOW replacement in section ${sectionNumber} for ${rank}.`);
    const sample = random();
    if (typeof sample !== "number" || sample < 0 || sample >= 1) {
      throw new RangeError("random() must return a number in the range [0, 1).");
    }
    return eligible[Math.floor(sample * eligible.length)];
  }

  async function validateRecord(record) {
    if (!isObject(record)) throw new TypeError("EOW interview record must be an object.");
    if (record.module !== EOW_MODULE_ID) throw new Error("EOW interview record has an invalid module ID.");
    if (!PROFILE_BY_ID.has(record.profileId)) throw new Error("EOW interview record has an unknown profile ID.");
    if (record.formRevision !== EOW_FORM_REVISION) throw new Error("EOW interview record has an unsupported form revision.");
    if (!["Draft", "Completed"].includes(record.status)) throw new Error("EOW interview status must be Draft or Completed.");
    if (typeof record.id !== "string" || !record.id.trim()) throw new Error("EOW interview record ID is required.");
    if (!isTimestamp(record.createdAt) || !isTimestamp(record.updatedAt)) {
      throw new Error("EOW interview timestamps must be ISO-8601 UTC timestamps.");
    }

    if (!isObject(record.candidate) || !EOW_RANKS.includes(record.candidate.rank)) {
      throw new Error("EOW candidate rank must be Second, Third or Fourth Engineer.");
    }
    for (const field of ["date", "name", "idNumber", "vessel"]) {
      requireString(record.candidate[field], `candidate.${field}`);
    }
    if (!isDate(record.candidate.date)) throw new Error("EOW interview date must be a valid YYYY-MM-DD date.");
    if (record.status === "Completed" && !record.candidate.name.trim()) {
      throw new Error("Candidate name is required before an EOW interview can be completed.");
    }

    if (!Array.isArray(record.contracts) || record.contracts.length !== 3) {
      throw new Error("EOW record must retain exactly three previous-contract rows.");
    }
    for (const [index, contract] of record.contracts.entries()) {
      if (!isObject(contract)) throw new Error(`EOW contract row ${index + 1} is invalid.`);
      for (const field of ["company", "vessel", "rankPeriod"]) {
        requireString(contract[field], `contracts[${index}].${field}`);
      }
    }

    if (!Array.isArray(record.experience) || record.experience.length !== 6) {
      throw new Error("EOW record must retain exactly six experience-assessment fields.");
    }
    for (const [index, value] of record.experience.entries()) {
      requireString(value, `experience[${index}]`);
    }

    if (!Array.isArray(record.questions) || record.questions.length !== 9) {
      throw new Error("EOW interview must contain exactly one question from each of nine sections.");
    }
    const seenSections = new Set();
    for (const snapshot of record.questions) {
      if (!isObject(snapshot) || !Number.isInteger(snapshot.section_number)) {
        throw new Error("EOW question snapshot is invalid.");
      }
      const section = sectionByNumber.get(snapshot.section_number);
      if (!section || seenSections.has(snapshot.section_number)) {
        throw new Error("EOW interview must contain one snapshot for each unique section.");
      }
      seenSections.add(snapshot.section_number);
      const question = eligibleQuestions(snapshot.section_number, record.candidate.rank)
        .find(item => item.id === snapshot.question_id);
      if (!question) {
        throw new Error(`EOW question ${snapshot.question_id} is not eligible for ${record.candidate.rank} in section ${snapshot.section_number}.`);
      }
      if (snapshot.section_id !== section.section_id ||
          snapshot.section_title !== section.title ||
          snapshot.question_text !== question.question ||
          snapshot.question_type !== normalizeQuestionType(question.type)) {
        throw new Error(`EOW question snapshot does not match source bank for ${snapshot.question_id}.`);
      }
      requireString(snapshot.comment, `question ${snapshot.question_id} comment`);
      requireString(snapshot.evaluation, `question ${snapshot.question_id} evaluation`);
      requireString(snapshot.grade, `question ${snapshot.question_id} grade`);
      if (!EOW_GRADES.includes(snapshot.evaluation) || !EOW_GRADES.includes(snapshot.grade)) {
        throw new Error(`EOW question ${snapshot.question_id} contains an unsupported evaluation.`);
      }
    }

    if (!isObject(record.conclusion)) throw new Error("EOW conclusion is required.");
    requireString(record.conclusion.acceptable, "conclusion.acceptable");
    if (!["", "YES", "NO"].includes(record.conclusion.acceptable)) {
      throw new Error("EOW conclusion must be YES, NO or empty.");
    }
    requireString(record.remarks, "remarks");
    if (!isObject(record.interviewDetails)) throw new Error("EOW interview details are required.");
    if (!INTERVIEW_METHODS.has(record.interviewDetails.officeMode)) {
      throw new Error("EOW interview method must be Face to Face, Web Camera or Telephone.");
    }
    if (!PURPOSES.has(record.interviewDetails.purpose)) {
      throw new Error("EOW purpose must be Newcomer or Promotion.");
    }
    for (const field of ["completedByName", "completedByPosition", "completedByDate"]) {
      requireString(record.interviewDetails[field], `interviewDetails.${field}`);
    }
    if (record.interviewDetails.completedByDate && !isDate(record.interviewDetails.completedByDate)) {
      throw new Error("EOW completed-by date must be a valid YYYY-MM-DD date.");
    }
    if (record.archivedAt != null && !isTimestamp(record.archivedAt)) {
      throw new Error("EOW archivedAt must be null or an ISO-8601 UTC timestamp.");
    }
    return true;
  }

  return Object.freeze({
    moduleId: EOW_MODULE_ID,
    label: "Engine Watchkeeping",
    department: "Engine Department",
    sourceRevision: "Form 001 EOW Rev.2 / 12-2026",
    bankVersion: EOW_BANK_VERSION,
    bankStats,
    profiles: EOW_PROFILES,

    resolvePurpose({ profile, purpose }) {
      return canonicalPurpose(profile, purpose);
    },

    eligibleQuestions(sectionNumber, rank) {
      return eligibleQuestions(sectionNumber, rank).map(question => clone(question));
    },

    async createDraft({ profile, purpose, initialData = {}, now }) {
      const resolvedPurpose = canonicalPurpose(profile, purpose);
      if (!isObject(initialData)) throw new TypeError("EOW initialData must be an object.");
      if (!isTimestamp(now)) throw new TypeError("EOW draft creation time must be an ISO-8601 UTC timestamp.");

      const selected = sections.map(section =>
        makeQuestionSnapshot(section, chooseQuestion(section.section_number, profile.rank))
      );
      const record = {
        ...clone(initialData),
        id: idFactory(),
        module: EOW_MODULE_ID,
        profileId: profile.id,
        formRevision: EOW_FORM_REVISION,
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
        experience: Array.isArray(initialData.experience)
          ? clone(initialData.experience)
          : Array.from({ length: 6 }, () => ""),
        questions: selected,
        conclusion: isObject(initialData.conclusion)
          ? { acceptable: typeof initialData.conclusion.acceptable === "string" ? initialData.conclusion.acceptable : "" }
          : { acceptable: "" },
        remarks: typeof initialData.remarks === "string" ? initialData.remarks : "",
        interviewDetails: {
          officeMode: "Face to Face",
          purpose: resolvedPurpose,
          completedByName: "",
          completedByPosition: "",
          completedByDate: todayFromTimestamp(now),
          ...(isObject(initialData.interviewDetails) ? clone(initialData.interviewDetails) : {}),
          purpose: resolvedPurpose
        }
      };
      await validateRecord(record);
      return record;
    },

    async replaceQuestion(record, sectionNumber, questionId = "") {
      await validateRecord(record);
      const sectionIndex = record.questions.findIndex(item => item.section_number === sectionNumber);
      if (sectionIndex < 0) throw new Error(`EOW interview has no section ${sectionNumber}.`);
      const current = record.questions[sectionIndex];
      const question = questionId
        ? eligibleQuestions(sectionNumber, record.candidate.rank).find(item => item.id === questionId)
        : chooseQuestion(sectionNumber, record.candidate.rank, current.question_id);
      if (!question) {
        throw new Error(`Question ${questionId} is not eligible in EOW section ${sectionNumber} for ${record.candidate.rank}.`);
      }
      if (question.id === current.question_id) return clone(record);
      const next = clone(record);
      next.questions[sectionIndex] = makeQuestionSnapshot(sectionByNumber.get(sectionNumber), question);
      await validateRecord(next);
      return next;
    },

    async changeRank(record, nextRank) {
      await validateRecord(record);
      if (!EOW_RANKS.includes(nextRank)) throw new Error(`Unsupported EOW rank: ${String(nextRank)}`);
      const next = clone(record);
      next.candidate.rank = nextRank;
      for (const sectionNumber of [8, 9]) {
        const index = next.questions.findIndex(item => item.section_number === sectionNumber);
        const selected = next.questions[index];
        const stillEligible = eligibleQuestions(sectionNumber, nextRank)
          .some(question => question.id === selected.question_id);
        if (!stillEligible) {
          const replacement = chooseQuestion(sectionNumber, nextRank, selected.question_id);
          next.questions[index] = makeQuestionSnapshot(sectionByNumber.get(sectionNumber), replacement);
        }
      }
      await validateRecord(next);
      return next;
    },

    async validateRecord(record) {
      return validateRecord(record);
    },

    async renderReport(record, { targetWindow = null, interviewerProfile = {} } = {}) {
      await validateRecord(record);
      if (typeof reportRenderer === "function") {
        return reportRenderer(record, interviewerProfile, targetWindow);
      }
      const { openEowReport } = await import("../../eow-report.js");
      return openEowReport(record, interviewerProfile, targetWindow);
    },

    async projectRegisterEntry(record) {
      await validateRecord(record);
      const name = record.interviewDetails.completedByName.trim();
      const position = record.interviewDetails.completedByPosition.trim();
      return Object.freeze({
        id: record.id,
        moduleId: EOW_MODULE_ID,
        profileId: record.profileId,
        rankLabel: record.candidate.rank,
        purposeLabel: record.interviewDetails.purpose,
        candidateDisplayName: record.candidate.name.trim() || "Unnamed candidate",
        interviewDate: record.candidate.date,
        updatedAt: record.updatedAt,
        status: record.status,
        interviewerLabel: [name, position].filter(Boolean).join(" — "),
        archivedAt: record.archivedAt || ""
      });
    }
  });
}
