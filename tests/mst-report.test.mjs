import test from "node:test";
import assert from "node:assert/strict";
import {
  createMSTReportRenderer,
  renderMSTReport
} from "../mst-report.mjs";
import { MST_FORM_SECTIONS } from "../modules/mst/adapter.mjs";

test("MST report renderer passes original Form 001 section map and explicit annex/signature options", async () => {
  const calls = [];
  const renderer = createMSTReportRenderer(async (record, options) => {
    calls.push({ record, options });
    return new Blob(["synthetic-pdf"], { type: "application/pdf" });
  });
  const record = { module: "MST", id: "synthetic-record" };
  const signatureDataUrl = "data:image/png;base64,synthetic";
  const blob = await renderer(record, {
    includeAnnex: true,
    signatureDataUrl
  });

  assert.equal(blob.type, "application/pdf");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].record, record);
  assert.deepEqual(calls[0].options, {
    annex: true,
    sections: MST_FORM_SECTIONS,
    signatureDataUrl
  });
  assert.equal(MST_FORM_SECTIONS.length, 15);
  assert.equal(MST_FORM_SECTIONS[9].bankSection, 11);
  assert.equal(MST_FORM_SECTIONS[12].bankSection, 10);
});

test("MST report renderer disables detailed annex unless explicitly selected", async () => {
  let optionsSeen;
  const renderer = createMSTReportRenderer(async (_record, options) => {
    optionsSeen = options;
    return true;
  });
  await renderer({ module: "MST" });
  assert.deepEqual(optionsSeen, {
    annex: false,
    sections: MST_FORM_SECTIONS,
    signatureDataUrl: null
  });
});

test("MST report renderer refuses a non-MST record", async () => {
  const renderer = createMSTReportRenderer(async () => true);
  await assert.rejects(() => renderer({ module: "CE" }), /validated MST interview record/);
  await assert.rejects(() => renderMSTReport({ module: "CE" }), /validated MST interview record/);
});
