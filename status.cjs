'use strict';
// Read only this project's tracker layout. Never unpack files to disk, evaluate
// formulas, resolve XML entities externally or follow relationships on the web.
const {inflateRawSync} = require('node:zlib');
const path = require('node:path').posix;
const {safeUrl, linkedin, crc32, statuses} = require('./workbook.cjs');
const MAX_BYTES = 16 * 1024 * 1024;
const MAX_PART = 24 * 1024 * 1024;
const text = new TextDecoder('utf-8', {fatal:true});
const check = (ok, why) => { if (!ok) throw Error(why); };
const labels = ['LinkedIn','Other sources','CV bullet templates'];
const jobs = ['Role · open listing','Company','Listed · IST','Work location','Experience',
  'Annual pay (₹ lakh unless noted)','Status','Job category','Main responsibilities',
  'Requirements and working conditions','Skills and where to learn'];
const cv = ['Skill area','Résumé bullet template','Evidence to check','Matching roles'];

// Use the central directory, including when Excel uses trailing data descriptors.
function archive(bytes) {
  check(bytes instanceof Uint8Array && bytes.length >= 22 && bytes.length <= MAX_BYTES,'Expected an XLSX file up to 16 MiB');
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = i=>b.readUInt16LE(i), u32 = i=>b.readUInt32LE(i);
  let end = b.length-22;
  while(end>=Math.max(0,b.length-65557) && (u32(end)!==0x06054b50 || end+22+u16(end+20)!==b.length)) end--;
  check(end>=0 && u32(end)===0x06054b50 && !u32(end+4),'Invalid or split ZIP archive');
  const count = u16(end+10), start = u32(end+16), entries = new Map();
  check(count>0 && count<=1024 && u16(end+8)===count && start+u32(end+12)===end,'Invalid ZIP directory');
  let off=start, total=0;
  for(let i=0;i<count;i++){
    check(off+46<=end && u32(off)===0x02014b50,'Corrupt ZIP directory');
    const flags=u16(off+8), method=u16(off+10), crc=u32(off+16), compressed=u32(off+20);
    const size=u32(off+24), len=u16(off+28), local=u32(off+42);
    total+=size;
    check(!(flags&1) && [0,8].includes(method) && size<=MAX_PART && total<=64*1024*1024,'Encrypted, oversized or unsupported ZIP entry');
    const name=text.decode(b.subarray(off+46,off+46+len));
    check(name && !entries.has(name) && !/[\0\\]|^\/|(?:^|\/)\.\.(?:\/|$)/.test(name),'Unexpected or duplicate ZIP name');
    check(local+30<=start && u32(local)===0x04034b50 && u16(local+8)===method &&
      u16(local+6)===flags && u16(local+26)===len &&
      text.decode(b.subarray(local+30,local+30+len))===name,'ZIP local entry mismatch');
    const pos=local+30+len+u16(local+28);
    check(pos+compressed<=start,'Incomplete ZIP entry');
    entries.set(name,{pos,compressed,size,method,crc});
    off += 46+len+u16(off+30)+u16(off+32);
  }
  check(off===end,'Truncated ZIP directory');
  return (name,optional=false)=>{
    const e=entries.get(name);
    if(!e && optional)return '';
    check(e,'Missing '+name);
    const raw=b.subarray(e.pos,e.pos+e.compressed);
    const data=e.method===8?inflateRawSync(raw,{maxOutputLength:e.size||1}):raw;
    check(data.length===e.size && crc32(data)===e.crc,'Corrupt '+name);
    return text.decode(data);
  };
}
const entities={amp:'&',lt:'<',gt:'>',apos:"'",quot:'"'};
function decode(s){
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|apos|quot);|&/g,(_,key)=>{
    check(key,'Invalid XML entity');
    return key[0]==='#'?String.fromCodePoint(key[1]==='x'?parseInt(key.slice(2),16):Number(key.slice(1))):entities[key];
  });
}
function xstring(s){
  return s.replace(/_x([0-9a-f]{4})_/gi,(_,h)=>String.fromCharCode(parseInt(h,16))).replace(/\r\n?/g,'\n');
}
// Bounded streaming parser for the subset of XML used by XLSX. Accept namespace
// prefixes, single and double quotes, rich text runs and normal XML references.
function scan(xml, visit){
  const stack=[];
  let p=0, roots=0, nodes=0;
  const attr=/\s+([\w:.-]+)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y;
  function close(){
    const node=stack.pop(), parent=stack.at(-1);
    visit(node,parent?.tag);
    if(parent && ((node.tag==='t' && ['si','is','r'].includes(parent.tag)) ||
       (node.tag==='r' && ['si','is'].includes(parent.tag)) ||
       (parent.tag==='c' && ['is','v'].includes(node.tag)))) {
      parent.value+=node.value;
      check(parent.value.length<=65536,'Cell text too long');
    }
  }
  while(p<xml.length){
    if(xml[p]!=='<'){
      let q=xml.indexOf('<',p); if(q<0)q=xml.length;
      const chunk=xml.slice(p,q);
      const top=stack.at(-1);
      if(top && ['v','t'].includes(top.tag))top.value+=decode(chunk);
      if(!top)check(!chunk.trim(),'Invalid XML text');
      p=q;continue;
    }
    if(xml.startsWith('<?xml ',p) || xml.startsWith('<!--',p)){
      const stop=xml[p+1]==='?'?'?>':'-->',q=xml.indexOf(stop,p+2);
      check(q!==-1,'Unterminated XML instruction');p=q+stop.length;continue;
    }
    const m=/^<(\/?)([\w:.-]+)/.exec(xml.slice(p,p+260));
    check(m,'Unsupported XML declaration or invalid tag');
    p+=m[0].length;
    if(m[1]){
      check(xml[p++]==='>' && stack.at(-1)?.name===m[2],'Mismatched XML tag');
      close();continue;
    }
    check(stack.length<64 && ++nodes<=1500000,'XML complexity limit exceeded');
    if(!stack.length)roots++;
    const a=Object.create(null);
    while(true){
      attr.lastIndex=p;const pair=attr.exec(xml);if(!pair)break;
      check(!(pair[1] in a),'Duplicate XML attribute');
      a[pair[1]]=decode(pair[2]??pair[3]);p=attr.lastIndex;
    }
    while(/\s/.test(xml[p]))p++;
    const empty=xml[p]==='/';if(empty)p++;
    check(xml[p++]==='>','Invalid XML element');
    stack.push({name:m[2],tag:m[2].split(':').pop(),a,value:''});
    if(empty)close();
  }
  check(roots===1 && !stack.length,'Incomplete XML document');
}
function relationships(xml){
  const map=new Map();
  if(xml)scan(xml,({tag,a})=>{
    if(tag!=='Relationship')return;
    check(a.Id && a.Target && a.Type && !map.has(a.Id),'Invalid relationship');
    map.set(a.Id,a);
  });
  return map;
}
const rid=a=>a['r:id']||Object.entries(a).find(([k])=>k.endsWith(':id'))?.[1];
function formats(xml){
  const ids=[],codes=new Map();
  scan(xml,({tag,a},parent)=>{
    if(tag==='numFmt')codes.set(a.numFmtId,a.formatCode);
    if(tag==='xf' && parent==='cellXfs')ids.push(a.numFmtId);
  });
  return ids.map(id=>codes.get(id)||({14:'date',22:'date hh:mm'}[id]||''));
}
function listed(cell,styles,epoch1904){
  if(cell.value==='Unknown')return {date:'',precision:'unknown'};
  const n=Number(cell.value),fmt=styles[cell.style];
  check(cell.kind==='n' && n>=1 && n<2958466 && fmt,'Unrecognised listing date in '+cell.ref);
  const day=Math.round((n-(epoch1904?24107:25569))*86400000);
  const iso=new Date(day).toISOString();
  const time=/h|s{2}/i.test(fmt)||day%86400000!==0;
  return {date:time?iso.replace(/(?:\.000)?Z$/,'+05:30'):iso.slice(0,10),
    precision:fmt.includes('~')?'estimated':fmt.includes('≤')?'on or before':'exact'};
}

