/**
 * Unified Seafarer platform module registry.
 *
 * This registry describes module adapters; it does not contain question-bank,
 * assessment, scoring, Guidance, or report logic.
 */

const REQUIRED_ADAPTER_METHODS = Object.freeze([
  "createDraft",
  "validateRecord",
  "renderReport",
  "projectRegisterEntry"
]);

function assertNonEmpty(value, label) {
  if (typeof value !== "string" || !value.trim()) {
    throw new TypeError(`${label} must be a non-empty string.`);
  }
}

function validateAdapter(adapter) {
  if (!adapter || typeof adapter !== "object") {
    throw new TypeError("Module adapter must be an object.");
  }
  assertNonEmpty(adapter.moduleId, "moduleId");
  assertNonEmpty(adapter.label, "label");
  assertNonEmpty(adapter.department, "department");
  if (!Array.isArray(adapter.profiles) || adapter.profiles.length === 0) {
    throw new TypeError(`${adapter.moduleId}: profiles must be a non-empty array.`);
  }
  const ids = new Set();
  for (const profile of adapter.profiles) {
    assertNonEmpty(profile?.id, "profile.id");
    assertNonEmpty(profile?.label, "profile.label");
    if (ids.has(profile.id)) throw new Error(`${adapter.moduleId}: duplicate profile ID ${profile.id}.`);
    ids.add(profile.id);
  }
  for (const method of REQUIRED_ADAPTER_METHODS) {
    if (typeof adapter[method] !== "function") {
      throw new TypeError(`${adapter.moduleId}: adapter must implement ${method}().`);
    }
  }
  if (typeof adapter.resolvePurpose !== "function") {
    throw new TypeError(`${adapter.moduleId}: adapter must implement resolvePurpose().`);
  }
}

/**
 * Create an isolated registry. Registration is explicit; no module is inferred
 * from a filename, rank label, or question-bank contents.
 */
export function createModuleRegistry() {
  const adapters = new Map();

  return Object.freeze({
    register(adapter) {
      validateAdapter(adapter);
      if (adapters.has(adapter.moduleId)) {
        throw new Error(`Module already registered: ${adapter.moduleId}`);
      }
      adapters.set(adapter.moduleId, Object.freeze({
        ...adapter,
        profiles: Object.freeze(adapter.profiles.map(profile => Object.freeze({ ...profile })))
      }));
      return this;
    },

    get(moduleId) {
      return adapters.get(moduleId) ?? null;
    },

    list() {
      return [...adapters.values()];
    },

    resolveProfile(moduleId, profileId) {
      const adapter = adapters.get(moduleId);
      if (!adapter) throw new Error(`Unknown module: ${moduleId}`);
      const profile = adapter.profiles.find(item => item.id === profileId);
      if (!profile) throw new Error(`Unknown profile ${profileId} for module ${moduleId}`);
      return profile;
    }
  });
}
