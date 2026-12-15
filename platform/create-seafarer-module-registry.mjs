/**
 * Constructs the four audited module adapters from explicitly supplied banks.
 *
 * This is the executable module composition boundary. It does not open Vault,
 * initialize persistence, migrate legacy data, or connect the production UI.
 */

import { createModuleRegistry } from "./module-registry.mjs";
import { createCEAdapter } from "../modules/ce/adapter.mjs";
import { createEOWAdapter } from "../modules/eow/adapter.mjs";
import { createOOWAdapter } from "../modules/oow/adapter.mjs";
import { createMSTAdapter } from "../modules/mst/adapter.mjs";

const MODULES = Object.freeze(["CE", "EOW", "OOW", "MST"]);

function assertBanks(questionBanks) {
  if (!questionBanks || typeof questionBanks !== "object" || Array.isArray(questionBanks)) {
    throw new TypeError("questionBanks must explicitly supply the four public module banks.");
  }
  for (const moduleId of MODULES) {
    if (!questionBanks[moduleId] || typeof questionBanks[moduleId] !== "object") {
      throw new Error(`Missing public Question Bank for module ${moduleId}.`);
    }
  }
}

function assertRenderers(reportRenderers) {
  if (reportRenderers == null) return {};
  if (typeof reportRenderers !== "object" || Array.isArray(reportRenderers)) {
    throw new TypeError("reportRenderers must be a module-keyed object.");
  }
  for (const [moduleId, renderer] of Object.entries(reportRenderers)) {
    if (!MODULES.includes(moduleId)) throw new Error(`Unknown report renderer module: ${moduleId}`);
    if (renderer != null && typeof renderer !== "function") {
      throw new TypeError(`Report renderer for ${moduleId} must be a function.`);
    }
  }
  return reportRenderers;
}

/**
 * @param {object} options
 * @param {{CE:object,EOW:object,OOW:object,MST:object}} options.questionBanks
 * @param {object} [options.reportRenderers] Test/runtime overrides keyed by module ID.
 * @param {() => number} [options.random]
 * @param {() => string} [options.idFactory]
 */
export function createSeafarerModuleRegistry({
  questionBanks,
  reportRenderers = {},
  random = Math.random,
  idFactory
} = {}) {
  assertBanks(questionBanks);
  const renderers = assertRenderers(reportRenderers);
  if (typeof random !== "function") throw new TypeError("random must be a function.");
  if (idFactory !== undefined && typeof idFactory !== "function") {
    throw new TypeError("idFactory must be a function.");
  }

  const common = { random };
  if (idFactory) common.idFactory = idFactory;

  return createModuleRegistry()
    .register(createCEAdapter({
      ...common,
      questionBank: questionBanks.CE,
      reportRenderer: renderers.CE ?? null
    }))
    .register(createEOWAdapter({
      ...common,
      questionBank: questionBanks.EOW,
      reportRenderer: renderers.EOW ?? null
    }))
    .register(createOOWAdapter({
      ...common,
      questionBank: questionBanks.OOW,
      reportRenderer: renderers.OOW ?? null
    }))
    .register(createMSTAdapter({
      ...common,
      questionBank: questionBanks.MST,
      reportRenderer: renderers.MST ?? null
    }));
}

export const SEAFARER_MODULE_IDS = MODULES;
