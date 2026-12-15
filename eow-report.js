import {PRINT_LOGO_DATA_URL,PRINT_BASE_CSS,openPrintDocument} from './print-common.js';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const date = value => { const m=String(value||'').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? m[3]+'.'+m[2]+'.'+m[1] : esc(value||''); };
const br = value => esc(value).replace(/\r?\n/g,'<br>');
const rows = (items,count) => Array.from({length:Math.max(count,items?.length||0)},(_,i)=>items?.[i]||{});
const EOW_SECTION_TITLES = {
 1:'Safety Culture & HSSE Excellence, Risk Management',
 2:'Safety Set – LSE / FFE – Test / Checks',
 3:'Emergency Response',
 4:'Environment, BWTS and contingency measures',
 5:'Maintenance, PMS, Critical Equipment, Defects & Spare Parts',
 6:'Bunkering Procedure, Bunker and Fuels, ECA Procedures, Sampling',
 7:'Cargo Gear Handling Equipment, Hatch Covers, Mooring & Anchoring',
 8:'Engine Room, Steering Gear, Main Engine, Auxiliary Engine, Boiler, Steam Generator, Cylinder Lubrication',
 9:'Electrical Equipment'
};
const questionRows = (items,from,to) => items.filter(q=>Number(q.section_number)>=from&&Number(q.section_number)<=to).sort((a,b)=>a.section_number-b.section_number).map(q=>'<tr><td class="num">'+esc(q.section_number)+'.</td><td class="question-content"><div class="section-topic">'+esc(q.section_title||q.section_name||EOW_SECTION_TITLES[Number(q.section_number)]||q.section_id||('Section '+q.section_number))+'</div><div class="section-question">'+esc(q.question_text||'')+'</div></td><td>'+br(q.comment||'')+(q.evaluation?'<div class="evaluation">Evaluation: '+esc(q.evaluation)+'</div>':'')+'</td></tr>').join('');
function makeDocument(record,profile) {
 const c=record.candidate||{}, d=record.interviewDetails||{}, contracts=rows(record.contracts,3), exp=record.experience||[], qs=record.questions||[];
 const name=profile.name||d.completedByName||'', position=profile.position||d.completedByPosition||'';
 const remarks=String(record.remarks||'').split(/\r?\n/).filter(x=>x.trim());
 const topHeader=`<div class="print-logo-row"><img class="print-logo" src="${PRINT_LOGO_DATA_URL}" alt="Intercrewing logo"></div><div class="print-title">SEAFARERS INTERVIEW FORM: 2nd Engineer; 3rd Engineer; 4th Engineer.</div>`;
 const footer1='<div class="print-footer"><span>Form 001 EOW – Rev.2 / 12-2026</span><span>Page 1 of 2</span></div>';
 const footer2='<div class="print-footer"><span>Form 001 EOW – Rev.2 / 12-2026</span><span>Page 2 of 2</span></div>';
 const p1='<section class="print-page">'+topHeader+
 '<table class="candidate"><tr><th>Date:</th><td>'+date(c.date)+'</td><th>Vessel:</th><td>'+esc(c.vessel)+'</td></tr><tr><th>Rank / Name:</th><td colspan="3">'+esc(c.rank)+' / '+esc(c.name)+'</td></tr><tr><th>ID number:</th><td colspan="3">'+esc(c.idNumber)+'</td></tr></table>'+
 '<h2>Previous experience (Last three contracts):</h2><table class="contracts"><thead><tr><th>Company name</th><th>Vessel name / Engine type</th><th>Rank / Period in months</th></tr></thead><tbody>'+contracts.map(x=>'<tr><td>'+esc(x.company)+'</td><td>'+esc(x.vessel||x.vessel_engine)+'</td><td>'+esc(x.rankPeriod||x.rank_period)+'</td></tr>').join('')+'</tbody></table>'+
 '<h2>A. EXPERIENCE ASSESSMENT:</h2><table class="experience"><thead><tr><th>Area</th><th>Remarks</th></tr></thead><tbody>'+['Ship Type Experience:','Trading Area Experience:','2 Stroke / 4 Stroke Experience:','Main Engine Experience*:','Auxiliary Engine Experience**:','Spoken English by nominated assessor. Practical scenarios, pls specify details.'].map((label,i)=>'<tr><td>'+esc(label)+'</td><td>'+br(exp[i]||'')+'</td></tr>').join('')+'</tbody></table>'+
 '<div class="engine-notes"><div>* MAN B&amp;W, KOBE DIESEL, MAK, PIELSTICK, SULZER, MAN, WARTSILA, etc.</div><div>** YANMAR, MAN B&amp;W, WARTSILA, DAIHATSU, DEUTZ, CATERPILLAR, WARTSILA, etc.</div></div>'+
 '<h2>B. QUESTIONNAIRE</h2><table class="questions"><thead><tr><th>No</th><th>Knowledge &amp; Understanding</th><th>Comments on reply*</th></tr></thead><tbody>'+questionRows(qs,1,6)+'</tbody></table><div class="red-note">* Any remarks and comments or/and excellent, very good, good, satisfactory, below satisfactory.</div>'+footer1+'</section>';
 const p2= '<section class="print-page print-page-two">'+topHeader+'<h2>B. QUESTIONNAIRE (continued)</h2><table class="questions"><thead><tr><th>No</th><th>Knowledge &amp; Understanding</th><th>Comments on reply*</th></tr></thead><tbody>'+questionRows(qs,7,9)+'</tbody></table><div class="red-note">* Any remarks and comments or/and excellent, very good, good, satisfactory, below satisfactory.</div><h2>C. CONCLUSION</h2><table class="conclusion"><tr><th>CANDIDATE ACCEPTABLE: '+esc(record.conclusion?.acceptable||'NOT SELECTED')+'</th></tr></table>'+
 '<h2>D. REMARKS (Positive or Negative Aspects of Interview):</h2><table class="remarks"><tbody>'+Array.from({length:Math.max(4,remarks.length)},(_,i)=>'<tr><td>'+br(remarks[i]||'')+'</td></tr>').join('')+'</tbody></table>'+
 '<h2>Interview Details:</h2><div class="details-wrap"><table class="details"><colgroup><col style="width:25%"><col style="width:35%"><col style="width:40%"></colgroup><tr><th>Date: '+date(c.date)+'</th><th>Purpose of interview:</th><th>Completed by:</th></tr><tr><td>Office: '+(d.officeMode==='Face to Face'?'Face to Face':'')+'</td><td>Newcomer: '+(d.purpose==='Newcomer'?'✓':'')+'</td><td class="completed-by-name">Name: '+esc(name)+'</td></tr><tr><td>Web Camera: '+(d.officeMode==='Web Camera'?'✓':'')+'</td><td>Promotion: '+(d.purpose==='Promotion'?'✓':'')+'</td><td class="completed-by-position">Position: '+esc(position)+'</td></tr><tr><td>Telephone*: '+(d.officeMode==='Telephone'?'✓':'')+'</td><td></td><td class="signature-cell">Date: '+date(d.completedByDate)+'</td></tr></table>'+'</div>'+
 '<p class="telephone-note">*Note: Telephone interviews should be conducted in exceptional circumstances only - there is a risk of interview being completed by a person other than candidate. Should an interview require to be conducted via telephone, an explanatory note on how identity of the person was verified must be recorded in the Remarks section.</p>'+footer2+'</section>';
 const css=PRINT_BASE_CSS+`@page{size:A4 portrait;margin:0}
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:210mm;font-family:"Times New Roman",serif;color:#111;font-size:9pt;line-height:1.12}
.print-page{position:relative;display:block;box-sizing:border-box;width:210mm;height:296mm;min-height:296mm;max-height:296mm;margin:0;padding:12mm 13mm 12mm;overflow:visible;page-break-after:auto;break-after:auto;page-break-inside:avoid;break-inside:avoid-page}
.print-page:first-child{page-break-after:always;break-after:page}
.print-page:last-child{page-break-after:auto;break-after:auto}
.print-logo-row{height:17mm;display:flex;justify-content:flex-end;align-items:flex-start;margin-bottom:1mm}
.print-logo{display:block;width:24mm;height:auto;max-height:16mm;object-fit:contain}
.print-title{text-align:center;font-weight:bold;font-size:13pt;margin:0 0 5mm}
h1{font-size:13pt;text-align:center;margin:0 0 5mm}
h2{font-size:10pt;margin:4mm 0 1.8mm;break-after:avoid}
table{width:100%;border-collapse:collapse;table-layout:fixed;margin:2.2mm 0 3mm;break-inside:auto}
th,td{border:1px solid #222;padding:2px 4px;vertical-align:top;overflow-wrap:anywhere}
tr{break-inside:avoid}
th{background:#fff;text-align:left}
.candidate th{width:19%}.candidate td{width:31%}
.contracts th:nth-child(1){width:24%}.contracts th:nth-child(2){width:36%}.contracts th:nth-child(3){width:40%}.contracts td{height:6mm}
.experience th:first-child,.experience td:first-child{width:36%}.experience td{height:5mm}
.engine-notes{color:#a33;font-size:7pt;line-height:1.1;margin:-1.5mm 0 2mm}
.red-note{color:#a33;font-size:7pt;margin:1.5mm 0 0}
.questions{font-size:8.2pt;margin-top:1.5mm}
.questions th:nth-child(1){width:7%}.questions th:nth-child(2){width:58%}.questions th:nth-child(3){width:35%}
.questions td{font-size:8pt;line-height:1.12}
.questions .num{text-align:center;vertical-align:middle}
.section-topic{font-size:8.8pt;font-style:italic;font-weight:600;line-height:1.15;margin:0 0 1mm}
.section-question{font-size:7.3pt;font-weight:400;line-height:1.12}
.evaluation{font-weight:bold;margin-top:1mm}
.conclusion th{height:7mm}.remarks td{height:12mm}.details td{height:7mm}
.details-wrap{position:relative;width:100%;margin:2.2mm 0 3mm}
.details-wrap .details{margin:0}
.telephone-note{font-size:7.5pt;line-height:1.2;margin-top:7mm;break-inside:avoid}
.print-footer{position:absolute;left:13mm;right:13mm;bottom:5mm;display:flex;justify-content:space-between;font-size:8pt;color:#222;border-top:.4pt solid #777;padding-top:1.5mm}
@media screen{body{width:210mm;margin:12mm auto;background:#fff;box-shadow:0 0 4mm #bbb}.print-page{margin-bottom:8mm}}
@media print{html,body{width:210mm!important;height:auto!important;margin:0!important;padding:0!important;-webkit-print-color-adjust:exact;print-color-adjust:exact}.print-page{width:210mm!important;height:296mm!important;min-height:296mm!important;max-height:296mm!important;margin:0!important;overflow:visible!important}.print-page:first-child{page-break-after:always!important;break-after:page!important}.print-page:last-child{page-break-after:auto!important;break-after:auto!important}}`;
 return '<!doctype html><html><head><meta charset="utf-8"><title>EOW Interview Report</title><style>'+css+'</style></head><body><div class="print-root">'+p1+p2+'</div></body></html>';
}
export function openEowReport(record,profile={},targetWindow=null){if(!record||record.module!=='EOW')throw new Error('EOW interview record required.');return openPrintDocument(makeDocument(record,profile),targetWindow);}
