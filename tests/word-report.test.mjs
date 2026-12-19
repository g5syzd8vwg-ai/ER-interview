import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../word-report.mjs", import.meta.url), "utf8");
const app = await readFile(new URL("../unified-app.mjs", import.meta.url), "utf8");

test("CE Word export fills the original Rev.2 DOCX instead of rebuilding its layout", () => {
  assert.ok(source.includes("Form-001-CE-Rev2-Dec-2026-Blank.docx"));
  assert.ok(source.includes("fetch(TEMPLATE_URL"));
  assert.ok(source.includes('e.name==="word/document.xml"'));
  assert.ok(source.includes("fillCE(xml,record)"));
  assert.ok(source.includes("return writeZip(entries)"));
  assert.ok(!source.includes("function ceXml("));
});

test("CE export maps the full Form 001 record, including all 14 competency rows", () => {
  for (const field of [
    "cand.date", "cand.vessel", "cand.rank", "cand.name", "cand.idNumber",
    "record.contracts", "record.experienceAssessment", "record.inspectionExperience",
    "record.questions", "record.acceptable", "record.overallAssessmentComments",
    "record.remarks", "record.interviewer"
  ]) assert.ok(source.includes(field), "Missing mapping for " + field);
  assert.ok(source.includes("qs.length!==14"));
  assert.ok(source.includes("competency row"));
});

test("Word export handler awaits template loading and surfaces export errors", () => {
  assert.ok(app.includes("await downloadWordReport(state.activeRecord)"));
  assert.ok(app.includes("Word report export failed"));
});

test("CE template asset is present in the Pages deployment package", async () => {
  const workflow = await readFile(new URL("../.github/workflows/deploy-test-pages.yml", import.meta.url), "utf8");
  assert.ok(workflow.includes("cp -R data modules platform assets dist/"));
  assert.ok(workflow.includes("'assets/**'"));
});