function sheet(read,filename,idx,shared,styles,epoch1904){
  const headers=idx===2?cv:jobs, rows=new Map(), links=new Map();
  const rels=relationships(read(path.join(path.dirname(filename),'_rels',path.basename(filename)+'.rels'),true));
  let last=0,expected;
  scan(read(filename),({tag,a,value})=>{
    if(tag==='f')throw Error('Unexpected formula in '+labels[idx]);
    if(tag==='autoFilter'){
      const end=new RegExp('^A3:'+(idx===2?'D':'K')+'(\\d+)$').exec(a.ref);
      check(end,'Changed filter range in '+labels[idx]);expected=Number(end[1]);
    }
    if(tag==='hyperlink'){
      const rel=rels.get(rid(a));
      check(idx<2 && /^[ABK]\d+$/.test(a.ref) && !links.has(a.ref) &&
        rel?.Type.endsWith('/hyperlink') && rel.TargetMode==='External' && safeUrl(rel.Target),'Unsafe or missing hyperlink at '+a.ref);
      links.set(a.ref,rel.Target);
    }
    if(tag!=='c')return;
    const ref=a.r, address=/^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(ref);
    check(address,'Invalid cell address');
    const row=Number(address[2]),col=address[1].charCodeAt(0)-65;
    const kind=a.t||'n';
    if(kind==='s'){
      check(/^\d+$/.test(value) && Number(value)<shared.length,'Missing shared string at '+ref);
      value=shared[Number(value)];
    }else if(kind==='inlineStr'||kind==='str') value=xstring(value);
    else check(kind==='n','Unexpected cell type at '+ref);
    if(!value && kind==='n')return;
    check(row<=20003 && address[1].length===1 && col<headers.length,'Unexpected cell '+ref);
    if(!rows.has(row))rows.set(row,[]);
    const line=rows.get(row);
    check(!line[col],'Duplicate cell '+ref);
    line[col]={value,ref,kind,style:Number(a.s||0)};last=Math.max(last,row);
  });
  check(rows.get(1)?.[0]?.value===labels[idx] && headers.every((s,k)=>rows.get(3)?.[k]?.value===s),'Changed headers on '+labels[idx]);
  check(last===expected,'Missing or extra rows on '+labels[idx]);
  const result=[];
  for(let i=4;i<=last;i++){
    const cells=rows.get(i), where=labels[idx]+' row '+i;
    check(cells && headers.every((_,c)=>cells[c]),'Missing cells at '+where);
    const line=cells.map(c=>c.value);
    if(idx===2){ result.push(line);continue; }
    const [role,company,,place,exp,pay,status,category,description,raw,study]=line;
    const rank=/^(\d+)\. (.+)$/s.exec(role);
    const url=links.get('A'+i),alternate=links.get('B'+i)||'',learn=links.get('K'+i)||'';
    for(const col of ['A','B','K'])links.delete(col+i);
    check(rank && company.trim() && place.trim() && url && linkedin(url)===(idx===0),'Changed job, source or missing link at '+where);
    check(statuses.includes(status),'Unexpected status at '+where+' (column G)');
    const prefix=/^(Reposted|Recruiter page date)\. /.exec(raw);
    const split=study.lastIndexOf('\nLearn at ');
    check(split<0 || learn,'Missing learning URL at '+where);
    result.push({company,title:rank[2],category,location:place.replace('\n',' · '),
      experience:exp==='See listing'?'':exp,pay:pay==='Not listed'?'':pay,status,
      description,requirements:prefix?raw.slice(prefix[0].length):raw,url,
      skills:split<0?study:study.slice(0,split),course:split<0?'':study.slice(split+10),learn,alternate,
      ...listed(cells[2],styles,epoch1904),age:'',observed:'',
      listing:prefix?(prefix[1]==='Reposted'?'Reposted':'Recruiter page'):'Posted',fit:Number(rank[1])});
  }
  check(!links.size,'Misplaced hyperlink on '+labels[idx]);
  return result;
}
function readTracker(bytes){
  try{
    const read=archive(bytes);
    const rels=relationships(read('xl/_rels/workbook.xml.rels'));
    const files=new Map(),shared=[];
    let epoch1904=false;
    scan(read('xl/workbook.xml'),({tag,a})=>{
      if(tag==='workbookPr')epoch1904=['1','true'].includes(a.date1904);
      if(tag!=='sheet')return;
      const r=rels.get(rid(a));
      check(labels.includes(a.name) && !files.has(a.name) && r?.Type.endsWith('/worksheet') && r.TargetMode!=='External','Unexpected sheet '+a.name);
      const target=path.resolve('/xl',r.Target).slice(1);
      check(/^xl\/worksheets\/[^/]+\.xml$/.test(target),'Invalid worksheet path');
      files.set(a.name,target);
    });
    check(files.size===labels.length,'Missing tracker sheet');
    const strings=read('xl/sharedStrings.xml',true);
    if(strings)scan(strings,({tag,value})=>{
      if(tag==='si'){check(shared.length<300000,'Too many strings');shared.push(xstring(value));}
    });
    const styles=formats(read('xl/styles.xml'));
    const [li,other,cvRows]=labels.map((label,i)=>sheet(read,files.get(label),i,shared,styles,epoch1904));
    const seen=new Set();
    for(const row of [...li,...other]){
      check(!seen.has(row.url),'Duplicate tracker URL');
      seen.add(row.url);
    }
    return {linkedin:li,other,cv:cvRows};
  }catch(err){
    throw Error('Cannot read the existing job tracker. '+err.message+'. Check its original layout and Status entries before refreshing.');
  }
}
module.exports={readTracker,MAX_BYTES};
