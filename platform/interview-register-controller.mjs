/**
 * Session-scoped Interview Register controller.
 * Repository listAll() must return decrypted records only while Vault is unlocked.
 */
import { buildInterviewRegister, queryInterviewRegister } from "./interview-register.mjs";

export function createInterviewRegisterController({ registry, repository, lifecycle }) {
  if (!registry || typeof registry.get !== "function") throw new TypeError("A module registry is required.");
  if (typeof repository?.listAll !== "function") throw new TypeError("Repository must implement listAll().");
  if (!lifecycle || typeof lifecycle.open !== "function") {
    throw new TypeError("Interview lifecycle with open() is required.");
  }

  let unlocked = false;
  let entries = Object.freeze([]);
  let indexedCount = 0;
  let unavailableCount = 0;
  let searchText = "";
  let filters = Object.freeze({});

  function assertUnlocked() {
    if (!unlocked) throw new Error("Vault must be unlocked to access the Interview Register.");
  }
  function clear() {
    unlocked = false;
    entries = Object.freeze([]);
    indexedCount = 0;
    unavailableCount = 0;
    searchText = "";
    filters = Object.freeze({});
  }

  return Object.freeze({
    async unlock() {
      unlocked = true;
      try { return await this.refresh(); }
      catch (error) { clear(); throw error; }
    },
    async refresh() {
      assertUnlocked();
      const records = await repository.listAll();
      const result = await buildInterviewRegister(records, registry);
      entries = result.entries;
      indexedCount = result.indexedCount;
      unavailableCount = result.unavailableCount;
      return this.snapshot();
    },
    setQuery(nextSearch, nextFilters = {}) {
      assertUnlocked();
      searchText = String(nextSearch ?? "");
      filters = Object.freeze({ ...nextFilters });
      return this.query();
    },
    query() {
      assertUnlocked();
      return queryInterviewRegister(entries, { ...filters, search: searchText });
    },
    snapshot() {
      assertUnlocked();
      const activeEntries = entries.filter(entry => !entry.unavailable && !entry.archivedAt);
      return Object.freeze({
        indexedCount, unavailableCount, totalStoredEntries: entries.length,
        draftCount: activeEntries.filter(entry => entry.status === "Draft").length,
        completedCount: activeEntries.filter(entry => entry.status === "Completed").length,
        archivedCount: entries.filter(entry => !entry.unavailable && Boolean(entry.archivedAt)).length,
        unavailableEntries: Object.freeze(entries.filter(entry => entry.unavailable)),
        searchText, filters,
        result: queryInterviewRegister(entries, { ...filters, search: searchText })
      });
    },
    async open(id) {
      assertUnlocked();
      const record = await lifecycle.open(id);
      if (!record) return null;
      const adapter = registry.get(record.module);
      if (!adapter) throw new Error(`No module adapter for ${record.module}.`);
      return Object.freeze({ moduleId: record.module, adapter, record });
    },
    async delete(id) {
      assertUnlocked();
      if (typeof lifecycle.delete !== "function") throw new TypeError("Interview lifecycle does not support permanent deletion.");
      const result = await lifecycle.delete(id);
      await this.refresh();
      return result;
    },
    async archive(id) {
      assertUnlocked();
      if (typeof lifecycle.archive !== "function") throw new TypeError("Interview lifecycle does not support archive.");
      const record = await lifecycle.archive(id);
      await this.refresh();
      return record;
    },
    async unarchive(id) {
      assertUnlocked();
      if (typeof lifecycle.unarchive !== "function") throw new TypeError("Interview lifecycle does not support unarchive.");
      const record = await lifecycle.unarchive(id);
      await this.refresh();
      return record;
    },
    lock() { clear(); }
  });
}
