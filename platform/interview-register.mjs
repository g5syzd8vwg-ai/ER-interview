/**
 * In-memory Interview Register projection and query helpers.
 * Input records must already be decrypted by the unlocked Vault repository.
 * This module never persists candidate metadata.
 */

const REQUIRED_FIELDS = Object.freeze([
  "id", "moduleId", "profileId", "rankLabel", "purposeLabel",
  "candidateDisplayName", "interviewDate", "updatedAt", "status"
]);
const VALID_STATUSES = new Set(["Draft", "Completed"]);
const VALID_ARCHIVE_FILTERS = new Set(["Active", "Archived", "All"]);

function isString(value) {
  return typeof value === "string";
}

function normalizeText(value) {
  return String(value ?? "").trim().replace(/\\s+/g, " ").toLocaleLowerCase();
}

function validIsoDate(value) {
  if (!isString(value) || !value) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value.slice(0, 10));
}

function validateProjection(entry, record) {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    throw new TypeError("Adapter returned an invalid register projection.");
  }
  for (const field of REQUIRED_FIELDS) {
    if (!(field in entry)) throw new TypeError(`Register projection is missing ${field}.`);
  }
  if (entry.id !== record.id || entry.moduleId !== record.module) {
    throw new Error("Register projection identity does not match its source record.");
  }
  if (!VALID_STATUSES.has(entry.status)) {
    throw new Error("Register projection has an unsupported status.");
  }
  if (!isString(entry.candidateDisplayName) || !isString(entry.rankLabel) ||
      !isString(entry.purposeLabel) || !isString(entry.profileId)) {
    throw new TypeError("Register projection contains invalid display fields.");
  }
  if (entry.interviewDate && !validIsoDate(entry.interviewDate)) {
    throw new TypeError("Register projection contains an invalid interview date.");
  }
  if (entry.updatedAt && !validIsoDate(entry.updatedAt)) {
    throw new TypeError("Register projection contains an invalid updatedAt value.");
  }
  if (entry.archivedAt && !validIsoDate(entry.archivedAt)) {
    throw new TypeError("Register projection contains an invalid archivedAt value.");
  }
  return Object.freeze({
    id: entry.id,
    moduleId: entry.moduleId,
    profileId: entry.profileId,
    rankLabel: entry.rankLabel,
    purposeLabel: entry.purposeLabel,
    candidateDisplayName: entry.candidateDisplayName,
    interviewDate: entry.interviewDate || "",
    updatedAt: entry.updatedAt || "",
    status: entry.status,
    interviewerLabel: isString(entry.interviewerLabel) ? entry.interviewerLabel : "",
    archivedAt: entry.archivedAt || ""
  });
}

/**
 * Build an ephemeral display index from decrypted records.
 * A bad record is counted and represented without copying decrypted fields.
 */
export async function buildInterviewRegister(records, registry) {
  if (!Array.isArray(records)) throw new TypeError("Decrypted records must be an array.");
  if (!registry || typeof registry.get !== "function") throw new TypeError("A module registry is required.");

  const entries = [];
  let unavailableCount = 0;
  for (const record of records) {
    try {
      const adapter = registry.get(record?.module);
      if (!adapter || typeof adapter.projectRegisterEntry !== "function") {
        throw new Error("No register projection adapter is available.");
      }
      const projection = await adapter.projectRegisterEntry(record);
      entries.push(validateProjection(projection, record));
    } catch {
      unavailableCount += 1;
      entries.push(Object.freeze({
        id: isString(record?.id) ? record.id : "unavailable",
        moduleId: isString(record?.module) ? record.module : "UNKNOWN",
        unavailable: true,
        candidateDisplayName: "Unavailable record",
        rankLabel: "",
        purposeLabel: "",
        profileId: "",
        interviewDate: "",
        updatedAt: "",
        status: "Unavailable",
        interviewerLabel: "",
        archivedAt: ""
      }));
    }
  }
  return Object.freeze({ entries: Object.freeze(entries), indexedCount: entries.length - unavailableCount, unavailableCount });
}

/** Filter, sort and paginate the in-memory projection. */
export function queryInterviewRegister(entries, options = {}) {
  if (!Array.isArray(entries)) throw new TypeError("Register entries must be an array.");
  const {
    search = "",
    moduleId = "All",
    profileId = "All",
    purpose = "All",
    status = "All",
    archive = "Active",
    dateFrom = "",
    dateTo = "",
    page = 1,
    pageSize = 25
  } = options;

  if (!VALID_ARCHIVE_FILTERS.has(archive)) throw new Error("Invalid archive filter.");
  if (!Number.isInteger(page) || page < 1) throw new RangeError("Page must be a positive integer.");
  if (![25, 50, 100].includes(pageSize)) throw new RangeError("Page size must be 25, 50 or 100.");
  if (dateFrom && !/^\\d{4}-\\d{2}-\\d{2}$/.test(dateFrom)) throw new TypeError("dateFrom must be YYYY-MM-DD.");
  if (dateTo && !/^\\d{4}-\\d{2}-\\d{2}$/.test(dateTo)) throw new TypeError("dateTo must be YYYY-MM-DD.");
  if (dateFrom && dateTo && dateFrom > dateTo) throw new RangeError("dateFrom must not be after dateTo.");

  const term = normalizeText(search);
  const filtered = entries.filter(entry => {
    if (entry.unavailable) return false;
    const isArchived = Boolean(entry.archivedAt);
    if (archive === "Active" && isArchived) return false;
    if (archive === "Archived" && !isArchived) return false;
    if (moduleId !== "All" && entry.moduleId !== moduleId) return false;
    if (profileId !== "All" && entry.profileId !== profileId) return false;
    if (purpose !== "All" && entry.purposeLabel !== purpose) return false;
    if (status !== "All" && entry.status !== status) return false;
    const interviewDay = entry.interviewDate.slice(0, 10);
    if (dateFrom && (!interviewDay || interviewDay < dateFrom)) return false;
    if (dateTo && (!interviewDay || interviewDay > dateTo)) return false;
    if (term) {
      const haystack = normalizeText([
        entry.candidateDisplayName, entry.interviewerLabel, entry.moduleId,
        entry.rankLabel, entry.purposeLabel
      ].join(" "));
      if (!haystack.includes(term)) return false;
    }
    return true;
  });

  filtered.sort((a, b) =>
    (b.interviewDate || "").localeCompare(a.interviewDate || "") ||
    (b.updatedAt || "").localeCompare(a.updatedAt || "") ||
    a.id.localeCompare(b.id)
  );

  const total = filtered.length;
  const pageCount = Math.ceil(total / pageSize);
  const start = (page - 1) * pageSize;
  return Object.freeze({
    total,
    page,
    pageSize,
    pageCount,
    entries: Object.freeze(filtered.slice(start, start + pageSize))
  });
}
