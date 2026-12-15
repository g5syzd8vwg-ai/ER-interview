/**
 * Read-only migration preview for the legacy ER Vault and MST RC20 Vault.
 * Inputs must already be decrypted by their original Vault after unlock.
 * This module performs no writes and never deletes or modifies legacy sources.
 */
const ER_MODULES = new Set(["CE", "EOW"]);
const MST_INTERVIEW_PREFIX = "interview:";

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function clone(value) { return structuredClone(value); }
function cleanString(value) { return typeof value === "string" ? value.trim() : ""; }
function getAdapter(registry, moduleId) {
  const adapter = registry?.get?.(moduleId);
  if (!adapter || typeof adapter.validateRecord !== "function") {
    throw new Error("Migration target adapter is missing for module " + moduleId + ".");
  }
  return adapter;
}

function normalizeERRecord(record, moduleId) {
  const next = clone(record);
  if (next.module !== moduleId) throw new Error("ER Vault record module metadata does not match its payload.");
  if (moduleId === "CE") {
    const purposeByProfile = {
      CE_INITIAL: "Newcomer",
      "2E_INITIAL": "Newcomer",
      "2E_PROMOTION": "Promotion",
      CE_PROMOTION: "Promotion"
    };
    const expectedPurpose = purposeByProfile[next.profileId];
    if (!expectedPurpose) throw new Error("Legacy CE record has an unknown approved profile.");
    const legacyPurpose = cleanString(next.purpose);
    if (legacyPurpose && legacyPurpose !== expectedPurpose &&
        !legacyPurpose.includes("Initial Interview") &&
        !legacyPurpose.startsWith("Promotion to ")) {
      throw new Error("Legacy CE purpose does not match the selected profile.");
    }
    next.purpose = expectedPurpose;
    next.formRevision = "Rev.2 / Dec.2026";
  } else {
    const purpose = cleanString(next.interviewDetails?.purpose);
    if (!["Newcomer", "Promotion"].includes(purpose)) {
      throw new Error("Legacy EOW record has no recognized Form 001 interview purpose.");
    }
    next.formRevision = "Rev.2 / 12-2026";
  }
  if (next.archivedAt === undefined) next.archivedAt = null;
  return next;
}

function normalizeMSTRecord(record, legacyBank, adapter) {
  const next = clone(record);
  if (next.module && next.module !== "MST") throw new Error("Legacy MST interview has an unexpected module ID.");
  if (next.profileId && next.profileId !== "MST_RANK_SELECTION") {
    throw new Error("Legacy MST interview has an unexpected rank-selection profile.");
  }
  const originalRank = cleanString(next.candidate?.rank);
  const purpose = cleanString(next.purpose).toLowerCase();
  if ((originalRank === "Chief officer" || originalRank === "Chief Officer") && purpose === "promotion") {
    next.candidate.rank = "Chief Officer";
  } else if (originalRank === "promotion for Chief officer" && purpose === "promotion") {
    next.candidate.rank = "Chief Officer";
    next.legacySourceRank = originalRank;
  } else if (originalRank === "Master" && purpose === "newcomer") {
    next.candidate.rank = "Master";
  } else {
    throw new Error("Legacy MST purpose must be Newcomer or Promotion and the rank/purpose combination must be approved; no rank or purpose was inferred.");
  }
  if (!isObject(next.candidate)) throw new Error("Legacy MST candidate details are missing.");
  const legacySnapshots = {};
  if (isObject(next.sections)) {
    for (let formNo = 1; formNo <= 15; formNo += 1) {
      const selected = next.sections[String(formNo)];
      if (!isObject(selected) || typeof selected.questionId !== "string" ||
          typeof selected.questionText !== "string" || !selected.questionText.trim()) {
        throw new Error("Legacy MST Form 001 item " + formNo + " has no complete question snapshot.");
      }
      const current = typeof adapter?.approvedQuestionsForForm === "function"
        ? adapter.approvedQuestionsForForm(formNo).find(question =>
            question.id === selected.questionId &&
            question.text === selected.questionText &&
            question.revision === selected.questionRevision)
        : null;
      if (current) continue;
      const candidates = [
        ...(Array.isArray(legacyBank?.questions) ? legacyBank.questions : []),
        ...(Array.isArray(legacyBank?.revisions?.[selected.questionId]) ? legacyBank.revisions[selected.questionId] : [])
      ];
      const historical = candidates.find(question =>
        question?.id === selected.questionId &&
        question?.approved === true &&
        question?.text === selected.questionText &&
        Number(question?.revision || 1) === Number(selected.questionRevision || 1)
      );
      if (!historical) {
        throw new Error("Legacy MST Form 001 item " + formNo +
          " cannot be matched to the current approved bank or the retained legacy Bank. The interview requires manual review.");
      }
      legacySnapshots[String(formNo)] = Object.freeze({
        source: "legacy-bank",
        approved: true,
        id: historical.id,
        text: historical.text,
        revision: Number(historical.revision || 1)
      });
    }
  }
  if (Object.keys(legacySnapshots).length) next.legacyQuestionSnapshots = legacySnapshots;
  next.module = "MST";
  next.profileId = "MST_RANK_SELECTION";
  next.formRevision = "Rev.2 / 11-2026";
  if (next.archivedAt === undefined) next.archivedAt = null;
  return next;
}

