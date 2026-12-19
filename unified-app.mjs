import { createUnifiedInterviewWorkspace } from "./platform/create-unified-interview-workspace.mjs";
import { downloadWordReport } from "./word-report.mjs";

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const GRADES = ["", "Excellent", "Very Good", "Good", "Satisfactory", "Below Satisfactory"];
const METHOD_EOW = ["Face to Face", "Web Camera", "Telephone"];
const METHOD_OOW = ["Office (Face to Face)", "Web Camera", "Telephone"];
const METHOD_MST = [
  { value: "", label: "Not selected" },
  { value: "office", label: "Office" },
  { value: "camera", label: "Web Camera" },
  { value: "telephone", label: "Telephone" }
];
const CE_EXPERIENCE = [
  "Ship Type Experience",
  "Trading Area Experience",
  "2 Stroke / 4 Stroke Experience",
  "Main Engine Experience",
  "Auxiliary Engine Experience"
];
const CE_INSPECTIONS = [
  "Paris MOU, Tokyo MOU, etc.",
  "USCG",
  "RightShip",
  "Classification attendance",
  "Dry Dock experience — specify shipyard / vessel age",
  "Delivery of newbuilding — specify shipyard",
  "Experience with multinational crew"
];
const EOW_EXPERIENCE = [
  ...CE_EXPERIENCE,
  "Spoken English by nominated assessor. Practical scenarios; specify details."
];
const MST_INITIAL = [
  ["shipType", "Ship Type Experience"],
  ["tradingArea", "Trading Area Experience"],
  ["cargo", "Cargo Experience"],
  ["mixedCrew", "Mixed Crew Experience"],
  ["english", "English Language"]
];
const MST_INSPECTIONS = [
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
];

const state = {
  banks: {},
  manifest: null,
  workspace: null,
  selectedModule: null,
  selectedProfile: null,
  activeRecord: null,
  activeAdapter: null,
  filters: { moduleId: "All", profileId: "All", purpose: "All", status: "All", archive: "Active", dateFrom: "", dateTo: "" },
  page: 1,
  pageSize: 25,
  saveTimer: null,
  saving: false,
  dirty: false,
  toastTimer: null,
  initialized: false,
  privateGuidance: {},
  privateGuidanceStatuses: null,
  mstSignatureDataUrl: null,
  legacySourceObjects: null,
  legacyMSTSnapshot: null,
  legacyPreview: null,
  legacySourceDigest: "",
  legacyUnsupportedCount: 0
};

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
}
function clone(value) { return structuredClone(value); }
function showToast(message, isError = false) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.classList.add("show");
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => toast.classList.remove("show"), 3200);
}
function setVaultMessage(message, isError = false) {
  $("#vault-message").textContent = message;
  $("#vault-message").style.color = isError ? "#a33d3d" : "";
}
function labelPurpose(value) {
  if (value === "newcomer") return "Newcomer";
  if (value === "promotion") return "Promotion";
  return value || "—";
}
function profileLabel(moduleId, profileId) {
  const profile = state.workspace.registry.get(moduleId)?.profiles.find(item => item.id === profileId);
  return profile?.label || profileId;
}
function formatDate(value) {
  if (!value) return "—";
  const match = String(value).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : value;
}
function plural(count, one, many = one + "s") { return `${count} ${count === 1 ? one : many}`; }
function inputField(label, path, value, type = "text", readOnly = false, extraClass = "") {
  return `<label class="${extraClass}">${esc(label)}<input type="${type}" data-path="${esc(path)}" value="${esc(value)}" ${readOnly ? "disabled" : ""}></label>`;
}
function textareaField(label, path, value, readOnly = false, extraClass = "") {
  return `<label class="${extraClass}">${esc(label)}<textarea data-path="${esc(path)}" rows="3" ${readOnly ? "disabled" : ""}>${esc(value)}</textarea></label>`;
}
function normalizeOptions(options) {
  return options.map(option => typeof option === "string"
    ? { value: option, label: option || "Not selected" }
    : option);
}
function selectField(label, path, value, options, readOnly = false, extraClass = "") {
  const normalized = normalizeOptions(options);
  return `<label class="${extraClass}">${esc(label)}<select data-path="${esc(path)}" ${readOnly ? "disabled" : ""}>${normalized.map(option =>
    `<option value="${esc(option.value)}" ${String(option.value) === String(value ?? "") ? "selected" : ""}>${esc(option.label)}</option>`
  ).join("")}</select></label>`;
}
function section(title, content, note = "") {
  return `<section class="form-section"><h2>${esc(title)}</h2>${note ? `<p class="section-note">${esc(note)}</p>` : ""}${content}</section>`;
}
function setPath(target, path, value) {
  const parts = path.replace(/\[(\d+)\]/g, ".$1").split(".");
  let node = target;
  for (const part of parts.slice(0, -1)) {
    if (node == null || !(part in node)) throw new Error("Unknown form field: " + path);
    node = node[part];
  }
  const last = parts[parts.length - 1];
  if (!node || !(last in node)) throw new Error("Unknown form field: " + path);
  node[last] = value;
}
function getPath(target, path) {
  return path.replace(/\[(\d+)\]/g, ".$1").split(".").reduce((value, part) => value?.[part], target);
}
function readOnlyRecord(record) {
  // Source applications keep Completed interviews editable; only archive is read-only.
  return Boolean(record.archivedAt);
}

async function refreshPrivateGuidanceStatuses() {
  const statuses = await state.workspace.listPrivateGuidanceStatus();
  state.privateGuidanceStatuses = statuses;
  for (const status of statuses) {
    const element = $("#guidance-status-" + status.moduleId.toLowerCase());
    if (!element) continue;
    if (status.imported) {
      element.textContent =
        `Encrypted in Vault: ${status.count} records · ${status.reviewStatus}`;
      element.style.color = status.moduleId === "MST" ? "#8a6030" : "#3e6952";
    } else if (status.invalid) {
      element.textContent = "Stored private asset failed validation. Re-import the owner-held source package.";
      element.style.color = "#a33d3d";
    } else {
      element.textContent = "Not imported in this Vault.";
      element.style.color = "";
    }
  }
}
async function signatureFileToDataUrl(file) {
  if (!file || !["image/png", "image/jpeg"].includes(file.type)) {
    throw new Error("Use a PNG or JPG image for the interviewer signature.");
  }
  if (file.size > 3 * 1024 * 1024) throw new Error("Signature image must be 3 MB or smaller.");
  if (typeof createImageBitmap !== "function") throw new Error("This browser cannot process the signature image.");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1200 / bitmap.width, 360 / bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to process the signature image.");
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    if (dataUrl.length > 4_000_000) throw new Error("Processed signature exceeds the encrypted asset size limit.");
    return dataUrl;
  } finally {
    bitmap.close?.();
  }
}

function renderMSTSignaturePreview() {
  const preview = $("#mst-signature-preview");
  if (!preview) return;
  preview.replaceChildren();
  if (!state.mstSignatureDataUrl) {
    preview.textContent = "No signature saved in this Vault.";
    return;
  }
  const image = document.createElement("img");
  image.src = state.mstSignatureDataUrl;
  image.alt = "Saved interviewer signature";
  preview.append(image);
}

async function refreshMSTSignatureProfile() {
  try {
    const saved = await state.workspace.getMSTInterviewerSignature();
    state.mstSignatureDataUrl = saved?.dataUrl || null;
    $("#mst-signature-status").textContent = saved
      ? "Signature is encrypted in this Vault. Last saved: " + new Date(saved.updatedAt).toLocaleString()
      : "No signature saved. Reports will use the original form's unsigned state.";
    $("#mst-signature-status").style.color = "";
    renderMSTSignaturePreview();
  } catch (error) {
    state.mstSignatureDataUrl = null;
    renderMSTSignaturePreview();
    $("#mst-signature-status").textContent = "Stored signature could not be loaded: " + (error.message || String(error));
    $("#mst-signature-status").style.color = "#a33d3d";
  }
}

