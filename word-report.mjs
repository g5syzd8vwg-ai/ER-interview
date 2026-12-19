/**
 * Offline, editable DOCX export. CE follows the supplied Form 001 structure.
 * No Auditor Guidance or private guidance fields are read or exported.
 */
const esc = v => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
const clean = v => String(v ?? "").trim();
const fname = v => clean(v).replace(/[^\p{L}\p{N}-]+/gu,"_").replace(/^_+|_+$/g,"").slice(0,60);
const ordinal = n => {const x=n%100;return String(n)+(x>=11&&x<=13?"th":({1:"st",2:"nd",3:"rd"}[n%10]||"th"));};
const formDate = v => {const m=String(v||"").match(/^(\d{4})-(\d{2})-(\d{2})$/);return m?m[3]+"."+m[2]+"."+m[1]:clean(v);};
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
function documentXml(body){return "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?><w:document xmlns:w=\"http://schemas.openxmlformats.org/wordprocessingml/2006/main\"><w:body>"+body+"<w:sectPr><w:pgSz w:w=\"11906\" w:h=\"16838\"/><w:pgMar w:top=\"680\" w:right=\"737\" w:bottom=\"680\" w:left=\"737\" w:header=\"250\" w:footer=\"250\"/></w:sectPr></w:body></w:document>";}
function ceXml(r){
 const c=r.candidate||{},iv=r.interviewer||{},rank=c.rank||"Chief Engineer",purpose=String(r.purpose||""),contracts=r.contracts||[],exp=r.experienceAssessment||[],insp=r.inspectionExperience||[],qs=qRows(r);
 const logo=para("INTERCREWING",{bold:true,size:14,align:"right",color:"365F91",after:25});
 const title=para("SEAFARERS INTERVIEW FORM: CHIEF ENGINEER or 2ENG PROMOTION.",{bold:true,size:22,align:"center",after:90,keep:true});
 const candidate=table([2160,3540,2160,3540],[
  row([cellP("Date:",2160,{bold:true,size:16}),cellP(formDate(c.date),3540,{size:16}),cellP("Vessel:",2160,{bold:true,size:16}),cellP(c.vessel||"",3540,{size:16})]),
  row([cellP("Rank / Name:",2160,{bold:true,size:16}),cellP([rankShort(rank),c.name||""].filter(Boolean).join(" / "),9240,{size:16})]),
  row([cellP("ID number:",2160,{bold:true,size:16}),cellP(c.idNumber||"",9240,{size:16})])
 ]);
 const cr=[row(["Company name","Vessel name / Engine type","Rank / Period in months"].map((x,i)=>cellP(x,[2736,4104,4560][i],{bold:true,size:16})),true)];
 for(let i=0;i<3;i++){const x=contracts[i]||{};cr.push(row([cellP(x.company,2736,{size:15}),cellP(x.vessel||x.vessel_engine,4104,{size:15}),cellP(x.rankPeriod||x.rank_period,4560,{size:15})]));}
 const ct=table([2736,4104,4560],cr);
 const el=["Ship Type Experience:","Trading Area Experience:","2 Stroke / 4 Stroke Experience:","Main Engine Experience*:","Auxiliary Engine Experience**:"];
 const er=[row([cellP("Area",4104,{bold:true,size:16}),cellP("Remarks",7296,{bold:true,size:16})],true)];
 el.forEach((x,i)=>er.push(row([cellP(x,4104,{size:15}),cellP(exp[i]?.remarks||"",7296,{size:15})])));
 const et=table([4104,7296],er);
 const il=["Paris MOU, Tokyo MOU, etc.","USCG","RightShip","Classification attendance","Dry Dock experience; specify shipyard / vessel age in comments","Delivery of newbuilding; specify shipyard in comments","Experience with multinational crew"];
 const ir=[row([cellP("Type of inspection",4446,{bold:true,size:15}),cellP("Yes",912,{bold:true,size:15}),cellP("No",912,{bold:true,size:15}),cellP("Comments (Rank, Deficiencies, etc.)",5130,{bold:true,size:15})],true)];
 il.forEach((x,i)=>{const a=insp[i]||{};ir.push(row([cellP(x,4446,{size:14}),cellP(a.yes?"✓":"",912,{size:15}),cellP(a.no?"✓":"",912,{size:15}),cellP(a.comments||"",5130,{size:14,valign:"top"})]));});
 const it=table([4446,912,912,5130],ir);
 const p1=[logo,title,candidate,para("TO BE COMPLETED BY RECRUITING MANAGER.",{bold:true,size:12,color:"A33",after:10}),para("Previous experience (Last three contracts):",{bold:true,size:17,after:20,keep:true}),ct,para("TO BE COMPLETED BY RECRUITING MANAGER.",{bold:true,size:12,color:"A33",after:10}),heading("A","EXPERIENCE ASSESSMENT:"),et,para("* MAN B&W, KOBE DIESEL, MAK, PIELSTICK, SULZER, MAN, WARTSILA, etc.",{size:11,color:"A33"}),para("** YANMAR, MAN B&W, WARTSILA, DAIHATSU, DEUTZ, CATERPILLAR, WARTSILA, etc.",{size:11,color:"A33"}),heading("B","INTERNAL / EXTERNAL / OTHER EXPERIENCE"),it].join("");
 const qBody=qs.map((q,i)=>row([cellP((i+1)+".",798,{size:14,valign:"center"}),cell([para(q.title,{bold:true,italic:true,size:15,after:10}),para(q.question,{size:13})],6612,{valign:"top"}),cellP([q.comment,q.evaluation?"Evaluation: "+q.evaluation:""].filter(Boolean).join("\n"),3990,{size:13,valign:"top"})]));
 const qtab=table([798,6612,3990],[row([cellP("No",798,{bold:true,size:15}),cellP("Knowledge & Understanding",6612,{bold:true,size:15}),cellP("Comments on reply*",3990,{bold:true,size:15})],true),...qBody]);
 const remarks=String(r.remarks||"").split(/\r?\n/).filter(x=>x.trim());
 const remarksRows=Array.from({length:Math.max(2,remarks.length)},(_,i)=>row([cellP(remarks[i]||"",11400,{size:14,margin:65,valign:"top"})]));
 const p2=[logo,heading("C","QUESTIONNAIRE"),qtab,para("* Any remarks and comments or/and excellent, very good, good, satisfactory, below satisfactory.",{size:11,color:"A33",before:35}),heading("D","CONCLUSION"),table([11400],[row([cellP("CANDIDATE ACCEPTABLE: "+(r.acceptable||"NOT SELECTED"),11400,{bold:true,size:15})])]),heading("E","REMARKS (Positive or Negative Aspects of Interview):"),table([11400],remarksRows)].join("");
 const detail=table([2850,3990,4560],[
  row([cellP("Date: "+formDate(c.date),2850,{bold:true,size:15}),cellP("Purpose of interview:",3990,{bold:true,size:15}),cellP("Completed by:",4560,{bold:true,size:15})]),
  row([cellP("Office:",2850,{size:14}),cellP("Newcomer: "+(/newcomer/i.test(purpose)?"✓":""),3990,{size:14}),cellP("Name: "+(iv.name||""),4560,{size:14})]),
  row([cellP("Web Camera:",2850,{size:14}),cellP("Promotion: "+(/promotion/i.test(purpose)?"✓":""),3990,{size:14}),cellP("Position: "+(iv.position||""),4560,{size:14})]),
  row([cellP("Telephone*:",2850,{size:14}),cellP("",3990,{size:14}),cellP("",4560,{size:14})])
 ]);
 const p3=[logo,para("Interview Details:",{bold:true,size:17,before:110,after:35,keep:true}),detail,para("*Note: Telephone interviews should be conducted in exceptional circumstances only - there is a risk of interview being completed by a person other than candidate. Should an interview require to be conducted via telephone, an explanatory note on how identity of the person was verified must be recorded in the Remarks section.",{size:13,before:260})].join("");
 const foot=n=>para("Form 001 CE - Rev.2 / Dec.2026                                      Page "+n+" of 3",{size:12,before:140});
 return documentXml(p1+foot(1)+pageBreak+p2+foot(2)+pageBreak+p3+foot(3));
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