async function previewItems(records, { registry, targetRecords = [], source, legacyMSTBank = null }) {
  if (!Array.isArray(records)) throw new TypeError("Migration records must be an array.");
  const targetIds = new Set(targetRecords.map(record => record?.id).filter(Boolean));
  const seenSourceIds = new Set();
  const items = [];

  for (const sourceRecord of records) {
    const { sourceKey, moduleId, record } = sourceRecord ?? {};
    const sourceId = record?.id;
    const item = {
      source,
      sourceKey: typeof sourceKey === "string" ? sourceKey : "",
      sourceId: typeof sourceId === "string" ? sourceId : "",
      moduleId: typeof moduleId === "string" ? moduleId : record?.module ?? "",
      candidateDisplayName: cleanString(record?.candidate?.name) || "Unnamed candidate",
      interviewDate: cleanString(record?.candidate?.date),
      legacyStatus: cleanString(record?.status),
      questionCount: Array.isArray(record?.questions)
        ? record.questions.length
        : isObject(record?.sections) ? Object.keys(record.sections).length : 0,
      status: "needs_review",
      reasons: [],
      availableResolutions: ["cancel"],
      preparedRecord: null
    };

    if (!isObject(record)) {
      item.reasons.push("Source payload is not an object.");
      items.push(item);
      continue;
    }
    if (!item.sourceId || !item.sourceKey) {
      item.reasons.push("Legacy record key or record ID is missing.");
      items.push(item);
      continue;
    }
    if (seenSourceIds.has(item.sourceId)) {
      item.reasons.push("Duplicate interview ID in the legacy source.");
      items.push(item);
      continue;
    }
    seenSourceIds.add(item.sourceId);

    if (source === "ER" && (!ER_MODULES.has(moduleId) || record.module !== moduleId)) {
      item.reasons.push("Legacy ER source must contain a matching CE or EOW module.");
      items.push(item);
      continue;
    }
    if (source === "MST" && moduleId !== "MST") {
      item.reasons.push("Legacy MST source contains a non-MST interview.");
      items.push(item);
      continue;
    }

    try {
      const normalized = source === "ER"
        ? normalizeERRecord(record, moduleId)
        : normalizeMSTRecord(record, legacyMSTBank, getAdapter(registry, moduleId));
      const adapter = getAdapter(registry, moduleId);
      await adapter.validateRecord(normalized);
      item.preparedRecord = normalized;
      item.status = targetIds.has(item.sourceId) ? "conflict" : "ready";
      item.availableResolutions = targetIds.has(item.sourceId)
        ? ["replace_existing", "import_as_copy", "cancel"]
        : ["import", "cancel"];
      item.reasons = [];
    } catch (error) {
      item.reasons.push(error instanceof Error ? error.message : "Legacy record validation failed.");
    }
    items.push(item);
  }
  return items;
}

/**
 * Preview decrypted CE/EOW records from the existing ER Vault.
 * legacyObjects must come from the original storage.openObject() after unlock.
 */
export async function previewERMigration({ legacyObjects, registry, targetRecords = [] } = {}) {
  if (!Array.isArray(legacyObjects)) {
    throw new TypeError("legacyObjects must be an array of already-decrypted ER records.");
  }
  for (const entry of legacyObjects) {
    if (!isObject(entry) || entry.schemaVersion !== 1 ||
        typeof entry.id !== "string" || !entry.id.startsWith("interview:")) {
      throw new Error("ER source entry must be an already-decrypted interview record from schema version 1.");
    }
    const payloadId = entry.record?.id;
    if (typeof payloadId !== "string" ||
        (entry.id !== payloadId && entry.id !== "interview:" + payloadId)) {
      throw new Error("ER source key does not match the decrypted interview ID.");
    }
  }
  const records = legacyObjects.map(entry => ({
    sourceKey: entry.id,
    moduleId: entry.module,
    record: entry.record
  }));
  const items = await previewItems(records, { registry, targetRecords, source: "ER" });
  return summarize("ER", items, []);
}

/**
 * Preview a decrypted MST RC20 Vault snapshot or decrypted encrypted backup.
 * All non-interview keys (Question Bank, revisions, private Guidance, settings)
 * are returned separately so they cannot be silently discarded.
 */
export async function previewMSTMigration({ snapshot, registry, targetRecords = [] } = {}) {
  if (!isObject(snapshot) || snapshot.schemaVersion !== 1 || !isObject(snapshot.entries)) {
    throw new Error("MST source must be a decrypted RC20 Vault snapshot, schemaVersion 1.");
  }
  const records = [];
  const auxiliary = {};
  for (const [key, value] of Object.entries(snapshot.entries)) {
    if (["__proto__", "constructor", "prototype"].includes(key)) {
      throw new Error("MST snapshot contains an unsafe record key.");
    }
    if (key.startsWith(MST_INTERVIEW_PREFIX)) {
      if (!isObject(value) || key !== "interview:" + (value.id ?? "")) {
        throw new Error("MST interview key/ID mismatch: " + key + ".");
      }
      records.push({ sourceKey: key, moduleId: "MST", record: value });
    } else if (key === "bank" || key === "settings") {
      auxiliary[key] = clone(value);
    } else {
      throw new Error("MST snapshot contains an unsupported top-level key: " + key + ".");
    }
  }
  const items = await previewItems(records, {
    registry,
    targetRecords,
    source: "MST",
    legacyMSTBank: auxiliary.bank || null
  });
  return summarize("MST", items, Object.keys(auxiliary), auxiliary);
}

function summarize(source, items, auxiliaryKeys, auxiliary = {}) {
  const counts = {
    total: items.length,
    ready: items.filter(item => item.status === "ready").length,
    conflicts: items.filter(item => item.status === "conflict").length,
    needsReview: items.filter(item => item.status === "needs_review").length
  };
  return Object.freeze({
    source,
    readOnly: true,
    sourceMutationPerformed: false,
    targetWritePerformed: false,
    sourceDeletionPerformed: false,
    counts: Object.freeze(counts),
    auxiliaryKeys: Object.freeze([...auxiliaryKeys]),
    auxiliary,
    items: Object.freeze(items)
  });
}
