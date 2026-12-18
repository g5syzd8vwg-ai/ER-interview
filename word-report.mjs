/**
 * Editable Microsoft Word-compatible interview report export.
 * Uses Word's HTML document format (.doc) so the PWA needs no external
 * dependencies and the export remains available offline. Private Guidance
 * and Vault-only assets are deliberately excluded.
 */
const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[char]));
const cell = value => esc(value).replace(/\r?\n/g, "<br>");
const date = value => {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : esc(value || "");
};
const table = (headers, rows) => `<table><thead><tr>${headers.map(x => `<th>${esc(x)}</th>`).join("")}</tr></thead><tbody>${rows.length ? rows.map(row => `<tr>${row.map(x => `<td>${cell(x)}</td>`).join("")}</tr>`).join("") : `<tr><td colspan="${headers.length}">—</td></tr>`}</tbody></table>`;
const section = (title, body) => `<h2>${esc(title)}</h2>${body}`;
const filenamePart = value => String(value || "").trim().replace(/[^\p{L}\p{N}-]+/gu, "_").replace(/^_+|_+$/g, "").slice(0, 60);

export function buildWordReportHtml(record) {
  if (!record || !record.candidate) throw new TypeError("A valid interview record is required.");
  const candidate = record.candidate;
  const details = record.interviewDetails || {};
  const interviewer = record.interviewer || {};
  const moduleTitle = ({
    CE: "Chief Engineer Interview",
    EOW: "Engine Watchkeeping Interview",
    OOW: "Officer of the Watch Interview",
    MST: "Master / Chief Officer Interview"
  })[record.module] || "Seafarer Interview";
  const contracts = (record.contracts || []).map(item => [
    item.company, item.vessel || item.vessel_engine || item.vesselType,
    item.rankPeriod || item.rank_period
  ]);
  let html = `<h1>SEAFARER INTERVIEW REPORT</h1><p class="subtitle">${esc(moduleTitle)} · ${esc(record.formRevision || "")}</p>`;
  html += section("Candidate details", table(["Field", "Value"], [
    ["Interview date", date(candidate.date)], ["Vessel", candidate.vessel],
    ["Rank", candidate.rank], ["Candidate name", candidate.name], ["ID number", candidate.idNumber],
    ["Purpose", record.purpose || details.purpose], ["Interview method", details.method || details.officeMode]
  ]));
  html += section("Previous experience — last three contracts", table(
    ["Company", "Vessel / Engine type", "Rank / Period"], contracts
  ));

  if (record.module === "CE" || record.module === "EOW") {
    const experience = record.module === "CE" ? (record.experienceAssessment || []) : (record.experience || []);
    const labels = [
      "Ship Type Experience", "Trading Area Experience", "2 Stroke / 4 Stroke Experience",
      "Main Engine Experience", "Auxiliary Engine Experience"
    ];
    if (record.module === "EOW") labels.push("Spoken English / Practical scenarios");
    html += section("Experience assessment", table(["Area", "Remarks"], labels.map((label, i) => [
      label, typeof experience[i] === "object" ? experience[i]?.remarks : experience[i]
    ])));
  }

  if (record.module === "CE") {
    const labels = ["Paris MOU / Tokyo MOU", "USCG", "RightShip", "Classification attendance",
      "Dry Dock experience", "Delivery of newbuilding", "Multinational crew"];
    html += section("Internal / external / other experience", table(
      ["Inspection / experience", "Yes", "No", "Comments"],
      labels.map((label, i) => {
        const item = record.inspectionExperience?.[i] || {};
        return [label, item.yes ? "✓" : "", item.no ? "✓" : "", item.comments];
      })
    ));
  }
  if (record.module === "OOW") {
    html += section("Interview points", table(["Area", "References", "Comments"],
      (record.interviewPoints || []).map(item => [item.area, item.references, item.comments])));
  }
  if (record.module === "MST") {
    html += section("Initial assessment", table(["Area", "Assessment"], [
      ["Ship type", record.initial?.shipType], ["Trading area", record.initial?.tradingArea],
      ["Cargo", record.initial?.cargo], ["Mixed crew", record.initial?.mixedCrew],
      ["English", record.initial?.english]
    ]));
    html += section("Inspection / operational experience", table(["Area", "Result", "Comments"],
      (record.inspections || []).map(item => [item.area, item.choice, item.comments])));
  }

  let questions = [];
  if (record.module === "MST") {
    questions = Object.entries(record.sections || {}).sort((a, b) => Number(a[0]) - Number(b[0])).map(([number, item]) => [
      number, item.questionId, item.questionText, item.comment, item.grade
    ]);
  } else {
    questions = (record.questions || []).slice().sort((a, b) => Number(a.section_number) - Number(b.section_number))
      .map((item, index) => [
        item.section_number ?? index + 1,
        item.section_title || item.section_name || item.section_id,
        item.question_text || item.question,
        item.comment,
        item.evaluation || item.grade
      ]);
  }
  html += section("Questionnaire", table(
    ["No.", "Section / Question ID", "Question", "Comments on reply", "Evaluation"],
    questions
  ));
  const conclusion = record.conclusion?.acceptable || record.acceptable || "Not selected";
  html += section("Conclusion", table(["Candidate acceptable"], [[conclusion]]));
  html += section("Remarks", `<p>${cell(record.remarks || "—")}</p>`);
  html += section("Interview completion details", table(["Field", "Value"], [
    ["Completed by", details.completedByName || interviewer.name],
    ["Position", details.completedByPosition || interviewer.position],
    ["Completion date", date(details.completedByDate)],
    ["Office / method", details.officeMode || details.method]
  ]));
  return `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${esc(moduleTitle)}</title><style>
    @page{size:A4;margin:18mm 16mm}body{font-family:Arial,sans-serif;font-size:10pt;color:#172334}
    h1{text-align:center;font-size:18pt;margin:0 0 4pt}h2{font-size:12pt;background:#e9eef4;padding:6pt;margin:16pt 0 6pt}
    .subtitle{text-align:center;color:#526174;margin:0 0 18pt}table{border-collapse:collapse;width:100%;margin:4pt 0 10pt;table-layout:auto}
    th,td{border:1px solid #8793a1;padding:5pt;vertical-align:top}th{background:#dce4ed;font-weight:bold}
    p{white-space:pre-wrap;line-height:1.35}tr{page-break-inside:avoid}
  </style></head><body>${html}</body></html>`;
}

export function downloadWordReport(record) {
  const html = buildWordReportHtml(record);
  const blob = new Blob(["\\ufeff", html], { type: "application/msword;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const name = filenamePart(record.candidate?.name) || "Candidate";
  const datePart = filenamePart(record.candidate?.date) || "Interview";
  anchor.href = url;
  anchor.download = `Interview-Report-${record.module}-${name}-${datePart}.doc`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
