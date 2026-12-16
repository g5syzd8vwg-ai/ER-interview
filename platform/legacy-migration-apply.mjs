/**
 * Validates explicit owner choices and prepares an immutable migration batch.
 *
 * This module performs no persistence and has no access to legacy databases.
 * Only records already validated by the read-only preview can be prepared.
 */

const RESOLUTIONS = new Set(["import", "replace_existing", "import_as_copy", "cancel"]);

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function clone(value) { return structuredClone(value); }
function requireNonEmpty(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(label + " must be a non-empty string.");
}
function createCopyId(idFactory, sourceId, usedIds) {
  const id = idFactory();
  requireNonEmpty(id, "Copy ID");
  if (id === sourceId || usedIds.has(id)) throw new Error("Migration copy ID is not unique.");
  usedIds.add(id);
  return id;
}

/**
 * @param {object} options
 * @param {object} options.preview A read-only ER or MST migration preview.
 * @param {object} options.resolutions Exact sourceId -> explicit resolution map.
 * @param {object} options.registry The target module registry.
 * @param {string} options.migrationId Stable idempotency key.
 * @param {string} options.sourceDigest Digest of the decrypted source snapshot.
 * @param {() => string} options.idFactory Secure ID factory for Import as Copy.
 * @param {Array<object>} options.targetRecords Records present when the preview was made.
 */