async function importPrivateGuidanceFile(moduleId, source) {
  const result = await state.workspace.importPrivateGuidance(moduleId, source);
  state.privateGuidance[moduleId] = await state.workspace.getPrivateGuidance(moduleId);
  state.privateGuidanceStatuses = null;
  const element = $("#guidance-status-" + moduleId.toLowerCase());
  element.textContent = `Encrypted in Vault: ${result.count} records · ${result.reviewStatus}`;
  element.style.color = moduleId === "MST" ? "#8a6030" : "#3e6952";
  $("#guidance-import-message").textContent =
    moduleId === "MST"
      ? "MST Guidance owner approval confirmed. Private interviewer reference only; grades and conclusions remain the responsibility of the human interviewer."
      : moduleId + " private Guidance validated and encrypted in the separate Vault asset store.";
  $("#guidance-import-message").style.color = "";
  if (state.activeRecord?.module === moduleId) {
    renderEditor(state.activeRecord, state.activeAdapter);
  }
  showToast(moduleId + " private Guidance encrypted in Vault.");
}
function guidanceValueMarkup(label, value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return `<div class="guidance-field"><strong>${esc(label)}</strong>${Object.entries(value).map(([key, item]) =>
      `<p><b>${esc(key.replaceAll("_", " "))}:</b> ${esc(item)}</p>`
    ).join("")}</div>`;
  }
  return `<div class="guidance-field"><strong>${esc(label)}</strong><p>${esc(value)}</p></div>`;
}
function privateGuidanceMarkup(record, questionId) {
  const index = state.privateGuidance[record.module];
  const entry = index?.get?.(questionId);
  if (!index) {
    return `<div class="guidance-unavailable" role="status">
      <strong>Private Auditor Guidance is not loaded for this module.</strong>
      <p>Open Auditor Guidance in the sidebar and import the owner-held private Guidance package into this browser's encrypted Vault. The Guidance content is not included in the public Question Bank.</p>
    </div>`;
  }
  if (!entry) {
    return `<div class="guidance-unavailable" role="status">
      <strong>No private Guidance entry matched this question.</strong>
      <p>Question ID: ${esc(questionId)}. Check that the imported Guidance package belongs to this module and the current approved Question Bank revision.</p>
    </div>`;
  }
  const fields = {
    CE: [
      ["Expected answer", entry.expected_answer],
      ["Acceptable alternatives", entry.acceptable_alternatives],
      ["Suggested follow-up", entry.suggested_follow_up],
      ["Critical red flags", entry.critical_red_flags],
      ["Key technical points", entry.key_technical_points],
      ["Evaluation guidance", entry.evaluation_guidance]
    ],
    EOW: [
      ["Expected answer", entry.expected_answer],
      ["Acceptable alternatives", entry.acceptable_alternatives],
      ["Suggested follow-up", entry.suggested_follow_up],
      ["Critical red flags", entry.critical_red_flags],
      ["Key technical points", entry.key_technical_points],
      ["Evaluation guidance", entry.evaluation_guidance]
    ],
    OOW: [
      ["Expected answer", entry.expected_answer],
      ["Key points to verify", entry.key_points_to_verify],
      ["Auditor hint", entry.auditor_hint],
      ["Follow-up question", entry.follow_up_question],
      ["Critical error / red flag", entry.critical_error_red_flag],
      ["Reference", entry.reference]
    ],
    MST: [
      ["Expected answer", entry.expectedAnswer],
      ["Acceptable alternatives", entry.acceptableAlternatives],
      ["Suggested follow-up", entry.suggestedFollowUp],
      ["Critical red flags", entry.criticalRedFlags]
    ]
  }[record.module] || [];
  const rankKey = String(record.candidate?.rank || "").toLowerCase().includes("fourth")
    ? "fourth_engineer"
    : String(record.candidate?.rank || "").toLowerCase().includes("third")
      ? "third_engineer"
      : String(record.candidate?.rank || "").toLowerCase().includes("second")
        ? "second_engineer"
        : "";
  const resolvedFields = fields.map(([label, value]) => {
    if (record.module === "EOW" && label === "Evaluation guidance" && rankKey && value?.[rankKey]) {
      return [label + " — " + rankKey.replaceAll("_", " "), value[rankKey]];
    }
    return [label, value];
  }).filter(([, value]) => value !== undefined && value !== null && value !== "");
  if (!resolvedFields.length) return "";
  const warning = record.module === "MST"
    ? '<div class="guidance-review-warning">OWNER APPROVED — PRIVATE INTERVIEWER REFERENCE. This Guidance is advisory only. The human interviewer must independently assess replies and determine all grades and conclusions. No automatic assessment is performed.</div>'
    : "";
  return `<details class="guidance-detail">
    <summary>Private Auditor Guidance — interviewer only</summary>
    ${warning}
    <div class="guidance-fields">${resolvedFields.map(([label, value]) => guidanceValueMarkup(label, value)).join("")}</div>
    <p class="small-help">Private Guidance is stored separately from this interview and is excluded from candidate records and official PDF reports.</p>
  </details>`;
}

async function loadSources() {
  const [manifestResponse, ce, eow, oow, mst] = await Promise.all([
    fetch("./platform/module-manifest.json"),
    fetch("./data/ce-question-bank.json"),
    fetch("./data/eow-question-bank.json"),
    fetch("./data/oow-question-bank.json"),
    fetch("./data/mst-question-bank.json")
  ]);
  if (![manifestResponse, ce, eow, oow, mst].every(response => response.ok)) {
    throw new Error("A module manifest or public Question Bank could not be loaded.");
  }
  [state.manifest, state.banks.CE, state.banks.EOW, state.banks.OOW, state.banks.MST] =
    await Promise.all([manifestResponse.json(), ce.json(), eow.json(), oow.json(), mst.json()]);
  state.workspace = createUnifiedInterviewWorkspace({ questionBanks: state.banks });
}

async function initialize() {
  let initStage = "loading module files";
  try {
    await loadSources();
    initStage = "checking encrypted Vault";
    const status = await state.workspace.getStatus();
    state.initialized = status.initialized;
    state.vaultAuthMode = status.authMode || "passphrase";
    $("#vault-heading").textContent = status.initialized ? "Unlock your interview Vault" : "Create a new interview Vault";
    $("#vault-description").textContent = status.initialized
      ? `An encrypted Vault is already present in this browser. Stored interview records: ${status.recordCount}.`
      : "Set a strong passphrase of at least 12 characters. It cannot be recovered if lost.";
    $("#vault-submit").textContent = status.initialized ? "Unlock Vault" : "Create Encrypted Vault";
    const pinMode = !status.initialized || state.vaultAuthMode === "pin";
    const loginInput = $("#vault-passphrase");
    const loginLabel = $("#vault-credential-label");
    if (!loginInput || !loginLabel) throw new Error("Vault login controls are missing. Reload the page.");
    loginInput.inputMode = pinMode ? "numeric" : "text";
    loginInput.pattern = pinMode ? "[0-9]{4}" : ".{12,}";
    loginInput.maxLength = 256;
    loginInput.minLength = pinMode ? 4 : 12;
    loginInput.placeholder = pinMode ? "Enter 4-digit PIN" : "Enter 12-character passphrase";
    loginLabel.textContent = pinMode ? "Four-digit Vault PIN" : "Vault passphrase (at least 12 characters)";
    $("#vault-passphrase").autocomplete = status.initialized ? "current-password" : "new-password";
    $("#vault-restore-form").hidden = status.initialized;
  } catch (error) {
    console.error("Unified Interview Workspace initialization failed at:", initStage, error);
    $("#vault-heading").textContent = "Workspace initialization failed";
    $("#vault-description").textContent = initStage + ": " + (error?.stack || error.message || String(error));
    $("#vault-submit").disabled = true;
  }
}

async function showUnlockedWorkspace() {
  $("#vault-screen").hidden = true;
  $("#app-screen").hidden = false;
  $("#lock-button").hidden = false;
  $("#vault-state").textContent = "Vault unlocked";
  await refreshMSTSignatureProfile();
  await renderDashboard();
}
async function ensureWorkspaceReady() {
  // Initialization can fail transiently while Pages is publishing or while the
  // browser is fetching one of the module assets. Retry the complete source load
  // at the point of use rather than attempting to access a null workspace.
  if (!state.workspace ||
      typeof state.workspace.createVault !== "function" ||
      typeof state.workspace.unlockVault !== "function" ||
      typeof state.workspace.getStatus !== "function") {
    state.workspace = null;
    await loadSources();
  }
  if (!state.workspace ||
      typeof state.workspace.createVault !== "function" ||
      typeof state.workspace.unlockVault !== "function" ||
      typeof state.workspace.getStatus !== "function") {
    throw new Error("Workspace modules loaded, but the Vault controller was not created. Reload the page and check the module loading error.");
  }
  const status = await state.workspace.getStatus();
  state.initialized = Boolean(status.initialized);
  state.vaultAuthMode = status.authMode || "passphrase";
  const pinMode = !state.initialized || state.vaultAuthMode === "pin";
  const loginInput = $("#vault-passphrase");
  loginInput.inputMode = pinMode ? "numeric" : "text";
  loginInput.pattern = pinMode ? "[0-9]{4}" : ".{12,}";
  loginInput.minLength = pinMode ? 4 : 12;
  loginInput.placeholder = pinMode ? "Enter 4-digit PIN" : "Enter 12-character passphrase";
  $("#vault-credential-label").textContent = pinMode ? "Four-digit Vault PIN" : "Vault passphrase (at least 12 characters)";
  $("#vault-submit").textContent = state.initialized ? "Unlock Vault" : "Create Encrypted Vault";
  return status;
}

async function unlockWorkspace(passphrase) {
  await ensureWorkspaceReady();
  if (state.initialized) await state.workspace.unlockVault(passphrase);
  else {
    await state.workspace.createVault(passphrase);
    state.initialized = true;
    state.vaultAuthMode = /^[0-9]{4}$/.test(passphrase) ? "pin" : "passphrase";
  }
  $("#vault-passphrase").value = "";
  await showUnlockedWorkspace();
}
async function restoreWorkspaceBackup() {
  const file = $("#restore-file").files?.[0];
  if (!file) throw new Error("Select an encrypted Unified Vault backup file.");
  if (file.size > 100 * 1024 * 1024) throw new Error("Backup file exceeds the 100 MB safety limit.");
  const backupPassphrase = $("#restore-backup-passphrase").value;
  const vaultPassphrase = $("#restore-vault-passphrase").value;
  const source = await file.text();
  const result = await state.workspace.restoreBackup(source, backupPassphrase, vaultPassphrase);
  state.initialized = true;
  $("#restore-backup-passphrase").value = "";
  $("#restore-vault-passphrase").value = "";
  $("#vault-passphrase").value = "";
  showToast(`Vault restored and verified: ${result.recordCount} interview record(s).`);
  await showUnlockedWorkspace();
}

