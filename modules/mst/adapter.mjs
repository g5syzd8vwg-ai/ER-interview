/**
 * Master / Chief Officer (MST) module adapter.
 *
 * Frozen source baseline: Master Interview PWA RC20, Form 001 MST
 * Rev.2 / 11-2026, and MST Question Bank Audit 2026-11-10.
 * One module and one rank-selection profile; rank and purpose remain separate.
 */

export const MST_MODULE_ID = "MST";
export const MST_FORM_REVISION = "Rev.2 / 11-2026";
export const MST_BANK_REVISION = "Question Bank R2 / 2026-11-10 — IMSBC Supplement";
export const MST_GRADES = Object.freeze([
  "",
  "Excellent",
  "Very Good",
  "Good",
  "Satisfactory",
  "Below Satisfactory"
]);
export const MST_RANKS = Object.freeze(["Master", "Chief Officer"]);
export const MST_PURPOSES = Object.freeze(["Newcomer", "Promotion"]);
export const MST_METHODS = Object.freeze(["", "office", "camera", "telephone"]);

export const MST_PROFILES = Object.freeze([
  Object.freeze({
    id: "MST_RANK_SELECTION",
    label: "Master / Chief Officer",
    rankOptions: MST_RANKS,
    purposes: MST_PURPOSES
  })
]);

export const MST_FORM_SECTIONS = Object.freeze([
  Object.freeze({ formNo: 1, bankSection: 1, title: "Mandatory Rules, Regulations, Conventions, Codes, Guidelines and Standards" }),
  Object.freeze({ formNo: 2, bankSection: 2, title: "Safety Culture & HSSE Excellence, Risk Management" }),
  Object.freeze({ formNo: 3, bankSection: 3, title: "Reporting & Monitoring" }),
  Object.freeze({ formNo: 4, bankSection: 4, title: "Crew Management, Organization, Motivation & Teamwork" }),
  Object.freeze({ formNo: 5, bankSection: 5, title: "Permit-to-Work — Types, Procedures, Issuer/Receiver, LOTO" }),
  Object.freeze({ formNo: 6, bankSection: 6, title: "Safety Set — LSA / FFE" }),
  Object.freeze({ formNo: 7, bankSection: 7, title: "Emergency Response" }),
  Object.freeze({ formNo: 8, bankSection: 8, title: "Environment — MARPOL, Garbage, BWTS and Contingency Measures" }),
  Object.freeze({ formNo: 9, bankSection: 9, title: "Security — SSP, Security Awareness and Procedures" }),
  Object.freeze({ formNo: 10, bankSection: 11, title: "Bridge Procedures, BTM, Voyage Planning, COLREG, ARPA, ECDIS, UKC" }),
  Object.freeze({ formNo: 11, bankSection: 12, title: "Mooring & Anchoring" }),
  Object.freeze({ formNo: 12, bankSection: 13, title: "Ice Operations" }),
  Object.freeze({ formNo: 13, bankSection: 10, title: "Cargo Handling" }),
  Object.freeze({ formNo: 14, bankSection: 14, title: "Insurance and Claims Matters, P&I, H&M" }),
  Object.freeze({ formNo: 15, bankSection: 15, title: "Maintain Seaworthiness of the Ship" })
]);

export const MST_INITIAL_FIELDS = Object.freeze([
  "shipType", "tradingArea", "cargo", "mixedCrew", "english"
]);

export const MST_INSPECTION_AREAS = Object.freeze([
  "Paris MOU, Tokyo MOU, USCG",
  "Rightship, IDWAL",
  "ISM / ISPS / MLC audit",
  "Classification attendance",
  "Dry Dock experience",
  "Delivery of newbuilding",
  "Ice Navigation Experience",
  "Ballast Management / BWTS",
  "Anchorage Loading / STS",
  "Grain Loading / NCB Survey",
  "BLUCODE",
  "Self-pilotage",
  "Familiar with e-log"
]);

