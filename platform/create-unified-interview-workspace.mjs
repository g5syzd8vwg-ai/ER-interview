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
  createUnifiedVaultBackup,
  inspectUnifiedVaultBackup,
  restoreUnifiedVaultBackup
} from "./unified-vault-backup.mjs";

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
