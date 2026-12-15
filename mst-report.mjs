/**
 * MST Form 001 Rev.2 / 11-2026 report adapter.
 *
 * The renderer is the original RC20 pdf.js source and its original JPEG form
 * scans, copied unchanged from Master-Interview-PWA. It is loaded only when
 * the user requests an MST report.
 */

import { MST_FORM_SECTIONS } from "./modules/mst/adapter.mjs";

let enginePromise;

async function loadPdfEngine() {
  if (enginePromise) return enginePromise;
  enginePromise = import("./mst-pdf-core.mjs").then(engine => {
    if (typeof engine.buildPDF !== "function") {
      throw new Error("The original MST PDF engine does not expose buildPDF().");
    }
    return engine;
  }).catch(error => {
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
