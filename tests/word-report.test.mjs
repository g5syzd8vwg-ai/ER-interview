import test from "node:test";
import assert from "node:assert/strict";
import { downloadWordReport } from "../word-report.mjs";

function readStoredZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder();
  const files = {};
  let offset = 0;
  while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const method = view.getUint16(offset + 8, true);
    assert.equal(method, 0, "DOCX ZIP entries must be stored for the offline writer");
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const name = decoder.decode(bytes.slice(nameStart, nameStart + nameLength));
    const dataStart = nameStart + nameLength + extraLength;
    files[name] = decoder.decode(bytes.slice(dataStart, dataStart + size));
    offset = dataStart + size;
  }
  return files;
}

test("CE Word export is a real DOCX following Form 001 sections and all 14 competencies", async () => {
  const record = {
    module: "CE",
    formRevision: "Rev.2 / Dec.2026",
    purpose: "Newcomer",
    candidate: { date: "2026-12-19", rank: "Chief Engineer", name: "Test Candidate", idNumber: "12345", vessel: "m/v Test" },
    contracts: [{ company: "Company A", vessel: "Vessel A / Bulker", rankPeriod: "Chief Eng. / 3 m" }, {}, {}],
    experienceAssessment: [{ remarks: "Bulker" }, { remarks: "Worldwide" }, { remarks: "" }, { remarks: "MAN B&W" }, { remarks: "" }],
    inspectionExperience: Array.from({ length: 7 }, () => ({ yes: false, no: false, comments: "" })),
    questions: Array.from({ length: 14 }, (_, i) => ({
      section_number: i + 1, section_title: "Competency " + (i + 1),
      question_text: "Question " + (i + 1), comment: "", grade: ""
    })),
    acceptable: "YES",
    remarks: "Test remarks",
    interviewer: { name: "Capt. Test", position: "HSSEQ / MSI", date: "2026-12-19" }
  };

  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  const originalDocument = globalThis.document;
  let exportedBlob;
  let downloadName = "";
  URL.createObjectURL = blob => { exportedBlob = blob; return "blob:test-docx"; };
  URL.revokeObjectURL = () => {};
  globalThis.document = {
    createElement: () => ({ set href(v) {}, set download(v) { downloadName = v; }, click() {}, remove() {} }),
    body: { append() {} }
  };
  try {
    downloadWordReport(record);
    assert.match(downloadName, /\.docx$/);
    const bytes = new Uint8Array(await exportedBlob.arrayBuffer());
    assert.equal(new DataView(bytes.buffer).getUint32(0, true), 0x04034b50);
    const files = readStoredZip(bytes);
    assert.ok(files["word/document.xml"]);
    const xml = files["word/document.xml"];
    for (const section of ["EXPERIENCE ASSESSMENT", "INTERNAL / EXTERNAL / OTHER EXPERIENCE", "QUESTIONNAIRE", "CONCLUSION", "REMARKS"]) {
      assert.ok(xml.includes(section), "Missing Form 001 section: " + section);
    }
    for (let i = 1; i <= 14; i++) assert.ok(xml.includes("Competency " + i), "Missing competency " + i);
    assert.ok(xml.includes("Test Candidate"));
    assert.ok(xml.includes("Company A"));
    assert.ok(!xml.includes("expected_answer"));
    assert.ok(!xml.includes("critical_red_flags"));
  } finally {
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    globalThis.document = originalDocument;
  }
});
