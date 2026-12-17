'use strict';
// Dependency-free, portable XLSX writer for this report. Never edits an existing workbook.
const xml = s => String(s ?? '').replace(/[\0-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g,'').slice(0,32000)
  .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const utf8 = s => {
  if (s instanceof Uint8Array) return s;
  const bytes = [];
  for (const c of String(s)) {
    let n=c.codePointAt(0);
    if (n>=0xd800 && n<=0xdfff) n=0xfffd;
    if (n<128) bytes.push(n);
    else if (n<2048) bytes.push(192|(n>>6),128|(n&63));
    else if (n<65536) bytes.push(224|(n>>12),128|((n>>6)&63),128|(n&63));
    else bytes.push(240|(n>>18),128|((n>>12)&63),128|((n>>6)&63),128|(n&63));
  }
  return Uint8Array.from(bytes);
};
const crcTable = Array.from({length:256},(_,i)=>{
  for(let k=0;k<8;k++) i=(i&1)?0xedb88320^(i>>>1):i>>>1;
  return i>>>0;
});
function crc32(bytes){
  let n=0xffffffff;
  for (const b of bytes) n=crcTable[(n^b)&255]^(n>>>8);
  return (n^0xffffffff)>>>0;
}
function zip(files) {
  const pieces=[], directory=[];
  let offset=0;
  const u16=n=>[n&255,(n>>8)&255], u32=n=>[...u16(n),...u16(n>>>16)];
  for(const [path,value] of Object.entries(files)) {
    if(!path || path.startsWith('/') || /\\|(^|\/)\.\.(\/|$)/.test(path)) throw Error('Invalid archive path');
    const name=utf8(path), bytes=utf8(value), size=bytes.length;
    const fields=[20,0,0,8,0,0,0,0,33,0,...u32(crc32(bytes)),...u32(size),...u32(size),...u16(name.length),0,0];
    const local=Uint8Array.from([80,75,3,4,...fields,...name]);
    pieces.push(local,bytes);
    directory.push(Uint8Array.from([80,75,1,2,20,0,...fields,0,0,0,0,0,0,0,0,0,0,...u32(offset),...name]));
    offset+=local.length+size;
  }
  const count=directory.length, length=directory.reduce((acc,b)=>acc+b.length,0);
  if(count>=65535 || length+offset>=0xffffffff) throw Error('Split the input into smaller batches.');
  const end=Uint8Array.from([80,75,5,6,0,0,0,0,...u16(count),...u16(count),...u32(length),...u32(offset),0,0]);
  const out=new Uint8Array(offset+length+end.length);
  let pos=0;
  for(const b of [...pieces,...directory,end]) {out.set(b,pos); pos+=b.length;}
  return out;
}
function safeUrl(url) {
  return typeof url==='string' && url.length<=2000 &&
    /^https:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,63}(?:\/[^\s<>"\\\x00-\x1f]*)?$/i.test(url);
}
const linkedin=url=>safeUrl(url) && /^https:\/\/(?:[\w-]+\.)*linkedin\.com\/jobs\/view\//i.test(url);
const flag=j=>j.precision==='estimated'?'~ ':j.precision==='on or before'?'≤ ':'';
const IST=19800000;
function timestamp(s) {
  if(typeof s!=='string')return 0;
  const m=/^(\d{4}-\d\d-\d\d)(?:[T ]([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?$/i.exec(s.trim());
  if(!m) return 0;
  const day=Date.parse(m[1]+'T00:00:00Z');
  if(!Number.isFinite(day) || new Date(day).toISOString().slice(0,10)!==m[1])return 0;
  if(!m[2])return day-IST;
  return Date.parse(m[0].replace(' ','T')+(m[4]?'':'+05:30'))||0;
}
const mode=j=>String(j.location||'').split(' · ')[0];
const fit=j=>Number(j.fit)||({Remote:1,Hybrid:2,Office:3}[mode(j)]||4);
const compare=(a,b)=>a<b?-1:a>b?1:0;
const order=(a,b)=>timestamp(b.date)-timestamp(a.date)||fit(a)-fit(b)||compare(a.company,b.company)||compare(a.title,b.title)||compare(a.url,b.url);
function arrange(rows) {
  const jobs=[], ids=new Set(), roles=new Set();
  for(const j of [...rows].sort((a,b)=>Number(linkedin(b.url))-Number(linkedin(a.url))||order(a,b))){
    if(!safeUrl(j.url) || !j.title || !j.company)continue;
    const canonical=j.url.split(/[?#]/)[0].replace(/\/$/,'');
    const id=linkedin(j.url)?'li:'+canonical.split('/').pop().split('-').pop():canonical;
    const role=(j.company+'|'+j.title).trim().toLowerCase().replace(/\s+/g,' ');
    if(ids.has(id)||roles.has(role))continue;
    ids.add(id);roles.add(role);jobs.push(j);
  }
  jobs.sort(order);
  return {linkedin:jobs.filter(j=>linkedin(j.url)),other:jobs.filter(j=>!linkedin(j.url))};
}
const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const OFFICE='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG='http://schemas.openxmlformats.org/package/2006/relationships';
const MIME='application/vnd.openxmlformats-officedocument.spreadsheetml.';
const prolog='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const rel=(id,type,target,external=false)=>'<Relationship Id="rId'+id+'" Type="'+OFFICE+'/'+type+'" Target="'+xml(target)+'"'+(external?' TargetMode="External"':'')+'/>';
const relations=body=>prolog+'<Relationships xmlns="'+PKG+'">'+body+'</Relationships>';
function styles(){
  const fonts=['20394A','FFFFFF','115A9B','126659','114B52'].map((color,i)=>
    '<font>'+(i===1||i===4?'<b/>':'')+(i===2||i===3?'<u/>':'')+'<sz val="11"/><color rgb="FF'+color+'"/><name val="Calibri"/></font>').join('');
  const fills=['134750','E2F3F1','F2F7FA'].map(c=>'<fill><patternFill patternType="solid"><fgColor rgb="FF'+c+'"/><bgColor indexed="64"/></patternFill></fill>').join('');
  const formats=['dd mmm yyyy','"~ "dd mmm yyyy','"≤ "dd mmm yyyy','dd mmm yyyy hh:mm:ss'];
  const fmt=formats.map((f,i)=>'<numFmt numFmtId="'+(164+i)+'" formatCode="'+xml(f)+'"/>').join('');
  const patterns=[[0,0],[1,2],[4,3]];
  for(const fill of [0,4]) patterns.push([0,fill],[2,fill],[3,fill],[4,fill],[4,fill,164],[4,fill,165],[4,fill,166],[4,fill,167]);
  const xfs=patterns.map(([font,fill,num=0])=>'<xf fontId="'+font+'" fillId="'+fill+'" numFmtId="'+num+'" borderId="0" xfId="0" applyAlignment="1" applyFont="1" applyFill="1" applyNumberFormat="1"><alignment vertical="center" horizontal="left" wrapText="1"/></xf>').join('');
  return prolog+'<styleSheet xmlns="'+NS+'"><numFmts count="4">'+fmt+'</numFmts><fonts count="5">'+fonts+'</fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'+fills+'</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="'+patterns.length+'">'+xfs+'</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
}
const statuses=['To review','Shortlisted','Applied','Interview','Offer','Declined','Closed'];
const headings=['Role · open listing','Company','Listed · IST','Work location','Experience','Annual pay (₹ lakh unless noted)','Status','Job category','Main responsibilities','Requirements and working conditions','Skills and where to learn'];
const cvHeads=['Skill area','Résumé bullet template','Evidence to check','Matching roles'];
const names=['LinkedIn','Other sources','CV bullet templates'];
function sheet(rows,idx,asOf){
  const cv=idx===3, cols=cv?[28,75,53,39]:[36,22,25,23,16,22,18,24,50,53,58];
  const last=cv?'D':'K', split=cv?1:2, top=cv?'B4':'C4', links=[], rels=[];
  const addr=(c,n)=>String.fromCharCode(c+65)+n;
  const cell=(c,n,value,s,link)=>{
    const a=addr(c,n);
    if(safeUrl(link)){
      rels.push(rel(links.length+1,'hyperlink',link,true));
      links.push('<hyperlink ref="'+a+'" r:id="rId'+(links.length+1)+'"/>');
    }
    const start='<c r="'+a+'" s="'+s+'"';
    if(typeof value==='number')return start+'><v>'+value+'</v></c>';
    return start+' t="inlineStr"><is><t xml:space="preserve">'+xml(value)+'</t></is></c>';
  };
  const row=(num,ht,contents)=>'<row r="'+num+'" ht="'+ht+'" customHeight="1">'+contents+'</row>';
  const tip=cv?'Use only verified work from L&T or NEC Software Solutions. Keep personal projects separate.':'Newest first in Indian time. ~ indicates an estimate. ≤ means on or before. Missing dates appear last. Fit breaks ties.';
  const info=cv?'Replace each bracket with a fact you can explain. Choose examples relevant to the role.':'Open the role or a learning resource by clicking the linked text. Linked companies have an alternate job posting.';
  let body=row(1,26,cell(0,1,names[idx-1],1)+cell(split,1,tip,1))
          +row(2,28,cell(0,2,asOf,2)+cell(split,2,info,2))
          +row(3,34,(cv?cvHeads:headings).map((h,c)=>cell(c,3,h,1)).join(''));
  rows.forEach((j,i)=>{
    const n=i+4, base=3+8*(i%2);
    let values=j, targets={}, dateStyle=base;
    if(!cv){
      const instant=timestamp(j.date);
      let listed='Unknown';
      if(instant>0){
        listed=25569+(instant+IST)/86400000;
        dateStyle=base+(j.precision==='estimated'?5:j.precision==='on or before'?6:j.date.length>10?7:4);
      }
      const label=j.listing==='Reposted'?'Reposted. ':j.listing==='Recruiter page'?'Recruiter page date. ':'';
      values=[String(i+1).padStart(2,'0')+'. '+j.title,j.company,listed,j.location.replace(' · ','\n'),j.experience||'See listing',j.pay||'Not listed',statuses.includes(j.status)?j.status:'To review',j.category,j.description,label+(j.requirements||'Check the employer posting.'),(j.skills||'Check the job description.')+(j.course?'\nLearn at '+j.course:'')];
      targets={0:j.url,1:j.alternate,10:j.learn};
    }
    const height=Math.min(370,Math.max(55,16*Math.max(...values.map((v,c)=>String(v).split('\n').reduce((n,t)=>n+Math.ceil((t.length+1)/(cols[c]*0.8)),0)))+14));
    body+=row(n,height,values.map((v,c)=>{
      let s=cv?(c===0?base+3:base):(c===2?dateStyle:c===1?base+3:base);
      if(safeUrl(targets[c]))s=base+(c===10?2:1);
      return cell(c,n,v,s,targets[c]);
    }).join(''));
  });
  const end=rows.length+3;
  const widths=cols.map((w,c)=>'<col min="'+(c+1)+'" max="'+(c+1)+'" width="'+w+'" customWidth="1"/>').join('');
  const merges=(cv?['B1:D1','B2:D2']:['A1:B1','A2:B2','C1:K1','C2:K2']);
  const validation=(cv||!rows.length)?'':'<dataValidations count="1"><dataValidation type="list" allowBlank="0" showErrorMessage="1" sqref="G4:G'+end+'"><formula1>"'+statuses.join(',')+'"</formula1></dataValidation></dataValidations>';
  const content=prolog+'<worksheet xmlns="'+NS+'" xmlns:r="'+OFFICE+'"><dimension ref="A1:'+last+end+'"/><sheetViews><sheetView workbookViewId="0"><pane xSplit="'+split+'" ySplit="3" topLeftCell="'+top+'" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="'+top+'" sqref="'+top+'"/></sheetView></sheetViews><cols>'+widths+'</cols><sheetData>'+body+'</sheetData><autoFilter ref="A3:'+last+end+'"/><mergeCells count="'+merges.length+'">'+merges.map(a=>'<mergeCell ref="'+a+'"/>').join('')+'</mergeCells>'+validation+(links.length?'<hyperlinks>'+links.join('')+'</hyperlinks>':'')+'</worksheet>';
  return {content,rels:rels.length?relations(rels.join('')):null};
}
function parts(data,asOf) {
  const {linkedin:li,other}=arrange([...data.linkedin,...data.other]);
  const worksheets=[li,other,data.cv].map((rows,i)=>sheet(rows,i+1,asOf||('Snapshot '+data.as_of)));
  const out={};
  const paths=['workbook.xml','styles.xml','worksheets/sheet1.xml','worksheets/sheet2.xml','worksheets/sheet3.xml'];
  out['[Content_Types].xml']=prolog+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'+paths.map((p,i)=>'<Override PartName="/xl/'+p+'" ContentType="'+MIME+(i===0?'sheet.main':i===1?'styles':'worksheet')+'+xml"/>').join('')+'</Types>';
  out['_rels/.rels']=relations(rel(1,'officeDocument','xl/workbook.xml'));
  out['xl/workbook.xml']=prolog+'<workbook xmlns="'+NS+'" xmlns:r="'+OFFICE+'"><bookViews><workbookView activeTab="0"/></bookViews><sheets>'+names.map((name,i)=>'<sheet name="'+name+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>';
  out['xl/_rels/workbook.xml.rels']=relations(names.map((_,i)=>rel(i+1,'worksheet',paths[i+2])).join('')+rel(4,'styles',paths[1]));
  out['xl/styles.xml']=styles();
  worksheets.forEach(({content,rels},i)=>{
    out['xl/'+paths[i+2]]=content;
    if(rels)out['xl/worksheets/_rels/sheet'+(i+1)+'.xml.rels']=rels;
  });
  return out;
}
const workbook=(data,label)=>zip(parts(data,label));
module.exports={workbook,parts,arrange,mode,order,linkedin,safeUrl,timestamp,flag,xml,zip,utf8,crc32,statuses};
