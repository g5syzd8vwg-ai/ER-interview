/**
 * Composition root for the unified Seafarer Interview workspace.
 *
 * This connects the four audited module adapters to the isolated encrypted
 * Vault, shared lifecycle and session-scoped Interview Register. It does not
 * touch legacy ER/MST stores or attach itself to the legacy production UI.
 */

import { createSeafarerModuleRegistry } from "./create-seafarer-module-registry.mjs";
import { createUnifiedVaultRepository } from "./unified-vault.mjs";
import { createInterviewLifecycle } from "./interview-lifecycle.mjs";
import { createInterviewRegisterController } from "./interview-register-controller.mjs";
import { prepareLegacyMigrationBatch } from "./legacy-migration-apply.mjs";
import { previewERMigration, previewMSTMigration } from "./legacy-migration-preview.mjs";
import {
  PRIVATE_GUIDANCE_MODULES,
  validatePrivateGuidanceImport
} from "./private-guidance.mjs";
import {
  createUnifiedVaultBackup,
  inspectUnifiedVaultBackup,
  restoreUnifiedVaultBackup
} from "./unified-vault-backup.mjs";

const MST_SIGNATURE_ASSET_ID = "report-signature:MST";
const MST_SIGNATURE_FORMAT = "UNIFIED-MST-INTERVIEWER-SIGNATURE";
function validateMSTSignatureDataUrl(value) {
  if (typeof value !== "string" || value.length > 4_000_000 ||
      !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new TypeError("MST signature must be a PNG data URL within the 3 MB source-image limit.");
  }
  return value;
}

