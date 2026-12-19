import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../word-report.mjs", import.meta.url), "utf8");
const app = await readFile(new URL("../unified-app.mjs", import.meta.url), "utf8");

test("CE Word export fills the original Rev.2 DOCX instead of rebuilding its layout", () => {
  assert.match(source, /Form-001-CE-Rev2-Dec-2026-Blank\\.docx/);
  assert.match(source, /fetch\\(TEMPLATE_URL/);
  assert.match(source, /name==="word\\/document\\.xml"/);
  assert.match(source, /fillCE\\(xml,record\\)/);
  assert.match(source, /return writeZip\\(entries\\)/);
  assert.doesNotMatch(source, /function ceXml\\(/);
});

test("CE export maps the full Form 001 record, including all 14 competency rows", () => {
  for (const field of [
    "candidate.date", "candidate.vessel", "candidate.rank", "candidate.name",
    "candidate.idNumber", "record.contracts", "record.experienceAssessment",
    "record.inspectionExperience", "record.questions", "record.acceptable",
    "record.overallAssessmentComments", "record.remarks", "record.interviewer"
  ]) assert.ok(source.includes(field), "Missing mapping for " + field);
  assert.match(source, /qs.length!==14/);
  assert.match(source, /competency row/);
});

test("Word export handler awaits template loading and surfaces export errors", () => {
  assert.match(app, /await downloadWordReport\\(state\\.activeRecord\\)/);
  assert.match(app, /Word report export failed/);
});

test("CE template asset is present in the Pages deployment package", async () => {
  const workflow = await readFile(new URL("../.github/workflows/deploy-test-pages.yml", import.meta.url), "utf8");
  assert.match(workflow, /cp -R data modules platform assets dist\\//);
  assert.match(workflow, /assets\\/\\*\\*/);
});
