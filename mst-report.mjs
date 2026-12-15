/**
 * MST Form 001 Rev.2 / 11-2026 report adapter.
 *
 * The rendering engine is the original RC20 pdf.js implementation with
 * authoritative Form 001 page scans and original annex layout. It is stored
 * compressed to avoid duplicating a large source file in the repository.
 * The engine is loaded only when the user requests an MST report.
 */

import { MST_FORM_SECTIONS } from "./modules/mst/adapter.mjs";

let enginePromise;

async function loadPdfEngine() {
  if (enginePromise) return enginePromise;
  enginePromise = (async () => {
    if (typeof DecompressionStream !== "function") {
      throw new Error("This browser does not support gzip decompression required by the original MST PDF engine.");
    }
    const engineUrl = new URL("./assets/mst-pdf-core.mjs.gz", import.meta.url);
    const response = await fetch(engineUrl, { cache: "no-store" });
    if (!response.ok || !response.body) {
      throw new Error("The original MST PDF engine asset could not be loaded.");
    }
    const stream = response.body.pipeThrough(new DecompressionStream("gzip"));
    const source = await new Response(stream).text();
    const assetBase = new URL("./assets/", import.meta.url).href;
    const resolvedSource = source.replaceAll("'./assets/", "'" + assetBase);
    const objectUrl = URL.createObjectURL(new Blob([resolvedSource], { type: "text/javascript" }));
    try {
      const engine = await import(objectUrl);
      if (typeof engine.buildPDF !== "function") {
        throw new Error("The original MST PDF engine does not expose buildPDF().");
      }
      return engine;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  })().catch(error => {
    enginePromise = undefined;
    throw error;
  });
  return enginePromise;
}

/**
 * Factory is exposed to make the exact report contract testable without
 * invoking browser PDF APIs or accessing real candidate records.
 */
export function createMSTReportRenderer(buildPdf) {
  if (typeof buildPdf !== "function") throw new TypeError("MST PDF builder must be a function.");
  return async function render(record, options = {}) {
    if (!record || record.module !== "MST") throw new Error("A validated MST interview record is required.");
    return buildPdf(record, {
      annex: options.includeAnnex === true,
      sections: MST_FORM_SECTIONS,
      signatureDataUrl: options.signatureDataUrl || null
    });
  };
}

export async function renderMSTReport(record, options = {}) {
  if (!record || record.module !== "MST") throw new Error("A validated MST interview record is required.");
  const engine = await loadPdfEngine();
  return engine.buildPDF(record, {
    annex: options.includeAnnex === true,
    sections: MST_FORM_SECTIONS,
    signatureDataUrl: options.signatureDataUrl || null
  });
}