async function inspectLegacyERVault() {
  const originalPassphrase = $("#legacy-er-passphrase").value;
  $("#legacy-preview-message").textContent = "Checking for the existing Engine Department Vault…";
  $("#legacy-preview-message").style.color = "";
  $("#legacy-preview-results").hidden = true;
  clearLegacyMigrationMemory();
  const storage = await import("./storage.js");
  const exists = await storage.legacyVaultDatabaseExists();
  if (exists === null) {
    throw new Error("This browser does not support safe IndexedDB database discovery. The legacy database was not opened.");
  }
  if (!exists) throw new Error("No existing Engine Department Vault database was found in this browser.");
  const mode = await storage.vaultMode();
  let legacyKey;
  if (mode === "development") {
    legacyKey = await storage.unlockDevelopmentVault();
  } else if (mode === "production" || mode === "legacy") {
    if (!originalPassphrase) throw new Error("Enter the original ER Vault passphrase.");
    legacyKey = await storage.unlockVault(originalPassphrase);
  } else {
    throw new Error("The existing ER database has no recognized unlockable Vault metadata.");
  }
  const metadata = await storage.listSealedRecordMetadata();
  const interviewMetadata = metadata.filter(item => typeof item.id === "string" && item.id.startsWith("interview:"));
  const supported = interviewMetadata.filter(item => item.schemaVersion === 1);
  state.legacyUnsupportedCount = interviewMetadata.length - supported.length;
  const legacyObjects = [];
  for (const item of supported) {
    const record = await storage.openObject(legacyKey, item.id);
    if (!record) throw new Error("Legacy interview disappeared while being read: " + item.id);
    legacyObjects.push({
      id: item.id,
      module: item.module,
      schemaVersion: item.schemaVersion,
      record
    });
  }
  legacyKey = null;

  const digestInput = JSON.stringify({
    source: "ER",
    metadata: supported.map(({ id, module, schemaVersion, updatedAt }) => ({ id, module, schemaVersion, updatedAt })),
    records: legacyObjects
  });
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(digestInput)));
  state.legacySourceDigest = "sha256:" + [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
  state.legacySourceObjects = legacyObjects;
  state.legacyPreview = await state.workspace.previewERMigration(legacyObjects);
  renderLegacyERPreview();
  $("#legacy-er-passphrase").value = "";
  $("#legacy-preview-message").textContent =
    `Legacy ER Vault read-only preview complete. ${legacyObjects.length} interview record(s) decrypted in memory; no legacy data was changed.`;
}

async function inspectLegacyMSTVault() {
  const originalPin = $("#legacy-mst-pin").value;
  $("#legacy-mst-preview-message").textContent = "Checking for the existing Master Interview RC20 Vault…";
  $("#legacy-mst-preview-message").style.color = "";
  $("#legacy-preview-results").hidden = true;
  clearLegacyMigrationMemory();
  const reader = await import("./platform/legacy-mst-reader.mjs");
  const snapshot = await reader.readLegacyMSTSnapshot(originalPin);
  if (!snapshot) {
    throw new Error("No existing Master Interview RC20 Vault database was found in this browser.");
  }
  const digestInput = JSON.stringify({
    source: "MST",
    sourceMetadata: snapshot.sourceMetadata,
    entries: snapshot.entries
  });
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(digestInput)));
  state.legacySourceDigest = "sha256:" + [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
  state.legacyMSTSnapshot = snapshot;
  state.legacyPreview = await state.workspace.previewMSTMigration(snapshot);
  state.legacyUnsupportedCount = 0;
  renderLegacyERPreview();
  $("#legacy-mst-pin").value = "";
  $("#legacy-mst-preview-message").textContent =
    `Legacy MST RC20 read-only preview complete. ${snapshot.sourceMetadata.interviewCount} interview record(s) and ${snapshot.sourceMetadata.entryCount - snapshot.sourceMetadata.interviewCount} auxiliary asset(s) decrypted in memory; no legacy data was changed.`;
}

function clearLegacyMigrationMemory() {
  state.legacySourceObjects = null;
  state.legacyMSTSnapshot = null;
  state.legacyPreview = null;
  state.legacySourceDigest = "";
  state.legacyUnsupportedCount = 0;
  $("#legacy-preview-results").hidden = true;
  $("#legacy-preview-items").innerHTML = "";
  $("#legacy-apply-message").textContent = "";
  $("#legacy-backup-file").value = "";
  $("#legacy-backup-passphrase").value = "";
  $("#legacy-er-passphrase").value = "";
  $("#legacy-mst-pin").value = "";
  $("#legacy-mst-preview-message").textContent = "";
}
function migrationActionLabel(value) {
  return ({
    import: "Import",
    replace_existing: "Replace Existing",
    import_as_copy: "Import as Copy",
    cancel: "Cancel / Skip"
  })[value] || value;
}
function renderLegacyERPreview() {
  const preview = state.legacyPreview;
  if (!preview) return;
  $("#legacy-preview-results").hidden = false;
  $("#legacy-preview-summary").innerHTML = [
    `Total source interviews: <strong>${preview.counts.total}</strong>`,
    `Ready: <strong>${preview.counts.ready}</strong>`,
    `Conflicts: <strong>${preview.counts.conflicts}</strong>`,
    `Needs review: <strong>${preview.counts.needsReview}</strong>`,
    `Unsupported legacy schema: <strong>${state.legacyUnsupportedCount}</strong>`,
    ...(preview.source === "MST" ? [
      `Legacy auxiliary assets to retain encrypted: <strong>${(preview.auxiliaryKeys || []).length}</strong>`,
      `Source module: <strong>Master / Chief Officer</strong>`
    ] : [])
  ].map(item => `<span>${item}</span>`).join("");
  const unsupported = state.legacyUnsupportedCount > 0;
  $("#legacy-preview-warning").hidden = !unsupported;
  $("#legacy-preview-warning").textContent = unsupported
    ? `${state.legacyUnsupportedCount} legacy interview entry/entries use an unsupported schema version. Migration is blocked until these source records are separately reviewed; they have not been opened or modified.`
    : "";
  $("#legacy-preview-items").innerHTML = preview.items.map(item => `
    <article class="migration-item">
      <div>
        <strong>${esc(item.candidateDisplayName)}</strong>
        <small>${esc(item.moduleId || "Unknown module")} · ${esc(item.sourceId || "Missing interview ID")} · ${esc(formatDate(item.interviewDate))}</small>
      </div>
      <div>
        <span class="status-pill ${item.status === "ready" ? "completed" : item.status === "conflict" ? "archived" : ""}">${esc(item.status.replaceAll("_", " "))}</span>
        <small>${esc(item.questionCount)} question/form item snapshot(s)</small>
      </div>
      <label>Resolution
        <select data-legacy-resolution="${esc(item.sourceId)}">
          <option value="">Choose action…</option>
          ${item.availableResolutions.map(value => `<option value="${esc(value)}">${esc(migrationActionLabel(value))}</option>`).join("")}
        </select>
      </label>
      ${item.reasons.length ? `<div class="migration-reasons">${esc(item.reasons.join(" "))}</div>` : ""}
    </article>`
  ).join("");
  $("#legacy-migration-apply-form").hidden = preview.items.length === 0 && !(preview.auxiliaryKeys || []).length;
  updateMigrationApplyAvailability();
}
function updateMigrationApplyAvailability() {
  const preview = state.legacyPreview;
  if (!preview) {
    $("#apply-legacy-migration").disabled = true;
    return;
  }
  const selects = $("[data-legacy-resolution]");
  const allResolved = selects.length === preview.items.length && selects.every(select => Boolean(select.value));
  const file = $("#legacy-backup-file").files?.[0];
  const passphrase = $("#legacy-backup-passphrase").value;
  $("#apply-legacy-migration").disabled =
    !allResolved || !file || file.size > 100 * 1024 * 1024 || passphrase.length < 12 ||
    state.legacyUnsupportedCount > 0;
}
async function commitLegacyERMigration() {
  const sourceReady = state.legacyPreview?.source === "ER"
    ? Boolean(state.legacySourceObjects)
    : state.legacyPreview?.source === "MST"
      ? Boolean(state.legacyMSTSnapshot)
      : false;
  if (!state.legacyPreview || !sourceReady) {
    throw new Error("Read and preview the selected legacy Vault before committing a migration.");
  }
  if (state.legacyUnsupportedCount > 0) {
    throw new Error("Unsupported legacy schema entries block this migration.");
  }
  const backupFile = $("#legacy-backup-file").files?.[0];
  if (!backupFile) throw new Error("Select the encrypted pre-migration Unified Vault backup.");
  if (backupFile.size > 100 * 1024 * 1024) throw new Error("Backup file exceeds the 100 MB safety limit.");
  const resolutions = {};
  for (const select of $("[data-legacy-resolution]")) {
    if (!select.value) throw new Error("Choose an explicit resolution for every source interview.");
    resolutions[select.dataset.legacyResolution] = select.value;
  }
  const batch = await state.workspace.prepareLegacyMigration({
    preview: state.legacyPreview,
    resolutions,
    migrationId: state.legacyPreview.source + "-" + crypto.randomUUID(),
    sourceDigest: state.legacySourceDigest
  });
  const backupSource = await backupFile.text();
  const result = await state.workspace.applyLegacyMigrationBatch(
    batch,
    backupSource,
    $("#legacy-backup-passphrase").value
  );
  clearLegacyMigrationMemory();
  await renderRegister();
  return result;
}