export function createUnifiedInterviewWorkspace({
  questionBanks,
  reportRenderers = {},
  random = Math.random,
  idFactory,
  clock = () => new Date(),
  dbName,
  indexedDBProvider,
  cryptoProvider
} = {}) {
  const registry = createSeafarerModuleRegistry({
    questionBanks,
    reportRenderers,
    random,
    idFactory
  });
  const repositoryOptions = {
    registry,
    clock
  };
  if (dbName !== undefined) repositoryOptions.dbName = dbName;
  if (indexedDBProvider !== undefined) repositoryOptions.indexedDBProvider = indexedDBProvider;
  if (cryptoProvider !== undefined) repositoryOptions.cryptoProvider = cryptoProvider;

  const repository = createUnifiedVaultRepository(repositoryOptions);
  const lifecycle = createInterviewLifecycle({ registry, repository, clock });
  const register = createInterviewRegisterController({ registry, repository, lifecycle });
  let closed = false;

  function assertOpen() {
    if (closed) throw new Error("Unified interview workspace is closed.");
  }

  return Object.freeze({
    registry,
    repository,
    lifecycle,
    register,

    get isUnlocked() {
      return repository.isUnlocked;
    },

    async getStatus() {
      assertOpen();
      return repository.getStatus();
    },

    async createBackup(passphrase) {
      assertOpen();
      return createUnifiedVaultBackup(repository, passphrase);
    },

    async importPrivateGuidance(moduleId, sourcePayload) {
      assertOpen();
      if (!repository.isUnlocked) throw new Error("Unlock the Unified Vault before importing private Guidance.");
      const validated = validatePrivateGuidanceImport(moduleId, sourcePayload, questionBanks);
      const stored = await repository.putPrivateAsset({
        id: validated.assetId,
        module: moduleId,
        schemaVersion: 1,
        payload: validated.payload
      });
      return Object.freeze({
        moduleId,
        count: validated.count,
        reviewStatus: validated.reviewStatus,
        updatedAt: stored.updatedAt
      });
    },

    async setMSTInterviewerSignature(dataUrl) {
      assertOpen();
      if (!repository.isUnlocked) throw new Error("Unlock the Unified Vault before saving the MST signature.");
      const validatedDataUrl = validateMSTSignatureDataUrl(dataUrl);
      const stored = await repository.putPrivateAsset({
        id: MST_SIGNATURE_ASSET_ID,
        module: "MST",
        schemaVersion: 1,
        payload: {
          format: MST_SIGNATURE_FORMAT,
          version: 1,
          dataUrl: validatedDataUrl
        }
      });
      return Object.freeze({ updatedAt: stored.updatedAt });
    },

    async getMSTInterviewerSignature() {
      assertOpen();
      if (!repository.isUnlocked) throw new Error("Unlock the Unified Vault before loading the MST signature.");
      const asset = await repository.getPrivateAsset(MST_SIGNATURE_ASSET_ID);
      if (!asset) return null;
      if (asset.module !== "MST" || asset.schemaVersion !== 1 ||
          asset.payload?.format !== MST_SIGNATURE_FORMAT || asset.payload?.version !== 1) {
        throw new Error("Stored MST interviewer signature has an unsupported format.");
      }
      return Object.freeze({
        dataUrl: validateMSTSignatureDataUrl(asset.payload.dataUrl),
        updatedAt: asset.updatedAt
      });
    },

    async listRetainedMSTAuxiliary() {
      assertOpen();
      if (!repository.isUnlocked) throw new Error("Unlock the Unified Vault before listing retained MST legacy assets.");
      const metadata = await repository.listPrivateAssetMetadata();
      return Object.freeze(metadata
        .filter(asset => asset.id === "legacy-mst-retained:bank" || asset.id === "legacy-mst-retained:settings")
        .map(asset => Object.freeze({
          sourceKey: asset.id.slice("legacy-mst-retained:".length),
          updatedAt: asset.updatedAt,
          encrypted: true,
          activation: "retained_only_not_applied"
        })));
    },

    async getRetainedMSTAuxiliary(sourceKey) {
      assertOpen();
      if (!repository.isUnlocked) throw new Error("Unlock the Unified Vault before reading retained MST legacy assets.");
      if (!["bank", "settings"].includes(sourceKey)) throw new Error("Unknown retained MST auxiliary source key.");
      const asset = await repository.getPrivateAsset("legacy-mst-retained:" + sourceKey);
      if (!asset) return null;
      if (asset.module !== "MST" || asset.schemaVersion !== 1 ||
          asset.payload?.format !== "UNIFIED-LEGACY-MST-AUXILIARY-RETENTION" ||
          asset.payload?.sourceKey !== sourceKey ||
          asset.payload?.activation !== "retained_only_not_applied") {
        throw new Error("Retained MST auxiliary asset metadata is invalid.");
      }
      return asset;
    },

    async getPrivateGuidance(moduleId) {
      assertOpen();
      if (!repository.isUnlocked) throw new Error("Unlock the Unified Vault before loading private Guidance.");
      if (!PRIVATE_GUIDANCE_MODULES.includes(moduleId)) throw new Error("Unknown private Guidance module: " + moduleId);
      const asset = await repository.getPrivateAsset("private-guidance:" + moduleId);
      if (!asset) return null;
      if (asset.module !== moduleId || asset.schemaVersion !== 1) {
        throw new Error("Private Guidance Vault metadata does not match module " + moduleId + ".");
      }
      return validatePrivateGuidanceImport(moduleId, asset.payload, questionBanks).index;
    },

    async listPrivateGuidanceStatus() {
      assertOpen();
      if (!repository.isUnlocked) throw new Error("Unlock the Unified Vault before listing private Guidance.");
      const results = [];
      for (const moduleId of PRIVATE_GUIDANCE_MODULES) {
        const asset = await repository.getPrivateAsset("private-guidance:" + moduleId);
        if (!asset) {
          results.push(Object.freeze({ moduleId, imported: false, count: 0 }));
          continue;
        }
        if (asset.module !== moduleId || asset.schemaVersion !== 1) {
          results.push(Object.freeze({ moduleId, imported: false, count: 0, invalid: true }));
          continue;
        }
        try {
          const validated = validatePrivateGuidanceImport(moduleId, asset.payload, questionBanks);
          results.push(Object.freeze({
            moduleId,
            imported: true,
            count: validated.count,
            reviewStatus: validated.reviewStatus,
            updatedAt: asset.updatedAt
          }));
        } catch {
          results.push(Object.freeze({ moduleId, imported: false, count: 0, invalid: true }));
        }
      }
      return Object.freeze(results);
    },

    async restoreBackup(source, backupPassphrase, vaultPassphrase) {
      assertOpen();
      if (repository.isUnlocked) throw new Error("Lock the Vault before restoring a backup.");
      const verified = await inspectUnifiedVaultBackup(source, backupPassphrase);
      const result = await restoreUnifiedVaultBackup(repository, verified, vaultPassphrase);
      try {
        await register.unlock();
      } catch (error) {
        repository.lock();
        throw error;
      }
      return Object.freeze({ ...result, backupCreatedAt: verified.createdAt });
    },

    async previewERMigration(legacyObjects) {
      assertOpen();
      if (!repository.isUnlocked) throw new Error("Unlock the Unified Vault before previewing an ER migration.");
      const targetRecords = await repository.listAll();
      return previewERMigration({ legacyObjects, registry, targetRecords });
    },

    async previewMSTMigration(snapshot) {
      assertOpen();
      if (!repository.isUnlocked) throw new Error("Unlock the Unified Vault before previewing an MST migration.");
      const targetRecords = await repository.listAll();
      return previewMSTMigration({ snapshot, registry, targetRecords });
    },

    async prepareLegacyMigration({ preview, resolutions, migrationId, sourceDigest, idFactory = null }) {
      assertOpen();
      if (!repository.isUnlocked) throw new Error("Unlock the Unified Vault before preparing a migration.");
      const secureIdFactory = idFactory || (() => {
        if (typeof globalThis.crypto?.randomUUID !== "function") {
          throw new Error("A secure UUID generator is required for Import as Copy.");
        }
        return "copy-" + globalThis.crypto.randomUUID();
      });
      return prepareLegacyMigrationBatch({
        preview,
        resolutions,
        registry,
        migrationId,
        sourceDigest,
        idFactory: secureIdFactory
      });
    },

    async applyLegacyMigrationBatch(batch, preMigrationBackup, backupPassphrase) {
      assertOpen();
      if (!repository.isUnlocked) throw new Error("Unlock the Unified Vault before applying a migration.");
      const verified = await inspectUnifiedVaultBackup(preMigrationBackup, backupPassphrase);
      const result = await repository.applyMigrationBatch(batch, verified.snapshot);
      await register.refresh();
      return Object.freeze({ ...result, backupCreatedAt: verified.createdAt });
    },

    async createVault(passphrase) {
      assertOpen();
      const metadata = await repository.createVault(passphrase);
      await register.unlock();
      return metadata;
    },

    async unlockVault(passphrase) {
      assertOpen();
      await repository.unlockVault(passphrase);
      try {
        return await register.unlock();
      } catch (error) {
        repository.lock();
        throw error;
      }
    },

    async changeUnlockPin(currentPassphrase, newPin) {
      assertOpen();
      return repository.changeUnlockPin(currentPassphrase, newPin);
    },
    async changeUnlockCredential(currentCredential, newCredential, newMode) {
      assertOpen();
      return repository.changeUnlockCredential(currentCredential, newCredential, newMode);
    },

    lock() {
      register.lock();
      repository.lock();
    },

    async createInterview(options) {
      assertOpen();
      if (!repository.isUnlocked) throw new Error("Vault must be unlocked before creating an interview.");
      const record = await lifecycle.create(options);
      await register.refresh();
      return record;
    },

    async updateInterview(id, patch) {
      assertOpen();
      const record = await lifecycle.update(id, patch);
      await register.refresh();
      return record;
    },

    async completeInterview(id) {
      assertOpen();
      const record = await lifecycle.complete(id);
      await register.refresh();
      return record;
    },

    async openInterview(id) {
      assertOpen();
      return register.open(id);
    },

    async replaceQuestion(id, sectionNumber, questionId = "") {
      assertOpen();
      if (!repository.isUnlocked) throw new Error("Vault must be unlocked before replacing a question.");
      const opened = await register.open(id);
      if (!opened) throw new Error("Interview not found: " + id);
      const { record, adapter } = opened;
      if (record.status !== "Draft") throw new Error("Completed interviews are read-only.");
      if (record.archivedAt) throw new Error("Archived interviews must be restored before editing.");
      if (typeof adapter.replaceQuestion !== "function") {
        throw new Error("Question replacement is not supported by module " + record.module + ".");
      }
      const next = await adapter.replaceQuestion(record, sectionNumber, questionId);
      next.updatedAt = clock().toISOString();
      await adapter.validateRecord(next);
      await repository.update(id, next);
      await register.refresh();
      return next;
    },

    async deleteInterview(id) {
      assertOpen();
      return register.delete(id);
    },

    async archiveInterview(id) {
      assertOpen();
      return register.archive(id);
    },

    async unarchiveInterview(id) {
      assertOpen();
      return register.unarchive(id);
    },

    async refreshRegister() {
      assertOpen();
      return register.refresh();
    },

    async renderReport(id, options = {}) {
      assertOpen();
      const opened = await register.open(id);
      if (!opened) throw new Error("Interview not found: " + id);
      return opened.adapter.renderReport(opened.record, options);
    },

    async close() {
      if (closed) return;
      register.lock();
      await repository.close();
      closed = true;
    }
  });
}
