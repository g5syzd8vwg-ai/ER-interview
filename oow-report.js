import { PRINT_LOGO_DATA_URL, PRINT_BASE_CSS, openPrintDocument } from "./print-common.js";

const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
const br = value => esc(value).replace(/\r?\n/g, "<br>");
const date = value => {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : esc(value || "");
};
const listRows = (items, count) => Array.from(
  { length: Math.max(count, items?.length || 0) },
  (_, index) => items?.[index] || {}
);

function makeDocument(record) {
  const candidate = record.candidate || {};
  const details = record.interviewDetails || {};
  const contracts = listRows(record.contracts, 3);
  const interviewPoints = listRows(record.interviewPoints, 10);
  const questions = (record.questions || []).slice().sort((a, b) => a.section_number - b.section_number);
  const remarks = String(record.remarks || "").split(/\r?\n/).filter(value => value.trim());
  const header = `<div class="print-logo-row"><img class="print-logo" src="${PRINT_LOGO_DATA_URL}" alt="Intercrewing logo"></div><div class="print-title">SEAFARERS INTERVIEW FORM: 2nd and 3rd OFFICER.</div>`;
  const footer = page => `<div class="print-footer"><span>Form 001 OOW _ Rev.1 / 09-2026</span><span>${page} of 3</span></div>`;

  const p1 = '<section class="print-page">' + header +
    '<table class="candidate"><tr><th>Date:</th><td>' + date(candidate.date) +
    '</td><th>Vessel:</th><td>' + esc(candidate.vessel) +
    '</td></tr><tr><th>Rank / Name:</th><td colspan="3">' + esc(candidate.rank) + " / " + esc(candidate.name) +
    '</td></tr><tr><th>ID number:</th><td colspan="3">' + esc(candidate.idNumber) +
    '</td></tr></table>' +
    '<div class="manager-note">TO BE COMPLETED BY RECRUITING MANAGER.</div>' +
    '<h2>Previous experience (Last three contracts):</h2><table class="contracts"><thead><tr><th>Company name</th><th>Vessel name / Vessel type</th><th>Rank / Period in months</th></tr></thead><tbody>' +
    contracts.map(item => '<tr><td>' + esc(item.company) + '</td><td>' + esc(item.vessel || item.vesselType) +
      '</td><td>' + esc(item.rankPeriod || item.rank_period) + '</td></tr>').join("") +
    '</tbody></table><div class="manager-note">TO BE COMPLETED BY RECRUITING MANAGER.</div>' +
    '<h2>A. INTERVIEW POINTS:</h2><table class="interview-points"><thead><tr><th>Area</th><th>Remarks</th></tr></thead><tbody>' +
    interviewPoints.map(item => '<tr><td>' + esc(item.area) +
      (item.references ? '<div class="point-reference">' + esc(item.references) + '</div>' : '') +
      '</td><td>' + br(item.comments) + '</td></tr>').join("") +
    '</tbody></table><p class="small-note">* Qualification, competence and experience matrix completed based on below questionnaire:</p>' +
    '<h2>B. QUESTIONNAIRE</h2>' + footer("Page 1") + '</section>';

  const p2 = '<section class="print-page page-two">' + header +
    '<h2>B. QUESTIONNAIRE</h2><table class="questions"><thead><tr><th>No</th><th>Description</th><th>Comments on reply</th></tr></thead><tbody>' +
    questions.map((item, index) => '<tr><td class="num">' + (index + 1) +
      '.</td><td><div class="topic">' + esc(item.section_title || ("Section " + item.section_number)) +
      '</div><div class="question">' + esc(item.question_text) + '</div>' +
      '<div class="type">' + esc(item.question_type === "knowledge_check" ? "Knowledge Check" : "Scenario-Based") +
      '</div></td><td>' + br(item.comment || "") +
      (item.evaluation ? '<div class="evaluation">Evaluation: ' + esc(item.evaluation) + '</div>' : '') +
      '</td></tr>').join("") +
    '</tbody></table><div class="red-note">* Any comments and remarks or/and Excellent, very good, good, satisfactory, below satisfactory.</div>' +
    '<h2>A. CONCLUSION</h2><table class="conclusion"><tr><th>CANDIDATE ACCEPTABLE: ' +
    esc(record.conclusion?.acceptable || "NOT SELECTED") + '</th></tr></table>' +
    footer("Page 2") + '</section>';

  const selectedMethod = details.method || "Office (Face to Face)";
  const p3 = '<section class="print-page">' + header +
    '<h2>B. REMARKS (Positive or Negative Aspects of Interview):</h2><table class="remarks"><tbody>' +
    Array.from({ length: Math.max(8, remarks.length) }, (_, index) => '<tr><td>' + br(remarks[index] || "") + '</td></tr>').join("") +
    '</tbody></table><div class="details-wrap"><table class="details"><thead><tr><th></th><th>Purpose of interview:</th><th>Completed by:</th></tr></thead><tbody>' +
    '<tr><td>Office: face to face ' + (selectedMethod === "Office (Face to Face)" ? "✓" : "") +
    '</td><td>Newcomer ' + (details.purpose === "Newcomer" ? "✓" : "") +
    '</td><td>Name: ' + esc(details.completedByName) + '</td></tr>' +
    '<tr><td>Web Camera: ' + (selectedMethod === "Web Camera" ? "✓" : "") +
    '</td><td>Promotion ' + (details.purpose === "Promotion" ? "✓" : "") +
    '</td><td>Position: ' + esc(details.completedByPosition) + '</td></tr>' +
    '<tr><td>Telephone* ' + (selectedMethod === "Telephone" ? "✓" : "") +
    '</td><td></td><td>Date: ' + date(details.completedByDate) + '</td></tr>' +
    '</tbody></table></div><p class="telephone-note">*Note: Telephone interviews should be conducted in exceptional circumstances only - there is a risk of interview being completed by a person other than candidate. Should an interview require to be conducted via telephone, an explanatory note on how identity of the person was verified must be recorded in the Remarks section.</p>' +
    footer("Page 3") + '</section>';

  const css = PRINT_BASE_CSS + `
@page{size:A4 portrait;margin:0}
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:210mm;font-family:"Times New Roman",serif;color:#111;font-size:8pt;line-height:1.12}
.print-page{position:relative;display:block;width:210mm;height:296mm;min-height:296mm;max-height:296mm;margin:0;padding:10mm 12mm 13mm;overflow:hidden;page-break-after:auto;break-after:auto;page-break-inside:avoid;break-inside:avoid-page}
.print-page:not(:last-child){page-break-after:always;break-after:page}
.print-logo-row{height:15mm;display:flex;justify-content:flex-end;align-items:flex-start;margin-bottom:1mm}
.print-logo{display:block;width:24mm;height:auto;max-height:14mm;object-fit:contain}
.print-title{text-align:center;font-weight:bold;font-size:12pt;margin:0 0 3mm}
h2{font-size:9pt;margin:2.5mm 0 1.2mm;break-after:avoid}
table{width:100%;border-collapse:collapse;table-layout:fixed;margin:1.3mm 0 2mm}
th,td{border:1px solid #222;padding:1.3px 3px;vertical-align:top;overflow-wrap:anywhere}
tr{break-inside:avoid}
th{background:#fff;text-align:left;font-weight:bold}
.candidate th{width:18%}.candidate td{width:32%}
.manager-note{font-size:6.8pt;margin:1mm 0;color:#333}
.contracts th:nth-child(1){width:27%}.contracts th:nth-child(2){width:37%}.contracts th:nth-child(3){width:36%}
.contracts td{height:6mm}
.interview-points th:first-child{width:48%}.interview-points th:last-child{width:52%}
.interview-points td{height:5.2mm}
.point-reference{font-size:6.8pt;color:#444;margin-top:.4mm}
.small-note{font-size:7pt;margin:1mm 0}
.questions{font-size:7.3pt;margin-top:1mm}
.questions th:nth-child(1){width:5%}.questions th:nth-child(2){width:60%}.questions th:nth-child(3){width:35%}
.questions td{font-size:7pt;line-height:1.08;padding:1.3px 2.5px}
.num{text-align:center;vertical-align:middle}
.topic{font-weight:bold;font-style:italic;font-size:7.3pt;margin-bottom:.5mm}
.question{font-size:6.8pt}
.type{font-size:6.4pt;color:#444;margin-top:.5mm}
.evaluation{font-weight:bold;margin-top:.5mm}
.red-note{color:#a33;font-size:6.5pt;margin:1mm 0}
.conclusion th{height:7mm;font-size:8pt}
.remarks td{height:10mm}
.details{margin-top:4mm}
.details th{font-size:8pt}
.details td{height:8mm;vertical-align:middle}
.telephone-note{font-size:7pt;line-height:1.2;margin-top:5mm;break-inside:avoid}
.print-footer{position:absolute;left:12mm;right:12mm;bottom:5mm;display:flex;justify-content:space-between;font-size:7.5pt;color:#222;border-top:.4pt solid #777;padding-top:1mm}
@media screen{body{width:210mm;margin:10mm auto;background:#fff;box-shadow:0 0 4mm #bbb}.print-page{margin-bottom:7mm}}
@media print{html,body{width:210mm!important;height:auto!important;margin:0!important;padding:0!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}.print-page{width:210mm!important;height:296mm!important;min-height:296mm!important;max-height:296mm!important;margin:0!important;overflow:hidden!important}.print-page:not(:last-child){page-break-after:always!important;break-after:page!important}.print-page:last-child{page-break-after:auto!important;break-after:auto!important}}
`;
  return '<!doctype html><html><head><meta charset="utf-8"><title>OOW Interview Report</title><style>' +
    css + '</style></head><body>' + p1 + p2 + p3 + '</body></html>';
}

export function openOOWReport(record, targetWindow = null) {
  if (!record || record.module !== "OOW") throw new Error("OOW interview record required.");
  if (!Array.isArray(record.questions) || record.questions.length !== 14) {
    throw new Error("OOW report requires 14 selected questionnaire records.");
  }
  return openPrintDocument(makeDocument(record), targetWindow);
}