function selectedManifestModule(moduleId) {
  for (const department of state.manifest.departments) {
    const found = department.modules.find(module => module.moduleId === moduleId);
    if (found) return { department, module: found };
  }
  return null;
}
function adapterFor(moduleId) { return state.workspace.registry.get(moduleId); }
function selectedProfile() {
  return state.selectedProfile?.profiles.find(profile => profile.id === $("#profile-select").value) || null;
}
function updatePurposeChoices() {
  const profile = selectedProfile();
  if (!profile) return;
  let purposes = [...profile.purposes];
  let selected = $("#purpose-select").value;
  if (state.selectedModule === "MST") {
    const rank = $("#rank-select").value || "Master";
    purposes = [rank === "Master" ? "Newcomer" : "Promotion"];
    selected = purposes[0];
  }
  $("#purpose-select").innerHTML = purposes.map(value =>
    `<option value="${esc(value)}">${esc(value)}</option>`
  ).join("");
  $("#purpose-select").value = purposes.includes(selected) ? selected : purposes[0];
}
function openSelection(moduleId) {
  const selection = selectedManifestModule(moduleId);
  if (!selection) return;
  navigateDashboard("new-interview");
  state.selectedModule = moduleId;
  state.selectedProfile = adapterFor(moduleId);
  $("#selection-title").textContent = selection.module.label + " — New Interview";
  $("#selection-revision").textContent = "Source: " + state.selectedProfile.sourceRevision;
  $("#profile-select").innerHTML = state.selectedProfile.profiles.map(profile =>
    `<option value="${esc(profile.id)}">${esc(profile.label)}</option>`
  ).join("");
  const profile = state.selectedProfile.profiles[0];
  if (moduleId === "MST") {
    $("#rank-field").hidden = false;
    $("#rank-select").innerHTML = profile.rankOptions.map(rank =>
      `<option value="${esc(rank)}">${esc(rank === "Chief Officer" ? "CO — Chief Officer" : rank)}</option>`
    ).join("");
  } else {
    $("#rank-field").hidden = true;
  }
  updatePurposeChoices();
  $("#selection-help").textContent = "Questions are selected automatically according to this module's approved eligibility rules.";
  $("#selection-panel").hidden = false;
  $("#selection-panel").scrollIntoView({ behavior: "auto", block: "start" });
}
function closeSelection() {
  $("#selection-panel").hidden = true;
  state.selectedModule = null;
  state.selectedProfile = null;
}
async function createInterview() {
  const profile = selectedProfile();
  if (!state.selectedModule || !profile) throw new Error("Select an interview profile.");
  const purpose = $("#purpose-select").value;
  const initialData = state.selectedModule === "MST"
    ? { rank: $("#rank-select").value }
    : {};
  const record = await state.workspace.createInterview({
    moduleId: state.selectedModule,
    profileId: profile.id,
    purpose,
    initialData
  });
  closeSelection();
  await openEditor(record.id);
  showToast("New " + record.module + " interview created.");
}

function registerFilters() {
  return {
    ...state.filters,
    search: $("#register-search").value,
    page: state.page,
    pageSize: state.pageSize
  };
}
function populateRegisterProfileFilters() {
  const moduleId = $("#filter-module").value;
  const profiles = [];
  const purposes = new Set();
  for (const adapter of state.workspace.registry.list()) {
    if (moduleId !== "All" && adapter.moduleId !== moduleId) continue;
    for (const profile of adapter.profiles) {
      profiles.push({ id: profile.id, label: profile.label });
      for (const purpose of profile.purposes || []) {
        purposes.add(purpose === "Initial" ? "Newcomer" : purpose);
      }
    }
  }
  const profileSelect = $("#filter-profile");
  const currentProfile = profileSelect.value;
  profileSelect.innerHTML = '<option value="All">All</option>' +
    profiles.map(profile => `<option value="${esc(profile.id)}">${esc(profile.label)}</option>`).join("");
  profileSelect.value = profiles.some(profile => profile.id === currentProfile) ? currentProfile : "All";
  const purposeSelect = $("#filter-purpose");
  const currentPurpose = purposeSelect.value;
  const purposeList = [...purposes];
  purposeSelect.innerHTML = '<option value="All">All</option>' +
    purposeList.map(purpose => `<option value="${esc(purpose)}">${esc(purpose)}</option>`).join("");
  purposeSelect.value = purposeList.includes(currentPurpose) ? currentPurpose : "All";
}
async function renderRegister() {
  const result = state.workspace.register.setQuery($("#register-search").value, registerFilters());
  const snapshot = state.workspace.register.snapshot();
  $("#register-count").textContent = `${result.total} ${result.total === 1 ? "interview" : "interviews"}`;
  $("#register-unavailable").textContent = snapshot.unavailableCount
    ? `${snapshot.unavailableCount} unavailable record(s) require review`
    : "";
  $("#vault-record-count").textContent = plural(snapshot.totalStoredEntries, "interview");
  $("#dashboard-total-count").textContent = String(snapshot.totalStoredEntries);
  $("#dashboard-draft-count").textContent = String(snapshot.draftCount);
  const availableMarkup = result.entries.map(entry => {
    const archived = Boolean(entry.archivedAt);
    return `<article class="register-row">
      <div><div class="candidate-name">${esc(entry.candidateDisplayName)}</div><small>${esc(entry.moduleId)} · ${esc(entry.purposeLabel)}</small></div>
      <div class="row-rank"><span class="module-tag">${esc(entry.rankLabel)}</span><small>${esc(entry.interviewerLabel || "Interviewer not entered")}</small></div>
      <div class="row-purpose">${esc(profileLabel(entry.moduleId, entry.profileId))}<small>Rank / profile</small></div>
      <div class="row-date">${esc(formatDate(entry.interviewDate))}<small>Interview date</small></div>
      <div class="row-actions">
        <span class="status-pill ${entry.status === "Completed" ? "completed" : ""} ${archived ? "archived" : ""}">${archived ? "Archived" : esc(entry.status)}</span>
        <button class="button button-secondary" type="button" data-open-record="${esc(entry.id)}">Open</button>
        <button class="button button-quiet" type="button" data-archive-record="${esc(entry.id)}" data-archived="${archived}">${archived ? "Restore" : "Archive"}</button>
        <button class="button button-danger" type="button" data-delete-record="${esc(entry.id)}">Delete</button>
      </div>
    </article>`;
  }).join("");
  const unavailableMarkup = (snapshot.unavailableEntries || []).map(entry =>
    `<article class="register-row unavailable-row">
      <div><div class="candidate-name">Unavailable record</div><small>${esc(entry.moduleId)} · validation required</small></div>
      <div class="row-rank"><span class="module-tag">Payload not displayed</span></div>
      <div class="row-purpose">${esc(entry.id)}<small>Record ID</small></div>
      <div class="row-date">—<small>Date unavailable</small></div>
      <div class="row-actions"><span class="status-pill archived">Review required</span></div>
    </article>`
  ).join("");
  $("#register-list").innerHTML =
    (availableMarkup || (!unavailableMarkup ? '<div class="empty-state">No interviews match the selected filters.</div>' : "")) +
    unavailableMarkup;
  let pager = $("#register-pagination");
  if (!pager) {
    pager = document.createElement("div");
    pager.id = "register-pagination";
    pager.className = "register-summary";
    $("#register-list").after(pager);
  }
  pager.innerHTML = `<span>Page ${result.page} of ${Math.max(1, result.pageCount)}</span>
    <div><button class="button button-secondary" type="button" data-page="prev" ${result.page <= 1 ? "disabled" : ""}>Previous</button>
    <button class="button button-secondary" type="button" data-page="next" ${result.page >= result.pageCount ? "disabled" : ""}>Next</button></div>`;
}

async function renderDashboard() {
  populateRegisterProfileFilters();
  if (state.privateGuidanceStatuses === null) await refreshPrivateGuidanceStatuses();
  $("#dashboard-layout").hidden = false;
  $("#dashboard-view").hidden = false;
  $("#editor-view").hidden = true;
  navigateDashboard("dashboard");
  await renderRegister();
}

