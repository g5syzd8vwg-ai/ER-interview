/**
 * Offline, editable DOCX export. CE follows the supplied Form 001 structure.
 * No Auditor Guidance or private guidance fields are read or exported.
 */
const esc = v => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
const clean = v => String(v ?? "").trim();
const fname = v => clean(v).replace(/[^\p{L}\p{N}-]+/gu,"_").replace(/^_+|_+$/g,"").slice(0,60);
const ordinal = n => {const x=n%100;return String(n)+(x>=11&&x<=13?"th":({1:"st",2:"nd",3:"rd"}[n%10]||"th"));};
const dateText = v => {const m=String(v||"").match(/^(\d{4})-(\d{2})-(\d{2})$/);if(!m)return clean(v);const months=["Jan.","Feb.","Mar.","Apr.","May","Jun.","Jul.","Aug.","Sep.","Oct.","Nov.","Dec."];return ordinal(+m[3])+" – "+months[+m[2]-1]+", "+m[1];};
const rankShort = v => ({"Chief Engineer":"CH-ENG","Second Engineer":"2ND ENG","Master":"MASTER","Chief Officer":"CH-OFF","Second Officer":"2ND OFF","Third Officer":"3RD OFF"}[v]||v||"");
const run = (v,o={}) => "<w:r><w:rPr><w:rFonts w:ascii=\"Times New Roman\" w:hAnsi=\"Times New Roman\"/>"+(o.bold?"<w:b/>":"")+(o.italic?"<w:i/>":"")+"<w:sz w:val=\""+(o.size||18)+"\"/>"+(o.color?"<w:color w:val=\""+o.color+"\"/>":"")+"</w:rPr><w:t xml:space=\"preserve\">"+esc(v)+"</w:t></w:r>";
const para = (v,o={}) => "<w:p><w:pPr>"+(o.align?"<w:jc w:val=\""+o.align+"\"/>":"")+(o.before?"<w:spacing w:before=\""+o.before+"\"/>":"")+(o.after?"<w:spacing w:after=\""+o.after+"\"/>":"")+(o.keep?"<w:keepNext/>":"")+"</w:pPr>"+run(v,o)+"</w:p>";
const paras = (v,o={}) => String(v??"").split(/\r?\n/).map(x=>para(x,o)).join("");
const cell = (body,width,o={}) => "<w:tc><w:tcPr><w:tcW w:w=\""+width+"\" w:type=\"dxa\"/><w:vAlign w:val=\""+(o.valign||"center")+"\"/><w:tcMar><w:top w:w=\""+(o.margin||55)+"\" w:type=\"dxa\"/><w:start w:w=\"55\" w:type=\"dxa\"/><w:bottom w:w=\""+(o.margin||55)+"\" w:type=\"dxa\"/><w:end w:w=\"55\" w:type=\"dxa\"/></w:tcMar></w:tcPr>"+(Array.isArray(body)?body.join(""):body)+"</w:tc>";
const row = (cells,header=false) => "<w:tr><w:trPr><w:cantSplit/>"+(header?"<w:tblHeader w:val=\"true\"/>":"")+"</w:trPr>"+cells.join("")+"</w:tr>";
const table = (widths,rows) => {const b="<w:tblBorders><w:top w:val=\"single\" w:sz=\"5\" w:color=\"000000\"/><w:left w:val=\"single\" w:sz=\"5\" w:color=\"000000\"/><w:bottom w:val=\"single\" w:sz=\"5\" w:color=\"000000\"/><w:right w:val=\"single\" w:sz=\"5\" w:color=\"000000\"/><w:insideH w:val=\"single\" w:sz=\"5\" w:color=\"000000\"/><w:insideV w:val=\"single\" w:sz=\"5\" w:color=\"000000\"/></w:tblBorders>";return "<w:tbl><w:tblPr><w:tblW w:w=\""+widths.reduce((a,b)=>a+b,0)+"\" w:type=\"dxa\"/><w:tblLayout w:type=\"fixed\"/>"+b+"</w:tblPr><w:tblGrid>"+widths.map(x=>"<w:gridCol w:w=\""+x+"\"/>").join("")+"</w:tblGrid>"+rows.join("")+"</w:tbl>";};
const heading = (letter,title) => para(letter+".  "+title,{bold:true,size:22,before:130,after:70,keep:true});
const cellP = (v,w,o={}) => cell(paras(v,o),w,o);
const pageBreak = "<w:p><w:r><w:br w:type=\"page\"/></w:r></w:p>";
const qRows = r => (r.questions||[]).slice().sort((a,b)=>Number(a.section_number)-Number(b.section_number)).map((q,i)=>({no:String(q.section_number??i+1)+".",title:q.section_title||q.section_name||q.section_id||"",question:q.question_text||q.question||"",comment:[clean(q.comment),clean(q.grade||q.evaluation)].filter(Boolean).join("\n")}));
function qTable(rows,withHeader=true){
 const w=[700,6600,3800],out=[];
 if(withHeader)out.push(row([cellP("No",w[0],{bold:true,size:19}),cellP("Knowledge & Understanding",w[1],{bold:true,size:19}),cellP("Comments on reply*",w[2],{bold:true,size:19})],true));
 for(const q of rows)out.push(row([cellP(q.no,w[0],{size:18}),cell([para(q.title,{bold:true,size:19,after:12}),para(q.question,{size:16})],w[1]),cellP(q.comment,w[2],{size:16,valign:"top"})]));
 return table(w,out);
}
function documentXml(body){return "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>"+body+"<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"600\" w:right=\"650\" w:bottom=\"600\" w:left=\"650\" w:header=\"250\" w:footer=\"250\"/></w:sectPr></w:body></w:document>";}
function ceXml(r){
 const c=r.candidate||{},iv=r.interviewer||{},rank=c.rank||"Chief Engineer",purpose=r.purpose||"",contracts=r.contracts||[],exp=r.experienceAssessment||[],insp=r.inspectionExperience||[],qs=qRows(r);
 const ident=table([5700,5700],[
 row([cellP("Date: "+dateText(c.date),5700),cellP("Vessel: "+(c.vessel||""),5700)]),
 row([cellP("Rank / Name: "+[rankShort(rank),c.name||""].filter(Boolean).join(" "),11400)]),
 row([cellP("ID number: "+(c.idNumber||""),11400)])
 ]);
 const cr=[row(["Company name","Vessel name / Engine type","Rank / Period in months"].map((x,i)=>cellP(x,[3500,4300,3600][i],{bold:true,size:18})),true)];
 for(let i=0;i<3;i++){const x=contracts[i]||{};cr.push(row([cellP(x.company,3500,{size:17}),cellP(x.vessel,4300,{size:17}),cellP(x.rankPeriod,3600,{size:17})]));}
 const ct=table([3500,4300,3600],cr);
 const el=["Ship Type Experience:","Trading Area Experience:","2 Stroke / 4 Stroke Experience:","Main Engine Experience*:","Auxiliary Engine Experience**:"];
 const er=[row([cellP("Area",4600,{bold:true}),cellP("Remarks",6800,{bold:true})],true)];
 el.forEach((x,i)=>er.push(row([cellP(x,4600),cellP(exp[i]?.remarks||"",6800)])));
 const et=table([4600,6800],er);
 const il=["Paris MOU, Tokyo MOU, etc.","USCG","RightShip","Classification attendance","Dry Dock experience; pls specify shipyard / vessel age in comments:","Delivery of newbuilding; pls specify shipyard in comments:","Experience with multinational crew"];
 const ir=[row([cellP("Type of inspection",4800,{bold:true,size:17}),cellP("Yes",900,{bold:true,size:17}),cellP("No",900,{bold:true,size:17}),cellP("Comments (Rank, Deficiencies, etc.)",4500,{bold:true,size:17})],true)];
 il.forEach((x,i)=>{const a=insp[i]||{};ir.push(row([cellP(x,4800,{size:16}),cellP(a.yes?"✓":"",900,{size:18}),cellP(a.no?"✓":"",900,{size:18}),cellP(a.comments,4500,{size:16,valign:"top"})]));});
 const it=table([4800,900,900,4500],ir);
 const remarks=clean(r.remarks||r.overallAssessmentComments);
 const rr=[];for(let i=0;i<4;i++)rr.push(row([cellP(i===0?remarks:"",11400,{size:18,margin:90,valign:"top"})]));
 const purposeLabel=purpose==="Promotion"?"Promotion":"Newcomer";
 const method=clean(r.interviewMethod||r.interviewMode||"");
 const footer=table([3800,3800,3800],[
 row([cellP("Date:",3800),cellP("Purpose of interview:",3800),cellP("Completed by:",3800)]),
 row([cellP("Office: "+clean(r.officeMode),3800,{size:17}),cellP("Newcomer "+(purposeLabel==="Newcomer"?"Yes":""),3800,{size:17}),cellP("Name: "+(iv.name||""),3800,{size:17})]),
 row([cellP("Web Camera: "+(method==="Web Camera"?"Yes":""),3800,{size:17}),cellP("Promotion "+(purposeLabel==="Promotion"?"Yes":""),3800,{size:17}),cellP("Position: "+(iv.position||""),3800,{size:17})]),
 row([cellP("Telephone* "+(method==="Telephone"?"Yes":""),3800,{size:17}),cellP("",3800),cellP("Date: "+dateText(iv.date||c.date),3800,{size:17})])
 ]);
 const body=[
 para("INTERCREWING",{bold:true,size:15,align:"right",color:"365F91",after:20}),
 para("SEAFARERS INTERVIEW FORM: "+rank.toUpperCase()+".",{bold:true,size:24,align:"center",after:90,keep:true}),
 ident,para("TO BE COMPLETED BY RECRUITING MANAGER.",{bold:true,size:14,color:"C00000"}),
 para("Previous experience (Last three contracts):",{bold:true,size:20,after:30,keep:true}),ct,
 para("TO BE COMPLETED BY RECRUITING MANAGER.",{bold:true,size:14,color:"C00000"}),
 heading("A","EXPERIENCE ASSESSMENT:"),et,
 para("* MAN B&W, KOBE DIESEL, MAK, PIELSTICK, SULZER, MAN, WARTSILA, etc.",{size:13,color:"C00000"}),
 para("** YANMAR, MAN B&W, WARTSILA, DAIHATSU, DEUTZ, CATERPILLAR, WARTSILA, etc.",{size:13,color:"C00000"}),
 heading("B","INTERNAL / EXTERNAL / OTHER EXPERIENCE"),it,
 heading("C","QUESTIONNAIRE"),qTable(qs.slice(0,7),true),
 para("* Any remarks and comments or/and excellent, very good, good, satisfactory, below satisfactory",{size:13,color:"C00000"}),
 pageBreak,qTable(qs.slice(7),false),
 heading("D","CONCLUSION"),
 table([11400],[row([cellP("CANDIDATE ACCEPTABLE: "+(r.acceptable||""),11400,{bold:true,size:19})])]),
 heading("E","REMARKS (Positive or Negative Aspects of Interview):"),
 table([11400],rr),footer,
 para("*Note: Telephone interviews should be conducted in exceptional circumstances only - there is a risk of interview being completed by a person other than the candidate. Should an interview require to be conducted via telephone, an explanatory note on how identity of the person was verified must be recorded in 'Remarks' section.",{size:14,before:90}),
 para("Form 001 CE - "+(r.formRevision||"Rev.2 / Dec.2026"),{size:14,before:160})
 ];
 return documentXml(body.join(""));
}
function genericXml(r){
 const c=r.candidate||{},qs=qRows(r);
 return documentXml([
 para("SEAFARER INTERVIEW REPORT",{bold:true,size:24,align:"center",after:100}),
 table([5700,5700],[row([cellP("Date: "+dateText(c.date),5700),cellP("Vessel: "+(c.vessel||""),5700)]),row([cellP("Rank / Name: "+(c.rank||"")+" "+(c.name||""),5700),cellP("ID number: "+(c.idNumber||""),5700)])]),
 heading("A","QUESTIONNAIRE"),qTable(qs,true),heading("B","CONCLUSION"),
 table([11400],[row([cellP("CANDIDATE ACCEPTABLE: "+(r.acceptable||""),11400)])]),
 heading("C","REMARKS"),para(r.remarks||""),para("Completed by: "+(r.interviewer?.name||"")+"   Position: "+(r.interviewer?.position||""))
 ].join(""));
}
function crc32(bytes){let crc=-1;for(const b of bytes){crc^=b;for(let k=0;k<8;k++)crc=(crc>>>1)^((crc&1)?0xEDB88320:0);}return (crc^-1)>>>0;}
function put16(v,o,n){v.setUint16(o,n,true);}function put32(v,o,n){v.setUint32(o,n>>>0,true);}
function zipStore(files){
 const enc=new TextEncoder(),locals=[],centrals=[];let offset=0;
 for(const [name,value] of Object.entries(files)){
  const nb=enc.encode(name),data=enc.encode(value),crc=crc32(data),l=new Uint8Array(30+nb.length+data.length),lv=new DataView(l.buffer);
  put32(lv,0,0x04034b50);put16(lv,4,20);put16(lv,6,0);put16(lv,8,0);put16(lv,10,0);put16(lv,12,0);put32(lv,14,crc);put32(lv,18,data.length);put32(lv,22,data.length);put16(lv,26,nb.length);put16(lv,28,0);l.set(nb,30);l.set(data,30+nb.length);locals.push(l);
  const x=new Uint8Array(46+nb.length),v=new DataView(x.buffer);put32(v,0,0x02014b50);put16(v,4,20);put16(v,6,20);put16(v,8,0);put16(v,10,0);put16(v,12,0);put16(v,14,0);put32(v,16,crc);put32(v,20,data.length);put32(v,24,data.length);put16(v,28,nb.length);put16(v,30,0);put16(v,32,0);put16(v,34,0);put16(v,36,0);put32(v,38,0);put32(v,42,offset);x.set(nb,46);centrals.push(x);offset+=l.length;
 }
 const cs=centrals.reduce((n,x)=>n+x.length,0),end=new Uint8Array(22),v=new DataView(end.buffer);put32(v,0,0x06054b50);put16(v,4,0);put16(v,6,0);put16(v,8,locals.length);put16(v,10,locals.length);put32(v,12,cs);put32(v,16,offset);put16(v,20,0);
 return new Blob([...locals,...centrals,end],{type:"application/vnd.openxmlformats-officedocument.wordprocessingml.document"});
}
function makeDocx(r){
 const files={
 "[Content_Types].xml":"<?xml version=\"1.0\" encoding=\"UTF-8\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/word/document.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml\"/><Override PartName=\"/word/styles.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml\"/></Types>",
 "_rels/.rels":"<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"word/document.xml\"/></Relationships>",
 "word/document.xml":r.module==="CE"?ceXml(r):genericXml(r),
 "word/styles.xml":"<?xml version=\"1.0\" encoding=\"UTF-8\"?><w:styles xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii=\"Times New Roman\" w:hAnsi=\"Times New Roman\"/><w:sz w:val=\"18\"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after=\"25\" w:line=\"220\" w:lineRule=\"auto\"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type=\"paragraph\" w:default=\"1\" w:styleId=\"Normal\"><w:name w:val=\"Normal\"/></w:style></w:styles>"
 };
 return zipStore(files);
}
export function downloadWordReport(record){
 if(!record||!record.candidate)throw new TypeError("A valid interview record is required.");
 const blob=makeDocx(record),url=URL.createObjectURL(blob),a=document.createElement("a");
 a.href=url;a.download="Form-001-"+record.module+"-"+(fname(record.candidate.name)||"Candidate")+"-"+(fname(record.candidate.date)||"Interview")+".docx";
 document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