export async function prepareLegacyMigrationBatch({
  preview,
  resolutions,
  registry,
  migrationId,
  sourceDigest,
  idFactory
} = {}) {
  if (!isObject(preview) || preview.readOnly !== true ||
      !["ER", "MST"].includes(preview.source) || !Array.isArray(preview.items)) {
    throw new Error("A valid read-only ER or MST migration preview is required.");
  }
  const auxiliaryAssets = [];
  if (preview.source === "MST") {
    const keys = Array.isArray(preview.auxiliaryKeys) ? [...preview.auxiliaryKeys] : [];
    const auxiliary = isObject(preview.auxiliary) ? preview.auxiliary : {};
    const actualKeys = Object.keys(auxiliary).sort();
    const expectedKeys = [...keys].sort();
    if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys) ||
        keys.some(key => !["bank", "settings"].includes(key))) {
      throw new Error("MST auxiliary preview is incomplete or contains unsupported source keys.");
    }
    let totalBytes = 0;
    for (const sourceKey of keys) {
      const value = auxiliary[sourceKey];
      const serialized = JSON.stringify(value);
      if (serialized === undefined) throw new Error("MST auxiliary payload is not JSON serializable: " + sourceKey);
      const size = new TextEncoder().encode(serialized).length;
      if (size > 16 * 1024 * 1024) throw new Error("MST auxiliary payload exceeds the 16 MB per-asset limit: " + sourceKey);
      totalBytes += size;
      auxiliaryAssets.push(Object.freeze({
        id: "legacy-mst-retained:" + sourceKey,
        module: "MST",
        schemaVersion: 1,
        payload: Object.freeze({
          format: "UNIFIED-LEGACY-MST-AUXILIARY-RETENTION",
          version: 1,
          sourceKey,
          sourceSchemaVersion: 1,
          sourceDigest,
          activation: "retained_only_not_applied",
          retainedPayload: JSON.parse(serialized)
        })
      }));
    }
    if (totalBytes > 24 * 1024 * 1024) {
      throw new Error("Combined MST auxiliary payloads exceed the 24 MB retention limit.");
    }
  }
  if (!isObject(resolutions)) throw new TypeError("Explicit per-record migration resolutions are required.");
  if (!registry || typeof registry.get !== "function") throw new TypeError("A target module registry is required.");
  requireNonEmpty(migrationId, "Migration ID");
  requireNonEmpty(sourceDigest, "Source digest");
  if (migrationId.length > 200 || sourceDigest.length > 256) {
    throw new Error("Migration identifier or source digest exceeds the supported length.");
  }
  if (typeof idFactory !== "function") throw new TypeError("A secure copy ID factory is required.");

  const sourceIds = new Set(preview.items.map(item => item.sourceId));
  if (sourceIds.size !== preview.items.length || sourceIds.has("")) {
    throw new Error("Migration preview contains missing or duplicate source IDs.");
  }
  for (const key of Object.keys(resolutions)) {
    if (!sourceIds.has(key)) throw new Error("Resolution supplied for an unknown source record: " + key + ".");
  }

  const targetIds = new Set();
  const usedIds = new Set();
  const entries = [];
  const counts = { import: 0, replaceExisting: 0, importAsCopy: 0, skipped: 0, needsReview: 0 };

  for (const item of preview.items) {
    const sourceId = item.sourceId;
    if (targetIds.has(sourceId)) throw new Error("Duplicate source ID in migration preview: " + sourceId);
    targetIds.add(sourceId);

    const resolution = resolutions[sourceId];
    if (!RESOLUTIONS.has(resolution)) {
      throw new Error("An explicit supported resolution is required for source record " + sourceId + ".");
    }
    if (item.status === "needs_review") {
      if (resolution !== "cancel") {
        throw new Error("Records requiring manual review cannot be migrated: " + sourceId + ".");
      }
      counts.needsReview += 1;
      counts.skipped += 1;
      entries.push(Object.freeze({ sourceId, sourceKey: item.sourceKey, moduleId: item.moduleId, resolution: "cancel", targetId: "" }));
      continue;
    }
    if (!["ready", "conflict"].includes(item.status) || !isObject(item.preparedRecord)) {
      throw new Error("Migration preview item is not eligible for import: " + sourceId + ".");
    }
    requireNonEmpty(item.sourceKey, "Legacy source key");
    const expectedSourceKey = preview.source === "MST"
      ? "interview:" + sourceId
      : item.sourceKey;
    if (preview.source === "MST" && item.sourceKey !== expectedSourceKey) {
      throw new Error("MST source key does not match the interview ID: " + sourceId + ".");
    }
    if (preview.source === "ER" && item.sourceKey !== sourceId &&
        item.sourceKey !== "interview:" + sourceId) {
      throw new Error("ER source key does not match the interview ID: " + sourceId + ".");
    }

    const record = clone(item.preparedRecord);
    if (record.id !== sourceId || record.module !== item.moduleId) {
      throw new Error("Prepared migration record identity does not match preview metadata: " + sourceId + ".");
    }
    if ((preview.source === "ER" && !["CE", "EOW"].includes(item.moduleId)) ||
        (preview.source === "MST" && item.moduleId !== "MST")) {
      throw new Error("Migration source cannot import module " + item.moduleId + ".");
    }
    const adapter = registry.get(item.moduleId);
    if (!adapter || typeof adapter.validateRecord !== "function") {
      throw new Error("Missing target module adapter for " + item.moduleId + ".");
    }
    await adapter.validateRecord(record);

    if (resolution === "cancel") {
      counts.skipped += 1;
      entries.push(Object.freeze({ sourceId, sourceKey: item.sourceKey, moduleId: item.moduleId, resolution, targetId: "" }));
      continue;
    }
    if (item.status === "ready" && resolution !== "import") {
      throw new Error("Source record " + sourceId + " has no target conflict; only Import or Cancel is valid.");
    }
    if (item.status === "conflict" && !["replace_existing", "import_as_copy"].includes(resolution)) {
      throw new Error("Source record " + sourceId + " has a target conflict; choose Replace Existing, Import as Copy or Cancel.");
    }

    let targetId = sourceId;
    if (resolution === "import_as_copy") {
      targetId = createCopyId(idFactory, sourceId, usedIds);
      record.id = targetId;
      await adapter.validateRecord(record);
      counts.importAsCopy += 1;
    } else if (resolution === "replace_existing") {
      counts.replaceExisting += 1;
    } else {
      counts.import += 1;
    }
    if (usedIds.has(targetId) && resolution !== "import_as_copy") {
      throw new Error("Duplicate target ID in prepared migration batch: " + targetId);
    }
    usedIds.add(targetId);
    entries.push(Object.freeze({
      sourceId,
      sourceKey: item.sourceKey,
      moduleId: item.moduleId,
      resolution,
      targetId,
      record
    }));
  }

  const executable = entries.filter(entry => entry.record);
  return Object.freeze({
    format: "UNIFIED-SEAFARER-MIGRATION-BATCH",
    version: 1,
    migrationId,
    source: preview.source,
    sourceDigest,
    preparedAt: new Date().toISOString(),
    counts: Object.freeze({
      ...counts,
      total: preview.items.length,
      executable: executable.length,
      retainedAuxiliaryAssetCount: auxiliaryAssets.length
    }),
    entries: Object.freeze(executable.map(entry => Object.freeze({ ...entry, record: Object.freeze(entry.record) }))),
    auxiliaryAssets: Object.freeze(auxiliaryAssets),
    skippedEntries: Object.freeze(entries.filter(entry => !entry.record))
  });
}