const DASHBOARD_NAV_VIEWS = {
  dashboard: {
    title: "Dashboard",
    description: "Workspace overview and interview activity.",
    panel: null
  },
  "new-interview": {
    title: "New Interview",
    description: "Choose one of the four independent interview modules to create a new record.",
    panel: null
  },
  register: {
    title: "Interview Register",
    description: "Search, filter and open saved interview records.",
    panel: "#register-panel"
  },
  guidance: {
    title: "Auditor Guidance",
    description: "Manage private interviewer guidance packages in the encrypted Vault.",
    panel: "#guidance-panel"
  },
  "report-settings": {
    title: "Report Settings",
    description: "Manage report-specific settings and interviewer signature assets.",
    panel: "#report-settings-panel"
  },
  backup: {
    title: "Backup & Restore",
    description: "Create and restore encrypted Vault backups.",
    panel: "#backup-panel"
  },
  migration: {
    title: "Legacy Migration",
    description: "Review and transfer eligible records from legacy interview Vaults.",
    panel: "#legacy-migration-panel"
  }
};
function setDashboardNavActive(navId) {
  Array.from(document.querySelectorAll(".sidebar-link")).forEach(button => {
    const active = button.dataset.nav === navId;
    button.classList.toggle("active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}
function navigateDashboard(navId) {
  const view = DASHBOARD_NAV_VIEWS[navId];
  if (!view || $("#dashboard-layout").hidden) return;
  setDashboardNavActive(navId);

  const heading = $("#dashboard-heading");
  heading.querySelector("h1").textContent = view.title;
  heading.querySelector(".muted").textContent = view.description;

  $("#dashboard-stats").hidden = navId !== "dashboard";
  $("#module-grid").hidden = navId !== "new-interview";
  $("#selection-panel").hidden = navId !== "new-interview" || !state.selectedModule;

  for (const panelId of ["register-panel", "guidance-panel", "report-settings-panel", "backup-panel", "legacy-migration-panel"]) {
    $(`#${panelId}`).hidden = view.panel !== `#${panelId}`;
  }
  heading.scrollIntoView({ behavior: "auto", block: "start" });
}

function contractsMarkup(record, readOnly) {
  return section("Previous Experience — Last Three Contracts",
    record.contracts.map((contract, index) => `<div class="contract-grid">
      <div class="contract-title">Contract ${index + 1}</div>
      ${inputField("Company name", `contracts[${index}].company`, contract.company, "text", readOnly)}
      ${inputField("Vessel name / type / engine", `contracts[${index}].vessel`, contract.vessel, "text", readOnly)}
      ${inputField("Rank / Period", `contracts[${index}].rankPeriod`, contract.rankPeriod, "text", readOnly)}
    </div>`).join(""));
}
function candidateMarkup(record, readOnly) {
  const c = record.candidate;
  return section("Candidate Details", `<div class="form-grid cols-3">
    ${inputField("Interview date", "candidate.date", c.date, "date", readOnly)}
    ${inputField("Rank", "candidate.rank", c.rank, "text", true)}
    ${inputField("Candidate name", "candidate.name", c.name, "text", readOnly)}
    ${inputField("ID number", "candidate.idNumber", c.idNumber, "text", readOnly)}
    ${inputField("Vessel", "candidate.vessel", c.vessel, "text", readOnly)}
    ${inputField("Form revision", "formRevision", record.formRevision, "text", true)}
  </div>`);
}
function ceModuleFields(record, readOnly) {
  const exp = record.experienceAssessment.map((item, index) =>
    `<div class="repeat-row"><div class="repeat-label">${esc(CE_EXPERIENCE[index])}</div>${textareaField("Remarks", `experienceAssessment[${index}].remarks`, item.remarks, readOnly)}</div>`
  ).join("");
  const inspections = record.inspectionExperience.map((item, index) => {
    const value = item.yes ? "YES" : item.no ? "NO" : "";
    return `<div class="repeat-row">
      <div class="repeat-label">${esc(CE_INSPECTIONS[index])}</div>
      <div class="form-grid">
        ${`<label class="span-all">Experience<select data-inspection="${index}" ${readOnly ? "disabled" : ""}><option value="" ${value === "" ? "selected" : ""}>Not selected</option><option value="YES" ${value === "YES" ? "selected" : ""}>Yes</option><option value="NO" ${value === "NO" ? "selected" : ""}>No</option></select></label>`}
        ${textareaField("Comments", `inspectionExperience[${index}].comments`, item.comments, readOnly, "span-all")}
      </div>
    </div>`;
  }).join("");
  return section("A. Experience Assessment", `<div class="repeat-grid">${exp}</div>`) +
    section("B. Inspection / Operational Experience", `<div class="repeat-grid">${inspections}</div>`) +
    section("C. Overall Assessment", `<div class="form-grid">
      ${textareaField("Overall assessment comments", "overallAssessmentComments", record.overallAssessmentComments, readOnly, "span-all")}
      ${selectField("Candidate acceptable", "acceptable", record.acceptable,
        [{ value: "", label: "Not selected" }, "YES", "NO"], readOnly)}
      ${inputField("Interviewer name", "interviewer.name", record.interviewer.name, "text", readOnly)}
      ${inputField("Interviewer position", "interviewer.position", record.interviewer.position, "text", readOnly)}
      ${inputField("Interviewer date", "interviewer.date", record.interviewer.date, "date", readOnly)}
      ${textareaField("Remarks", "remarks", record.remarks, readOnly, "span-all")}
    </div>`);
}
function eowModuleFields(record, readOnly) {
  const experience = record.experience.map((value, index) =>
    `<div class="repeat-row"><div class="repeat-label">${esc(EOW_EXPERIENCE[index])}</div>${textareaField("Remarks", `experience[${index}]`, value, readOnly)}</div>`
  ).join("");
  return section("A. Experience Assessment", `<div class="repeat-grid">${experience}</div>`) +
    section("C. Conclusion and Interview Details", `<div class="form-grid cols-3">
      ${selectField("Candidate acceptable", "conclusion.acceptable", record.conclusion.acceptable,
        [{ value: "", label: "Not selected" }, "YES", "NO"], readOnly)}
      ${selectField("Interview method", "interviewDetails.officeMode", record.interviewDetails.officeMode, METHOD_EOW, readOnly)}
      ${inputField("Purpose", "interviewDetails.purpose", labelPurpose(record.interviewDetails.purpose), "text", true)}
      ${inputField("Completed by — name", "interviewDetails.completedByName", record.interviewDetails.completedByName, "text", readOnly)}
      ${inputField("Completed by — position", "interviewDetails.completedByPosition", record.interviewDetails.completedByPosition, "text", readOnly)}
      ${inputField("Completed by — date", "interviewDetails.completedByDate", record.interviewDetails.completedByDate, "date", readOnly)}
      ${textareaField("Remarks", "remarks", record.remarks, readOnly, "span-all")}
    </div>`);
}
function oowModuleFields(record, readOnly) {
  const points = record.interviewPoints.map((point, index) =>
    `<div class="repeat-row"><div class="repeat-label">${esc(point.area)}${point.references ? `<small class="small-help">${esc(point.references)}</small>` : ""}</div>${textareaField("Remarks", `interviewPoints[${index}].comments`, point.comments, readOnly)}</div>`
  ).join("");
  return section("A. Interview Points", `<div class="repeat-grid">${points}</div>`) +
    section("C. Conclusion and Interview Details", `<div class="form-grid cols-3">
      ${selectField("Candidate acceptable", "conclusion.acceptable", record.conclusion.acceptable,
        [{ value: "", label: "Not selected" }, "YES", "NO"], readOnly)}
      ${selectField("Interview method", "interviewDetails.method", record.interviewDetails.method, METHOD_OOW, readOnly)}
      ${inputField("Purpose", "interviewDetails.purpose", labelPurpose(record.interviewDetails.purpose), "text", true)}
      ${inputField("Completed by — name", "interviewDetails.completedByName", record.interviewDetails.completedByName, "text", readOnly)}
      ${inputField("Completed by — position", "interviewDetails.completedByPosition", record.interviewDetails.completedByPosition, "text", readOnly)}
      ${inputField("Completed by — date", "interviewDetails.completedByDate", record.interviewDetails.completedByDate, "date", readOnly)}
      ${textareaField("Remarks", "remarks", record.remarks, readOnly, "span-all")}
    </div>`);
}
function mstModuleFields(record, readOnly) {
  const initial = MST_INITIAL.map(([key, label]) =>
    textareaField(label, `initial.${key}`, record.initial[key], readOnly)
  ).join("");
  const inspections = record.inspections.map((item, index) =>
    `<div class="repeat-row"><div class="repeat-label">${esc(MST_INSPECTIONS[index])}</div>
      <div class="form-grid">
        ${selectField("Result", `inspections[${index}].choice`, item.choice,
          [{ value: "", label: "Not selected" }, { value: "yes", label: "Yes" }, { value: "no", label: "No" }], readOnly)}
        ${textareaField("Comments", `inspections[${index}].comments`, item.comments, readOnly)}
      </div>
    </div>`
  ).join("");
  const purpose = labelPurpose(record.purpose);
  return section("A. Initial Assessment", `<div class="form-grid">${initial}</div>`) +
    section("B. Inspection / Operational Experience", `<div class="repeat-grid">${inspections}</div>`) +
    section("C. Conclusion and Interview Details", `<div class="form-grid cols-3">
      ${selectField("Candidate acceptable", "acceptable", record.acceptable,
        [{ value: "", label: "Not selected" }, { value: "yes", label: "Yes" }, { value: "no", label: "No" }], readOnly)}
      ${selectField("Interview method", "method", record.method, METHOD_MST, readOnly)}
      ${inputField("Purpose", "purpose_display", purpose, "text", true)}
      ${inputField("Interviewer name", "interviewer.name", record.interviewer.name, "text", readOnly)}
      ${inputField("Interviewer position", "interviewer.position", record.interviewer.position, "text", readOnly)}
      ${inputField("Interviewer date", "interviewer.date", record.interviewer.date, "date", readOnly)}
      ${textareaField("Remarks", "remarks", record.remarks, readOnly, "span-all")}
      <label class="inline-select">Detailed annex in PDF report<input id="mst-annex" type="checkbox" ${readOnly ? "disabled" : ""}></label>
    </div>`);
}

function questionTypeLabel(snapshot) {
  const type = snapshot.question_type;
  if (type === "knowledge_check" || type === "Knowledge Check") return "Knowledge Check";
  if (type === "scenario_based" || type === "Scenario-Based") return "Scenario-Based";
  if (type === "Fault Identification") return "Fault Identification";
  return type || "Question";
}
function questionChoices(record, adapter, sectionNumber) {
  if (record.module === "EOW") return adapter.eligibleQuestions(sectionNumber, record.candidate.rank);
  return adapter.eligibleQuestions(sectionNumber);
}
function renderQuestionCard(record, adapter, snapshot, index, formNo = null) {
  const isMST = record.module === "MST";
  const currentId = isMST ? snapshot.questionId : snapshot.question_id;
  const currentText = isMST ? snapshot.questionText : snapshot.question_text;
  const commentPath = isMST ? `sections.${formNo}.comment` : `questions[${index}].comment`;
  const gradePath = isMST ? `sections.${formNo}.grade` : `questions[${index}].evaluation`;
  let choices;
  if (isMST) choices = adapter.approvedQuestionsForForm(formNo);
  else choices = questionChoices(record, adapter, snapshot.section_number);
  const choiceOptions = choices
    .filter(question => question.id !== currentId)
    .map(question => {
      const text = isMST ? question.text : question.question;
      const inactive = isMST && question.active === false ? " · approved / inactive" : "";
      return { value: question.id, label: `${question.id}${inactive} · ${String(text).slice(0, 105)}` };
    });
  const title = isMST
    ? adapter.formSections.find(item => item.formNo === formNo)?.title
    : snapshot.section_title;
  const sectionId = isMST ? `Form item ${formNo}` : snapshot.section_id;
  const type = isMST ? "Question Bank snapshot" : questionTypeLabel(snapshot);
  const questionIdLabel = currentId + (isMST ? ` · ${snapshot.questionRevision || ""}` : "");
  const readOnly = readOnlyRecord(record);
  const guidance = privateGuidanceMarkup(record, currentId);
  return `<details class="question-card" ${index < 2 ? "open" : ""}>
    <summary>
      <div class="question-top">
        <div><div class="question-label">${esc(sectionId)} · ${esc(questionIdLabel)}</div><div class="question-title">${esc(title)}</div><div class="question-meta">${esc(type)}</div></div>
        <span class="status-pill">Selected</span>
      </div>
    </summary>
    <p class="question-text">${esc(currentText)}</p>
    ${guidance}
    <div class="question-controls">
      <select data-question-replacement="${isMST ? formNo : snapshot.section_number}" ${readOnly ? "disabled" : ""}>
        <option value="">Select an approved replacement question…</option>
        ${choiceOptions.map(option => `<option value="${esc(option.value)}">${esc(option.label)}</option>`).join("")}
      </select>
      <button class="button button-secondary" type="button" data-question-random="${isMST ? formNo : snapshot.section_number}" ${readOnly ? "disabled" : ""}>Random replacement</button>
    </div>
    <div class="question-assessment">
      ${textareaField("Comments on reply", commentPath, snapshot.comment, readOnlyRecord(record))}
      ${selectField(isMST ? "Grade" : "Evaluation", gradePath, isMST ? snapshot.grade : (snapshot.evaluation || snapshot.grade),
        GRADES.map(value => ({ value, label: value || "Not assessed" })), readOnlyRecord(record), "grade-field")}
    </div>
    ${isMST ? "" : `<p class="small-help">Recommended answer time: ${snapshot.answer_time_seconds ? esc(snapshot.answer_time_seconds + " sec") : "As defined by the module source"}.</p>`}
  </details>`;
}
function questionsMarkup(record, adapter) {
  const cards = record.module === "MST"
    ? adapter.formSections.map((item, index) =>
      renderQuestionCard(record, adapter, record.sections[String(item.formNo)], index, item.formNo)
    ).join("")
    : record.questions.map((snapshot, index) => renderQuestionCard(record, adapter, snapshot, index)).join("");
  const count = record.module === "MST" ? Object.keys(record.sections).length : record.questions.length;
  return section("Questionnaire — " + count + " selected questions",
    `<div class="question-list">${cards}</div>`,
    "Question replacement follows the module's approved eligibility rules. Replacing a question clears that question's previous comment and grade.");
}
function renderEditor(record, adapter) {
  state.activeRecord = clone(record);
  state.activeAdapter = adapter;
  state.dirty = false;
  const readOnly = readOnlyRecord(record);
  const profile = adapter.profiles.find(item => item.id === record.profileId);
  const profileLabel = profile?.label || record.profileId;
  $("#dashboard-layout").hidden = true;
  $("#editor-view").hidden = false;
  $("#editor-module-label").textContent = record.module + " · " + profileLabel;
  $("#editor-title").textContent = `${record.candidate.rank} Interview`;
  $("#editor-meta").textContent = `${record.formRevision} · ${record.purpose ? labelPurpose(record.purpose) : "Purpose not set"} · ${record.id}`;
  $("#editor-status").textContent = record.archivedAt ? "Archived" : record.status;
  $("#editor-status").className = "status-pill " + (record.status === "Completed" ? "completed" : "") + (record.archivedAt ? " archived" : "");
  $("#editor-readonly-note").hidden = !readOnly;
  $("#save-draft").disabled = readOnly;
  $("#save-draft").textContent = record.status === "Completed" ? "Save Changes" : "Save Draft";
  $("#complete-interview").disabled = readOnly || record.status === "Completed";
  $("#complete-interview").hidden = record.status === "Completed";
  let html = candidateMarkup(record, readOnly) + contractsMarkup(record, readOnly);
  if (record.module === "CE") html += ceModuleFields(record, readOnly);
  if (record.module === "EOW") html += eowModuleFields(record, readOnly);
  if (record.module === "OOW") html += oowModuleFields(record, readOnly);
  if (record.module === "MST") html += mstModuleFields(record, readOnly);
  html += questionsMarkup(record, adapter);
  $("#editor-content").innerHTML = html;
  $("#save-status").textContent = readOnly ? "Read-only" : "Changes are autosaved";
  $("#generate-report").disabled = false;
}

async function openEditor(id) {
  clearTimeout(state.saveTimer);
  const opened = await state.workspace.openInterview(id);
  if (!opened) throw new Error("Interview not found: " + id);
  try {
    state.privateGuidance[opened.record.module] = await state.workspace.getPrivateGuidance(opened.record.module);
  } catch (error) {
    state.privateGuidance[opened.record.module] = null;
    showToast("Private Guidance is unavailable for this module: " + error.message, true);
  }
  renderEditor(opened.record, opened.adapter);
  $("#editor-view").scrollIntoView({ behavior: "smooth", block: "start" });
}
function editablePatch(record) {
  const copy = clone(record);
  for (const field of ["id", "module", "profileId", "status", "createdAt", "archivedAt", "updatedAt"]) delete copy[field];
  return copy;
}
async function saveCurrent(showMessage = false) {
  if (!state.activeRecord || readOnlyRecord(state.activeRecord)) return state.activeRecord;
  if (showMessage) state.dirty = true;
  if (state.saving) {
    state.dirty = true;
    return state.activeRecord;
  }
  if (!state.dirty) return state.activeRecord;
  state.saving = true;
  $("#save-status").textContent = "Saving…";
  try {
    let saved = state.activeRecord;
    do {
      state.dirty = false;
      const snapshot = clone(state.activeRecord);
      saved = await state.workspace.updateInterview(snapshot.id, editablePatch(snapshot));
      if (state.dirty) {
        // A newer edit arrived while the previous write was in flight. Keep
        // the newer in-memory form and repeat the write with that snapshot.
        state.activeRecord.updatedAt = saved.updatedAt;
      } else {
        state.activeRecord = saved;
      }
    } while (state.dirty);
    $("#save-status").textContent = "Saved " + new Date().toLocaleTimeString();
    if (showMessage) showToast(state.activeRecord.status === "Completed" ? "Interview changes saved." : "Draft saved.");
    return saved;
  } finally {
    state.saving = false;
  }
}
function queueSave() {
  if (!state.activeRecord || readOnlyRecord(state.activeRecord)) return;
  state.dirty = true;
  clearTimeout(state.saveTimer);
  $("#save-status").textContent = "Unsaved changes…";
  state.saveTimer = setTimeout(() => saveCurrent().catch(error => {
    $("#save-status").textContent = "Save failed: " + error.message;
    showToast("Autosave failed: " + error.message, true);
  }), 650);
}
function applyEditorField(target) {
  if (!state.activeRecord || readOnlyRecord(state.activeRecord)) return;
  const path = target.dataset.path;
  if (!path || path === "purpose_display" || path === "formRevision") return;
  const value = target.type === "checkbox" ? target.checked : target.value;
  setPath(state.activeRecord, path, value);
  if (/^questions\[\d+\]\.evaluation$/.test(path)) {
    const index = Number(path.match(/^questions\[(\d+)\]/)[1]);
    state.activeRecord.questions[index].grade = value;
  }
  queueSave();
}
async function saveAndReturn() {
  if (state.activeRecord && !readOnlyRecord(state.activeRecord)) {
    clearTimeout(state.saveTimer);
    await saveCurrent();
  }
  state.activeRecord = null;
  state.activeAdapter = null;
  await renderDashboard();
}
async function completeCurrent() {
  clearTimeout(state.saveTimer);
  if (!state.activeRecord || readOnlyRecord(state.activeRecord) || state.activeRecord.status === "Completed") return;
  await saveCurrent();
  const completed = await state.workspace.completeInterview(state.activeRecord.id);
  state.activeRecord = completed;
  renderEditor(completed, state.activeAdapter);
  await renderRegister();
  showToast("Interview marked as Completed. It remains editable, as in the source applications.");
}
async function replaceQuestion(sectionNumber, questionId = "") {
  if (!state.activeRecord || readOnlyRecord(state.activeRecord)) return;
  const editor = $("#editor-content");
  // Save every disclosure state (including parent sections and nested question cards)
  // by its DOM path. The editor is rebuilt after replacement, so element references
  // and question-card indexes alone are not reliable.
  const disclosureState = [...editor.querySelectorAll("details")].map(details => {
    const path = [];
    let node = details;
    while (node && node !== editor) {
      const parent = node.parentElement;
      if (!parent) break;
      path.unshift([...parent.children].indexOf(node));
      node = parent;
    }
    return { path, open: details.open };
  });
  clearTimeout(state.saveTimer);
  await saveCurrent();
  const updated = await state.workspace.replaceQuestion(state.activeRecord.id, Number(sectionNumber), questionId);
  state.activeRecord = updated;
  renderEditor(updated, state.activeAdapter);
  const restoredEditor = $("#editor-content");
  for (const saved of disclosureState) {
    let node = restoredEditor;
    for (const childIndex of saved.path) {
      node = node?.children?.[childIndex];
      if (!node) break;
    }
    if (node instanceof HTMLDetailsElement) node.open = saved.open;
  }
  await renderRegister();
  showToast("Question replaced. Previous assessment for this question was cleared.");
}

async function generateReport() {
  if (!state.activeRecord) return;
  clearTimeout(state.saveTimer);
  if (!readOnlyRecord(state.activeRecord)) await saveCurrent();
  const record = state.activeRecord;
  let targetWindow = null;
  const options = {};
  if (record.module === "MST") {
    options.includeAnnex = $("#mst-annex")?.checked === true;
    options.signatureDataUrl = state.mstSignatureDataUrl;
  } else {
    targetWindow = window.open("about:blank", "_blank");
    if (!targetWindow) throw new Error("Allow pop-ups to generate the Form 001 report.");
    options.targetWindow = targetWindow;
  }
  if (record.module === "EOW") {
    options.interviewerProfile = {
      name: record.interviewDetails.completedByName,
      position: record.interviewDetails.completedByPosition
    };
  }
  try {
    const output = await state.workspace.renderReport(record.id, options);
    if (record.module === "MST") {
      let blob = null;
      if (output instanceof Blob) blob = output;
      else if (output instanceof ArrayBuffer || ArrayBuffer.isView(output)) {
        blob = new Blob([output], { type: "application/pdf" });
      } else if (output?.blob instanceof Blob) blob = output.blob;
      else if (typeof output === "string" && output.startsWith("data:application/pdf")) {
        const response = await fetch(output);
        blob = await response.blob();
      }
      if (blob) {
        const url = URL.createObjectURL(blob);
        const opened = window.open(url, "_blank");
        if (!opened) {
          const anchor = document.createElement("a");
          anchor.href = url;
          anchor.download = "MST-Form-001-Report.pdf";
          anchor.click();
        }
      } else if (output?.url && typeof output.url === "string") {
        window.open(output.url, "_blank");
      } else {
        showToast("MST report renderer executed. Check the browser download or report output.");
      }
    } else {
      showToast("Form 001 report opened in a new tab. Use the browser print dialog to save as PDF.");
    }
  } catch (error) {
    if (targetWindow && !targetWindow.closed) targetWindow.close();
    throw error;
  }
}

async function handleRegisterClick(event) {
  const openButton = event.target.closest("[data-open-record]");
  const archiveButton = event.target.closest("[data-archive-record]");
  const deleteButton = event.target.closest("[data-delete-record]");
  const pageButton = event.target.closest("[data-page]");
  if (openButton) {
    await openEditor(openButton.dataset.openRecord);
    return;
  }
  if (deleteButton) {
    const id = deleteButton.dataset.deleteRecord;
    const confirmed = window.confirm("Permanently delete this interview and its encrypted record? This action cannot be undone. Create a Vault backup first if you may need this record later.");
    if (!confirmed) return;
    await state.workspace.deleteInterview(id);
    await renderRegister();
    showToast("Interview permanently deleted.");
    return;
  }
  if (archiveButton) {
    const id = archiveButton.dataset.archiveRecord;
    if (archiveButton.dataset.archived === "true") await state.workspace.unarchiveInterview(id);
    else await state.workspace.archiveInterview(id);
    await renderRegister();
    showToast(archiveButton.dataset.archived === "true" ? "Interview restored." : "Interview archived. No data was deleted.");
    return;
  }
  if (pageButton) {
    state.page = pageButton.dataset.page === "next" ? state.page + 1 : Math.max(1, state.page - 1);
    await renderRegister();
  }
}
function registerFilterChanged() {
  state.page = 1;
  state.filters = {
    moduleId: $("#filter-module").value,
    profileId: $("#filter-profile").value,
    purpose: $("#filter-purpose").value,
    status: $("#filter-status").value,
    archive: $("#filter-archive").value,
    dateFrom: $("#filter-from").value,
    dateTo: $("#filter-to").value
  };
  renderRegister().catch(error => showToast(error.message, true));
}
function bindUI() {
  $("#vault-form").addEventListener("submit", async event => {
    event.preventDefault();
    const button = $("#vault-submit");
    button.disabled = true;
    try {
      const passphrase = $("#vault-passphrase").value;
      await ensureWorkspaceReady();
      if ((!state.initialized || state.vaultAuthMode === "pin") && !/^[0-9]{4}$/.test(passphrase)) throw new Error("Enter exactly four digits.");
      if (state.initialized && state.vaultAuthMode !== "pin" && passphrase.length < 12) throw new Error("Enter the current Vault passphrase (at least 12 characters).");
      await unlockWorkspace(passphrase);
    } catch (error) {
      setVaultMessage(error.message || String(error), true);
    } finally { button.disabled = false; }
  });
  $("#vault-restore-form").addEventListener("submit", async event => {
    event.preventDefault();
    const button = $("#restore-vault-submit");
    button.disabled = true;
    $("#restore-vault-message").textContent = "Verifying encrypted backup and original Vault records…";
    try {
      await restoreWorkspaceBackup();
    } catch (error) {
      $("#restore-vault-message").textContent = error.message || String(error);
      $("#restore-vault-message").style.color = "#a33d3d";
    } finally {
      button.disabled = false;
    }
  });
  $("#mst-signature-file").addEventListener("change", async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    const status = $("#mst-signature-status");
    status.textContent = "Processing and encrypting MST signature…";
    status.style.color = "";
    try {
      const dataUrl = await signatureFileToDataUrl(file);
      const result = await state.workspace.setMSTInterviewerSignature(dataUrl);
      state.mstSignatureDataUrl = dataUrl;
      renderMSTSignaturePreview();
      status.textContent = "Signature encrypted in this Vault. Last saved: " + new Date(result.updatedAt).toLocaleString();
      showToast("MST interviewer signature saved in the encrypted Vault.");
    } catch (error) {
      status.textContent = "Signature save failed: " + (error.message || String(error));
      status.style.color = "#a33d3d";
    } finally {
      event.target.value = "";
    }
  });
  $("#pin-new-mode").addEventListener("change", () => {
    const pinMode = $("#pin-new-mode").value === "pin";
    const next = $("#pin-new-value");
    const confirm = $("#pin-confirm-value");
    for (const input of [next, confirm]) {
      input.inputMode = pinMode ? "numeric" : "text";
      input.pattern = pinMode ? "[0-9]{4}" : ".{12,}";
      input.maxLength = 256;
      input.minLength = pinMode ? 4 : 12;
      input.placeholder = pinMode ? "Exactly 4 digits" : "At least 12 characters";
    }
  });
  $("#vault-pin-form").addEventListener("submit", async event => {
    event.preventDefault();
    const message = $("#vault-pin-message");
    const current = $("#pin-current-credential").value;
    const next = $("#pin-new-value").value;
    const confirm = $("#pin-confirm-value").value;
    const mode = $("#pin-new-mode").value;
    try {
      if (mode === "pin" && !/^[0-9]{4}$/.test(next)) throw new Error("New Vault PIN must contain exactly four digits.");
      if (mode === "passphrase" && next.length < 12) throw new Error("New Vault passphrase must contain at least 12 characters.");
      if (next !== confirm) throw new Error("New Vault credentials do not match.");
      await state.workspace.changeUnlockCredential(current, next, mode);
      $("#pin-current-credential").value = "";
      $("#pin-new-value").value = "";
      $("#pin-confirm-value").value = "";
      state.vaultAuthMode = mode;
      message.style.color = "";
      message.textContent = mode === "pin"
        ? "Vault login changed to a four-digit PIN. Use it next time you unlock."
        : "Vault login changed to a 12-character-minimum passphrase. Use it next time you unlock.";
      showToast("Vault login method updated.");
    } catch (error) {
      message.style.color = "#a33d3d";
      message.textContent = error.message || String(error);
    }
  });
  $("#backup-form").addEventListener("submit", async event => {
    event.preventDefault();
    const button = $("#create-backup");
    button.disabled = true;
    $("#backup-message").textContent = "Authenticating Vault records and encrypting backup…";
    $("#backup-message").style.color = "";
    try {
      const passphrase = $("#backup-passphrase").value;
      if (passphrase.length < 12) throw new Error("Backup passphrase must contain at least 12 characters.");
      if (passphrase !== $("#backup-passphrase-confirm").value) throw new Error("Backup passphrases do not match.");
      const archive = await state.workspace.createBackup(passphrase);
      const blob = new Blob([archive], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "Unified-Seafarer-Vault-Backup-" + new Date().toISOString().slice(0, 10) + ".json";
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      $("#backup-passphrase").value = "";
      $("#backup-passphrase-confirm").value = "";
      $("#backup-message").textContent = "Encrypted backup created. Store the file and both passphrases securely and separately.";
      showToast("Encrypted Vault backup created.");
    } catch (error) {
      $("#backup-message").textContent = error.message || String(error);
      $("#backup-message").style.color = "#a33d3d";
    } finally { button.disabled = false; }
  });
  for (const moduleId of ["CE", "EOW", "OOW"]) {
    $("#guidance-file-" + moduleId.toLowerCase()).addEventListener("change", async event => {
      const file = event.target.files?.[0];
      if (!file) return;
      const status = $("#guidance-import-message");
      try {
        if (file.size > 100 * 1024 * 1024) throw new Error("Guidance file exceeds the 100 MB safety limit.");
        status.textContent = "Validating " + moduleId + " private Guidance against its public Question Bank…";
        status.style.color = "";
        const source = JSON.parse(await file.text());
        await importPrivateGuidanceFile(moduleId, source);
      } catch (error) {
        status.textContent = moduleId + " Guidance import failed: " + (error.message || String(error));
        status.style.color = "#a33d3d";
      } finally {
        event.target.value = "";
      }
    });
  }
  $("#guidance-import-mst").addEventListener("click", async () => {
    const button = $("#guidance-import-mst");
    const guidanceFile = $("#guidance-file-mst").files?.[0];
    const reviewFile = $("#guidance-review-mst").files?.[0];
    button.disabled = true;
    try {
      if (!guidanceFile || !reviewFile) {
        throw new Error("Select both the MST private Guidance JSON and its review index JSON.");
      }
      if (guidanceFile.size + reviewFile.size > 100 * 1024 * 1024) {
        throw new Error("Combined MST Guidance files exceed the 100 MB safety limit.");
      }
      $("#guidance-import-message").textContent = "Validating MST Guidance and its review index against all 658 approved questions…";
      $("#guidance-import-message").style.color = "";
      const [privateImport, reviewIndex] = await Promise.all([
        guidanceFile.text().then(JSON.parse),
        reviewFile.text().then(JSON.parse)
      ]);
      await importPrivateGuidanceFile("MST", { privateImport, reviewIndex });
      $("#guidance-file-mst").value = "";
      $("#guidance-review-mst").value = "";
    } catch (error) {
      $("#guidance-import-message").textContent = "MST Guidance import failed: " + (error.message || String(error));
      $("#guidance-import-message").style.color = "#a33d3d";
    } finally { button.disabled = false; }
  });
  $("#preview-er-migration").addEventListener("click", async () => {
    const button = $("#preview-er-migration");
    button.disabled = true;
    try {
      await inspectLegacyERVault();
    } catch (error) {
      $("#legacy-preview-message").textContent = error.message || String(error);
      $("#legacy-preview-message").style.color = "#a33d3d";
    } finally { button.disabled = false; }
  });
  $("#preview-mst-migration").addEventListener("click", async () => {
    const button = $("#preview-mst-migration");
    button.disabled = true;
    try {
      await inspectLegacyMSTVault();
    } catch (error) {
      $("#legacy-mst-preview-message").textContent = error.message || String(error);
      $("#legacy-mst-preview-message").style.color = "#a33d3d";
    } finally { button.disabled = false; }
  });
  $("#clear-legacy-preview").addEventListener("click", () => {
    clearLegacyMigrationMemory();
    $("#legacy-preview-message").textContent = "In-memory legacy preview cleared. The source ER Vault remains unchanged.";
  });
  $("#legacy-preview-items").addEventListener("change", event => {
    if (event.target.matches("[data-legacy-resolution]")) updateMigrationApplyAvailability();
  });
  $("#legacy-backup-file").addEventListener("change", updateMigrationApplyAvailability);
  $("#legacy-backup-passphrase").addEventListener("input", updateMigrationApplyAvailability);
  $("#legacy-migration-apply-form").addEventListener("submit", async event => {
    event.preventDefault();
    const button = $("#apply-legacy-migration");
    const lockButton = $("#lock-button");
    button.disabled = true;
    lockButton.disabled = true;
    $("#legacy-apply-message").textContent = "Verifying the pre-migration backup and committing the selected records atomically…";
    $("#legacy-apply-message").style.color = "";
    try {
      const source = state.legacyPreview?.source || "Legacy";
      const result = await commitLegacyERMigration();
      const summary =
        `${source} migration committed: ${result.importedCount} imported, ${result.replacedCount} replaced, ${result.copiedCount} copied, ${result.skippedCount} skipped; ${result.retainedAuxiliaryAssetCount} auxiliary asset(s) retained encrypted. Legacy ${source} source was not changed.`;
      $("#legacy-preview-message").textContent = summary;
      showToast(source + " migration committed and verified.");
    } catch (error) {
      $("#legacy-apply-message").textContent = error.message || String(error);
      $("#legacy-apply-message").style.color = "#a33d3d";
    } finally {
      lockButton.disabled = false;
      updateMigrationApplyAvailability();
    }
  });
  $("#lock-button").addEventListener("click", () => {
    clearTimeout(state.saveTimer);
    clearLegacyMigrationMemory();
    state.privateGuidance = {};
    state.privateGuidanceStatuses = null;
    state.mstSignatureDataUrl = null;
    state.workspace.lock();
    state.activeRecord = null;
    state.activeAdapter = null;
    // Remove candidate/interviewer values from the hidden document as well as application state.
    $("#register-list").replaceChildren();
    $("#register-search").value = "";
    $("#register-count").textContent = "0 interviews";
    $("#register-unavailable").textContent = "";
    $("#editor-content").replaceChildren();
    $("#editor-title").textContent = "Interview";
    $("#editor-meta").textContent = "";
    $("#editor-status").textContent = "";
    $("#guidance-import-message").textContent = "";
    renderMSTSignaturePreview();
    $("#mst-signature-status").textContent = "Vault locked. Signature remains encrypted and will be reloaded after unlock.";
    $("#app-screen").hidden = true;
    $("#vault-screen").hidden = false;
    $("#lock-button").hidden = true;
    $("#vault-state").textContent = "Vault locked";
    $("#vault-heading").textContent = "Unlock your interview Vault";
    $("#vault-description").textContent = "The Vault is locked. Encrypted records remain in this browser.";
    $("#vault-submit").textContent = "Unlock Vault";
    $("#vault-restore-form").hidden = true;
    state.initialized = true;
    showToast("Vault locked. In-memory register data was cleared.");
  });
  Array.from(document.querySelectorAll(".sidebar-link")).forEach(button => button.addEventListener("click", () => navigateDashboard(button.dataset.nav)));
  Array.from(document.querySelectorAll(".module-button")).forEach(button => button.addEventListener("click", () => openSelection(button.dataset.module)));
  $("#profile-select").addEventListener("change", updatePurposeChoices);
  $("#rank-select").addEventListener("change", updatePurposeChoices);
  $("#selection-close").addEventListener("click", closeSelection);
  $("#create-interview").addEventListener("click", () => createInterview().catch(error => showToast(error.message, true)));
  $("#refresh-register").addEventListener("click", () => renderRegister().catch(error => showToast(error.message, true)));
  $("#register-list").addEventListener("click", event => handleRegisterClick(event).catch(error => showToast(error.message, true)));
  $("#dashboard-view").addEventListener("click", event => {
    if (event.target.closest("[data-page]")) {
      handleRegisterClick(event).catch(error => showToast(error.message, true));
    }
  });
  $("#register-list").addEventListener("change", event => {
    const replacement = event.target.closest("[data-question-replacement]");
    if (replacement && replacement.value) {
      replaceQuestion(replacement.dataset.questionReplacement, replacement.value)
        .catch(error => showToast(error.message, true));
    }
  });
  $("#register-search").addEventListener("input", () => {
    state.page = 1;
    renderRegister().catch(error => showToast(error.message, true));
  });
  $("#filter-module").addEventListener("change", () => {
    populateRegisterProfileFilters();
    registerFilterChanged();
  });
  ["filter-profile", "filter-purpose", "filter-status", "filter-archive", "filter-from", "filter-to"].forEach(id =>
    $("#" + id).addEventListener("change", registerFilterChanged)
  );
  $("#filter-page-size").addEventListener("change", () => {
    state.pageSize = Number($("#filter-page-size").value);
    state.page = 1;
    renderRegister().catch(error => showToast(error.message, true));
  });
  $("#editor-back").addEventListener("click", () => saveAndReturn().catch(error => showToast(error.message, true)));
  $("#editor-content").addEventListener("input", event => {
    if (event.target.matches("[data-path]")) applyEditorField(event.target);
  });
  $("#editor-content").addEventListener("change", event => {
    const inspection = event.target.closest("[data-inspection]");
    if (inspection && state.activeRecord?.module === "CE") {
      const item = state.activeRecord.inspectionExperience[Number(inspection.dataset.inspection)];
      item.yes = inspection.value === "YES";
      item.no = inspection.value === "NO";
      queueSave();
      return;
    }
    const replacement = event.target.closest("[data-question-replacement]");
    if (replacement && replacement.value) {
      replaceQuestion(replacement.dataset.questionReplacement, replacement.value)
        .catch(error => showToast(error.message, true));
      return;
    }
    if (event.target.matches("[data-path]")) applyEditorField(event.target);
  });
  $("#editor-content").addEventListener("click", event => {
    const random = event.target.closest("[data-question-random]");
    if (random) replaceQuestion(random.dataset.questionRandom, "").catch(error => showToast(error.message, true));
  });
  $("#save-draft").addEventListener("click", () => {
    clearTimeout(state.saveTimer);
    saveCurrent(true).catch(error => showToast("Save failed: " + error.message, true));
  });
  $("#complete-interview").addEventListener("click", () => completeCurrent().catch(error => showToast("Could not complete interview: " + error.message, true)));
  $("#generate-report").addEventListener("click", () => generateReport().catch(error => showToast("Report generation failed: " + error.message, true)));
  $("#generate-word-report").addEventListener("click", () => {
    if (!state.activeRecord) return;
    clearTimeout(state.saveTimer);
    const exportReport = async () => {
      if (!readOnlyRecord(state.activeRecord)) await saveCurrent();
      await downloadWordReport(state.activeRecord);
      showToast("Editable Word report downloaded.");
    };
    exportReport().catch(error => showToast("Word report export failed: " + error.message, true));
  });
}

bindUI();
initialize();

// Register the online-only Service Worker from the same-origin module context.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js")
    .catch(error => console.warn("PWA service worker registration failed", error)));
}
