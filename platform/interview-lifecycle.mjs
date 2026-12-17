/**
 * Module-neutral interview lifecycle coordinator.
 *
 * Persistence is injected. Domain validation and report rendering are delegated
 * to the selected module adapter. No question selection or scoring is performed
 * in this layer.
 */

const ALLOWED_STATES = new Set(["Draft", "Completed"]);

function requireFunction(target, name, label) {
  if (typeof target?.[name] !== "function") {
    throw new TypeError(`${label} must implement ${name}().`);
  }
}

function assertRecord(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    throw new TypeError("Interview record must be an object.");
  }
  if (typeof record.id !== "string" || !record.id) {
    throw new TypeError("Interview record must have a stable id.");
  }
  if (typeof record.module !== "string" || !record.module) {
    throw new TypeError("Interview record must identify its module.");
  }
  if (!ALLOWED_STATES.has(record.status)) {
    throw new Error(`Unsupported interview status: ${record.status}`);
  }
}

/**
 * @param {{registry: object, repository: object, clock?: () => Date}} options
 * repository contract: insert(record), get(id), update(id, patch)
 */
export function createInterviewLifecycle({ registry, repository, clock = () => new Date() }) {
  if (!registry || typeof registry.get !== "function") {
    throw new TypeError("A module registry is required.");
  }
  for (const method of ["insert", "get", "update"]) {
    requireFunction(repository, method, "Interview repository");
  }

  return Object.freeze({
    async create({ moduleId, profileId, purpose, initialData = {} }) {
      const adapter = registry.get(moduleId);
      if (!adapter) throw new Error(`Unknown module: ${moduleId}`);
      const profile = registry.resolveProfile(moduleId, profileId);
      const resolvedPurpose = adapter.resolvePurpose({ profile, purpose });
      const now = clock().toISOString();
      const record = await adapter.createDraft({
        profile,
        purpose: resolvedPurpose,
        initialData,
        now
      });
      assertRecord(record);
      if (record.module !== moduleId) throw new Error("Adapter returned a record for a different module.");
      if (record.profileId !== profileId) throw new Error("Adapter returned a record for a different profile.");
      if (record.status !== "Draft") throw new Error("New interviews must start in Draft status.");
      await adapter.validateRecord(record);
      await repository.insert(record);
      return record;
    },

    async open(id) {
      const record = await repository.get(id);
      if (!record) return null;
      assertRecord(record);
      const adapter = registry.get(record.module);
      if (!adapter) throw new Error(`No adapter registered for stored module: ${record.module}`);
      await adapter.validateRecord(record);
      return record;
    },

    async update(id, patch) {
      if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
        throw new TypeError("Interview update must be an object.");
      }
      if (["id", "module", "profileId", "status", "createdAt", "archivedAt"].some(key => key in patch)) {
        throw new Error("Identity, module, profile, status and createdAt are lifecycle-controlled fields.");
      }
      const current = await this.open(id);
      if (!current) throw new Error(`Interview not found: ${id}`);
      if (current.archivedAt) throw new Error("Archived interviews must be unarchived before editing.");
      const adapter = registry.get(current.module);
      const next = { ...current, ...patch, updatedAt: clock().toISOString() };
      await adapter.validateRecord(next);
      await repository.update(id, next);
      return next;
    },

    async delete(id) {
      const current = await this.open(id);
      if (!current) throw new Error(`Interview not found: ${id}`);
      requireFunction(repository, "delete", "Interview repository");
      await repository.delete(id);
      return Object.freeze({ id, deleted: true });
    },

    async archive(id) {
      const current = await this.open(id);
      if (!current) throw new Error(`Interview not found: ${id}`);
      if (current.archivedAt) return current;
      const adapter = registry.get(current.module);
      const next = { ...current, archivedAt: clock().toISOString(), updatedAt: clock().toISOString() };
      await adapter.validateRecord(next);
      await repository.update(id, next);
      return next;
    },

    async unarchive(id) {
      const current = await this.open(id);
      if (!current) throw new Error(`Interview not found: ${id}`);
      if (!current.archivedAt) return current;
      const adapter = registry.get(current.module);
      const next = { ...current, archivedAt: null, updatedAt: clock().toISOString() };
      await adapter.validateRecord(next);
      await repository.update(id, next);
      return next;
    },

    async complete(id) {
      const current = await this.open(id);
      if (!current) throw new Error(`Interview not found: ${id}`);
      if (current.archivedAt) throw new Error("Archived interviews must be unarchived before completion.");
      if (current.status !== "Draft") throw new Error("Only Draft interviews can be completed.");
      const adapter = registry.get(current.module);
      await adapter.validateRecord(current);
      const next = { ...current, status: "Completed", updatedAt: clock().toISOString() };
      await adapter.validateRecord(next);
      await repository.update(id, next);
      return next;
    }
  });
}