const PROFILE = MST_PROFILES[0];
const FORM_SECTION_BY_NO = new Map(MST_FORM_SECTIONS.map(section => [section.formNo, section]));

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requireString(value, label, { allowEmpty = true } = {}) {
  if (typeof value !== "string" || (!allowEmpty && !value.trim())) {
    throw new TypeError(`MST record: ${label} must be ${allowEmpty ? "a string" : "a non-empty string"}.`);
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

function canonicalPurpose(purpose) {
  if (purpose === "Newcomer" || purpose === "newcomer") return "newcomer";
  if (purpose === "Promotion" || purpose === "promotion") return "promotion";
  throw new Error("MST purpose must be Newcomer or Promotion.");
}

function validateRankPurpose(rank, purpose) {
  if (!MST_RANKS.includes(rank)) throw new Error("MST rank must be Master or Chief Officer.");
  if ((rank === "Master" && purpose !== "newcomer") ||
      (rank === "Chief Officer" && purpose !== "promotion")) {
    throw new Error("The approved Form 001 MST combinations are Master / Newcomer and Chief Officer / Promotion.");
  }
}

function todayFromTimestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new TypeError("MST draft creation time must be a valid timestamp.");
  return date.toISOString().slice(0, 10);
}

function makeQuestionSnapshot(question) {
  return {
    questionId: question.id,
    questionText: question.text,
    questionRevision: question.revision,
    comment: "",
    grade: ""
  };
}

/**
 * Validate source bank integrity and explicit section mapping. Inactive
 * approved questions remain selectable by manual action but are excluded from
 * random question selection.
 */
export function validateMSTQuestionBank(bank) {
  if (!isObject(bank)) throw new TypeError("MST question bank must be an object.");
  if (bank.schemaName !== "mst_interview_question_bank" || bank.schemaVersion !== 2) {
    throw new Error("Unsupported MST question-bank schema.");
  }
  if (bank.formRevision !== MST_FORM_REVISION || bank.bankRevision !== MST_BANK_REVISION) {
    throw new Error("MST bank must remain Form 001 Rev.2 / 11-2026, Question Bank R2.");
  }
  if (bank.status !== "owner_approved" || bank.targetActiveCount !== 609 ||
      bank.approvedCount !== 658 || bank.activeCount !== 609 || bank.inactiveCount !== 49) {
    throw new Error("MST question-bank counts must remain 658 approved / 609 active / 49 inactive.");
  }
  if (!Array.isArray(bank.sectionMapping) || bank.sectionMapping.length !== 15 ||
      !Array.isArray(bank.questions) || bank.questions.length !== 658) {
    throw new Error("MST bank must contain the approved 15-section mapping and 658 records.");
  }

  for (let index = 0; index < MST_FORM_SECTIONS.length; index += 1) {
    const expected = MST_FORM_SECTIONS[index];
    const actual = bank.sectionMapping[index];
    if (!actual || actual.formNo !== expected.formNo ||
        actual.bankSection !== expected.bankSection || actual.title !== expected.title) {
      throw new Error(`MST Form 001 mapping mismatch at item ${expected.formNo}.`);
    }
  }

  const ids = new Set();
  let active = 0;
  let inactive = 0;
  const bySection = new Map();
  for (const question of bank.questions) {
    if (!isObject(question) || typeof question.id !== "string" ||
        !Number.isInteger(question.section) ||
        !question.id.startsWith(`${question.section}.`) ||
        typeof question.text !== "string" || !question.text.trim() ||
        question.approved !== true || !Number.isInteger(question.revision) || question.revision < 1) {
      throw new Error("MST bank contains an invalid or unapproved question record.");
    }
    if (ids.has(question.id)) throw new Error(`Duplicate MST question ID: ${question.id}`);
    ids.add(question.id);
    if (question.active === true) active += 1;
    else if (question.active === false) inactive += 1;
    else throw new Error(`MST question ${question.id} must declare an explicit active flag.`);
    bySection.set(question.section, (bySection.get(question.section) || 0) + 1);
  }
  if (active !== 609 || inactive !== 49 || ids.size !== 658) {
    throw new Error("MST question bank eligibility baseline is not 609 active / 49 inactive / 658 approved.");
  }
  if (bank.inactiveIds?.length !== 49 ||
      bank.questions.filter(question => !question.active).some(question => !bank.inactiveIds.includes(question.id))) {
    throw new Error("MST inactive ID register does not match the bank.");
  }
  if (bank.reservedIds && !isObject(bank.reservedIds)) {
    throw new Error("MST reserved ID register must be an object.");
  }
  const supplement = bank.imsbcSupplement;
  if (!isObject(supplement) || supplement.count !== 25 ||
      supplement.idRange !== "10.76–10.100" || supplement.status !== "approved_inactive" ||
      supplement.requiresCurrentCodeReviewBeforeActivation !== true) {
    throw new Error("MST IMSBC supplement must remain approved/inactive pending current-Code review.");
  }
  for (const id of ["10.76", "10.77", "10.78", "10.79", "10.80", "10.81", "10.82", "10.83", "10.84",
    "10.85", "10.86", "10.87", "10.88", "10.89", "10.90", "10.91", "10.92", "10.93", "10.94",
    "10.95", "10.96", "10.97", "10.98", "10.99", "10.100"]) {
    const question = bank.questions.find(item => item.id === id);
    if (!question || question.active !== false || question.section !== 10) {
      throw new Error(`MST IMSBC supplement record ${id} must remain inactive and approved.`);
    }
  }
  return Object.freeze({
    bankRevision: bank.bankRevision,
    formRevision: bank.formRevision,
    sectionCount: 15,
    questionCount: ids.size,
    approvedCount: ids.size,
    activeCount: active,
    inactiveCount: inactive,
    imsbcSupplementCount: supplement.count
  });
}

export function createMSTAdapter({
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
  const bankStats = validateMSTQuestionBank(questionBank);
  if (typeof random !== "function") throw new TypeError("random must be a function.");
  if (typeof idFactory !== "function") throw new TypeError("idFactory must be a function.");
  const questionsById = new Map(questionBank.questions.map(question => [question.id, question]));

  function questionsForForm(formNo) {
    const section = FORM_SECTION_BY_NO.get(formNo);
    if (!section) throw new Error(`Unknown MST Form 001 item: ${formNo}`);
    return questionBank.questions.filter(question =>
      question.approved === true && question.section === section.bankSection
    );
  }

  function activeQuestionsForForm(formNo) {
    return questionsForForm(formNo).filter(question => question.active === true);
  }

  function chooseQuestion(formNo, excludeId = "") {
    const eligible = activeQuestionsForForm(formNo).filter(question => question.id !== excludeId);
    if (!eligible.length) throw new Error(`No active approved MST question in Form 001 item ${formNo}.`);
    const sample = random();
    if (typeof sample !== "number" || sample < 0 || sample >= 1) {
      throw new RangeError("random() must return a number in the range [0, 1).");
    }
    return eligible[Math.floor(sample * eligible.length)];
  }

  async function validateRecord(record) {
    if (!isObject(record)) throw new TypeError("MST interview record must be an object.");
    if (record.module !== MST_MODULE_ID) throw new Error("MST record has an invalid module ID.");
    if (record.profileId !== PROFILE.id) throw new Error("MST record has an invalid rank-selection profile.");
    if (record.formRevision !== MST_FORM_REVISION || record.schemaVersion !== 1) {
      throw new Error("MST record has an unsupported Form 001/schema revision.");
    }
    if (!["Draft", "Completed"].includes(record.status)) throw new Error("MST status must be Draft or Completed.");
    if (typeof record.id !== "string" || !record.id.trim()) throw new Error("MST interview ID is required.");
    if (!isTimestamp(record.createdAt) || !isTimestamp(record.updatedAt)) {
      throw new Error("MST interview timestamps must be ISO-8601 UTC timestamps.");
    }
    if (!isObject(record.candidate)) throw new Error("MST candidate details are required.");
    for (const field of ["date", "rank", "name", "idNumber", "vessel"]) {
      requireString(record.candidate[field], `candidate.${field}`);
    }
    if (!isDate(record.candidate.date)) throw new Error("MST interview date must be a valid YYYY-MM-DD date.");
    if (record.status === "Completed" && !record.candidate.name.trim()) {
      throw new Error("Candidate name is required before an MST interview can be completed.");
    }

    const purpose = canonicalPurpose(record.purpose);
    validateRankPurpose(record.candidate.rank, purpose);
    if (!isObject(record.initial)) throw new Error("MST initial assessment is required.");
    for (const field of MST_INITIAL_FIELDS) requireString(record.initial[field], `initial.${field}`);
    if (!Array.isArray(record.contracts) || record.contracts.length !== 3) {
      throw new Error("MST record must retain exactly three previous-contract rows.");
    }
    for (const [index, contract] of record.contracts.entries()) {
      if (!isObject(contract)) throw new Error(`MST contract row ${index + 1} is invalid.`);
      for (const field of ["company", "vessel", "rankPeriod"]) {
        requireString(contract[field], `contracts[${index}].${field}`);
      }
    }
    if (!Array.isArray(record.inspections) || record.inspections.length !== 13) {
      throw new Error("MST record must retain all 13 inspection/experience rows.");
    }
    for (const [index, inspection] of record.inspections.entries()) {
      if (!isObject(inspection) || !["", "yes", "no"].includes(inspection.choice)) {
        throw new Error(`MST inspection row ${index + 1} has an unsupported choice.`);
      }
      requireString(inspection.comments, `inspections[${index}].comments`);
    }
    if (!isObject(record.sections) || Object.keys(record.sections).length !== 15) {
      throw new Error("MST interview must retain exactly 15 Form 001 questionnaire items.");
    }
    if (record.legacyQuestionSnapshots !== undefined && !isObject(record.legacyQuestionSnapshots)) {
      throw new Error("MST legacy question snapshot metadata must be an object.");
    }
    for (const formSection of MST_FORM_SECTIONS) {
      const formNo = String(formSection.formNo);
      const selected = record.sections[formNo];
      if (!isObject(selected)) throw new Error(`MST Form 001 item ${formSection.formNo} is missing.`);
      const question = questionsById.get(selected.questionId);
      const currentMatch = question && question.approved === true &&
        question.section === formSection.bankSection &&
        question.text === selected.questionText &&
        question.revision === selected.questionRevision;
      const legacySnapshot = record.legacyQuestionSnapshots?.[formNo];
      const legacyMatch = isObject(legacySnapshot) &&
        legacySnapshot.source === "legacy-bank" &&
        legacySnapshot.approved === true &&
        legacySnapshot.id === selected.questionId &&
        legacySnapshot.text === selected.questionText &&
        legacySnapshot.revision === selected.questionRevision;
      if (!currentMatch && !legacyMatch) {
        throw new Error(`MST question snapshot does not match an approved source record in the current bank or a verified retained legacy bank entry for item ${formSection.formNo}.`);
      }
      requireString(selected.comment, `sections[${formSection.formNo}].comment`);
      requireString(selected.grade, `sections[${formSection.formNo}].grade`);
      if (!MST_GRADES.includes(selected.grade)) {
        throw new Error(`MST question ${selected.questionId} contains an unsupported grade.`);
      }
    }
    if (record.legacyQuestionSnapshots) {
      for (const [formNo, snapshot] of Object.entries(record.legacyQuestionSnapshots)) {
        if (!MST_FORM_SECTIONS.some(section => String(section.formNo) === formNo) ||
            !isObject(snapshot) || snapshot.source !== "legacy-bank" ||
            snapshot.approved !== true || typeof snapshot.id !== "string" ||
            typeof snapshot.text !== "string" || !snapshot.text.trim() ||
            !Number.isInteger(snapshot.revision) || snapshot.revision < 1) {
          throw new Error("MST legacy question snapshot metadata is invalid for item " + formNo + ".");
        }
      }
    }
    if (!["", "yes", "no"].includes(record.acceptable)) {
      throw new Error("MST conclusion must be empty, yes or no.");
    }
    requireString(record.remarks, "remarks");
    if (!MST_METHODS.includes(record.method)) throw new Error("MST interview method must be office, camera or telephone.");
    if (!isObject(record.interviewer)) throw new Error("MST interviewer details are required.");
    for (const field of ["name", "position", "date"]) {
      requireString(record.interviewer[field], `interviewer.${field}`);
    }
    if (record.interviewer.date && !isDate(record.interviewer.date)) {
      throw new Error("MST interviewer date must be a valid YYYY-MM-DD date.");
    }
    if (record.archivedAt != null && !isTimestamp(record.archivedAt)) {
      throw new Error("MST archivedAt must be null or an ISO-8601 UTC timestamp.");
    }
    return true;
  }

  return Object.freeze({
    moduleId: MST_MODULE_ID,
    label: "Master / Chief Officer",
    department: "Deck Department",
    sourceRevision: `Form 001 MST _ ${MST_FORM_REVISION}`,
    bankRevision: MST_BANK_REVISION,
    bankStats,
    profiles: MST_PROFILES,
    formSections: MST_FORM_SECTIONS,

    resolvePurpose({ profile, purpose }) {
      if (!profile || profile.id !== PROFILE.id) throw new Error("Unknown MST profile.");
      return canonicalPurpose(purpose);
    },

    eligibleQuestions(formNo) {
      return activeQuestionsForForm(formNo).map(question => clone(question));
    },

    approvedQuestionsForForm(formNo) {
      return questionsForForm(formNo).map(question => clone(question));
    },

    async createDraft({ profile, purpose, initialData = {}, now }) {
      if (!profile || profile.id !== PROFILE.id) throw new Error("MST rank selection profile is required.");
      if (!isObject(initialData)) throw new TypeError("MST initialData must be an object.");
      if (!isTimestamp(now)) throw new TypeError("MST draft creation time must be an ISO-8601 UTC timestamp.");
      const resolvedPurpose = canonicalPurpose(purpose);
      const candidateInput = isObject(initialData.candidate) ? clone(initialData.candidate) : {};
      const rank = candidateInput.rank || initialData.rank || "Master";
      validateRankPurpose(rank, resolvedPurpose);

      const sections = {};
      for (const formSection of MST_FORM_SECTIONS) {
        sections[String(formSection.formNo)] = makeQuestionSnapshot(chooseQuestion(formSection.formNo));
      }
      const initialInput = isObject(initialData.initial) ? clone(initialData.initial) : {};
      const interviewerInput = isObject(initialData.interviewer) ? clone(initialData.interviewer) : {};
      const record = {
        id: idFactory(),
        module: MST_MODULE_ID,
        profileId: PROFILE.id,
        formRevision: MST_FORM_REVISION,
        schemaVersion: 1,
        status: "Draft",
        createdAt: now,
        updatedAt: now,
        archivedAt: null,
        candidate: {
          date: todayFromTimestamp(now),
          rank,
          name: "",
          idNumber: "",
          vessel: "",
          ...candidateInput,
          rank
        },
        contracts: Array.isArray(initialData.contracts)
          ? clone(initialData.contracts)
          : Array.from({ length: 3 }, () => ({ company: "", vessel: "", rankPeriod: "" })),
        initial: {
          shipType: "",
          tradingArea: "",
          cargo: "",
          mixedCrew: "",
          english: "",
          ...initialInput
        },
        inspections: Array.isArray(initialData.inspections)
          ? clone(initialData.inspections)
          : MST_INSPECTION_AREAS.map(() => ({ choice: "", comments: "" })),
        sections,
        acceptable: ["", "yes", "no"].includes(initialData.acceptable) ? initialData.acceptable : "",
        remarks: typeof initialData.remarks === "string" ? initialData.remarks : "",
        purpose: resolvedPurpose,
        method: MST_METHODS.includes(initialData.method) ? initialData.method : "",
        interviewer: {
          name: "Capt. Roman Fedorov",
          position: "HSEQ / Marine Superintendent",
          date: todayFromTimestamp(now),
          ...interviewerInput
        }
      };
      await validateRecord(record);
      return record;
    },

    async replaceQuestion(record, formNo, questionId = "") {
      await validateRecord(record);
      const key = String(formNo);
      const formSection = FORM_SECTION_BY_NO.get(formNo);
      if (!formSection || !record.sections[key]) throw new Error(`MST Form 001 item ${formNo} does not exist.`);
      const current = record.sections[key];
      const question = questionId
        ? questionsForForm(formNo).find(item => item.id === questionId)
        : chooseQuestion(formNo, current.questionId);
      if (!question) throw new Error(`Question ${questionId} is not approved in MST Form 001 item ${formNo}.`);
      if (question.id === current.questionId) return clone(record);
      const next = clone(record);
      next.sections[key] = makeQuestionSnapshot(question);
      if (next.legacyQuestionSnapshots) {
        delete next.legacyQuestionSnapshots[key];
        if (Object.keys(next.legacyQuestionSnapshots).length === 0) delete next.legacyQuestionSnapshots;
      }
      await validateRecord(next);
      return next;
    },

    async validateRecord(record) {
      return validateRecord(record);
    },

    async renderReport(record, options = {}) {
      await validateRecord(record);
      if (typeof reportRenderer === "function") {
        return reportRenderer(record, {
          includeAnnex: options.includeAnnex === true,
          signatureDataUrl: options.signatureDataUrl || null,
          targetWindow: options.targetWindow || null
        });
      }
      const { renderMSTReport } = await import("../../mst-report.mjs");
      return renderMSTReport(record, {
        includeAnnex: options.includeAnnex === true,
        signatureDataUrl: options.signatureDataUrl || null
      });
    },

    async projectRegisterEntry(record) {
      await validateRecord(record);
      return Object.freeze({
        id: record.id,
        moduleId: MST_MODULE_ID,
        profileId: record.profileId,
        rankLabel: record.candidate.rank,
        purposeLabel: record.purpose === "newcomer" ? "Newcomer" : "Promotion",
        candidateDisplayName: record.candidate.name.trim() || "Unnamed candidate",
        interviewDate: record.candidate.date,
        updatedAt: record.updatedAt,
        status: record.status,
        interviewerLabel: [record.interviewer.name.trim(), record.interviewer.position.trim()]
          .filter(Boolean).join(" — "),
        archivedAt: record.archivedAt || ""
      });
    }
  });
}
