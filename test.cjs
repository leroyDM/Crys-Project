'use strict';
const w=require('./workbook.cjs');
const s=require('./search.cjs');
const data=require('./data/listings.json');

function decode(bytes) {
  let text='';
  for(const b of bytes)text+='%'+b.toString(16).padStart(2,'0');
  return decodeURIComponent(text);
}
// Independent ZIP reader. Check central entries, local names, lengths, offsets and checksums.
function unpack(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u16=i=>view.getUint16(i,true), u32=i=>view.getUint32(i,true);
  const eof=bytes.length-22;
  if(u32(eof)!==0x06054b50||u16(eof+8)!==u16(eof+10))throw Error('ZIP end');
  let c=u32(eof+16), offset=0;
  if(c+u32(eof+12)!==eof)throw Error('Directory size');
  const out={};
  for(let n=0;n<u16(eof+10);n++){
    const i=u32(c+42), length=u32(c+24);
    if(i!==offset||u32(i)!==0x04034b50||u32(c)!==0x02014b50||u16(i+8)!==0)throw Error('ZIP structure');
    const name=decode(bytes.slice(c+46,c+46+u16(c+28)));
    const local=decode(bytes.slice(i+30,i+30+u16(i+26)));
    const start=i+30+u16(i+26)+u16(i+28);
    const payload=bytes.slice(start,start+length);
    if(local!==name||name in out||u32(i+18)!==length||u32(c+20)!==length||w.crc32(payload)!==u32(c+16)||u32(i+14)!==u32(c+16))throw Error('ZIP integrity '+name);
    out[name]=payload;
    offset=start+length;
    c+=46+u16(c+28)+u16(c+30)+u16(c+32);
  }
  if(c!==eof||offset!==u32(eof+16))throw Error('Archive offsets');
  return out;
}
function balanced(xml){
  const stack=[];
  for(const m of xml.matchAll(/<(\/?)([a-zA-Z][\w:]*)[^>]*>/g)){
    if(m[1]){if(stack.pop()!==m[2])return false;}
    else if(!m[0].endsWith('/>'))stack.push(m[2]);
  }
  return stack.length===0&&!/&(?!(?:amp|lt|gt|quot|apos|#[0-9]+);)/.test(xml);
}
async function tests(){
  let checks=0;
  const ok=(value,message)=>{if(!value)throw Error('Test failed: '+message);checks++;};
  const rows=[...data.linkedin,...data.other];
  const sorted=w.arrange(rows.slice().reverse());
  ok(sorted.linkedin.length===25&&sorted.other.length===23&&data.cv.length===24,'sheet counts');
  ok(rows.filter(r=>r.date).length===46,'known dates');
  ok(rows.filter(r=>w.mode(r)==='Remote').length===41,'remote count');
  ok(rows.filter(r=>w.mode(r)==='Hybrid').length===6,'hybrid count');
  ok(rows.filter(r=>w.mode(r)==='Office').length===1,'office count');
  ok(w.crc32(w.utf8('123456789'))===0xcbf43926,'CRC standard vector');
  ok(decode(w.utf8('₹ · 📅 résumé'))==='₹ · 📅 résumé','UTF-8');
  ok(w.timestamp('2026-12-12T14:00:00Z')===w.timestamp('2026-12-12T19:30:00+05:30'),'timezone equality');
  ok(w.timestamp('2026-12-12T14:00:00.915Z')>w.timestamp('2026-12-12T19:30:00+05:30'),'subsecond order');
  ok(w.timestamp('2026-12-12T14:00:00Z')>w.timestamp('2026-12-12T19:29:00+05:30'),'time order over same date');
  ok(w.timestamp('2026-12-12')===w.timestamp('2026-12-11T18:30:00Z'),'IST start');
  for(const d of ['','not listed','2026-02-30','2026-12-17T99:30:00Z'])ok(w.timestamp(d)===0,'invalid dates');
  for(const url of ['file:///etc/passwd','javascript:test','https://a.com/abc"','http://a.com','https://user@a.com/x'])ok(!w.safeUrl(url),'invalid URL');
  ok(!w.linkedin('https://linkedin.com.example.org/jobs/view/5'),'fake LinkedIn host');
  ok(w.linkedin('https://in.linkedin.com/jobs/view/role-5'),'LinkedIn host');
  const book=w.workbook(data);
  const files=unpack(book);
  ok(w.crc32(book)===2605366516,'release checksum');
  const regenerated=w.workbook({...sorted,cv:data.cv,as_of:data.as_of});
  ok(book.length===regenerated.length&&book.every((b,i)=>b===regenerated[i]),'identical workbook after reshuffle');
  ok(Object.keys(files).length===10,'document parts');
  for(const [name,bytes] of Object.entries(files))ok(balanced(decode(bytes)),name+' XML');
  const workbook=decode(files['xl/workbook.xml']);
  for(const part of ['LinkedIn','Other sources','CV bullet templates'])ok(workbook.includes('name="'+part+'"'),'tab '+part);
  let total=0;
  for(const [index,source] of ['linkedin','other'].entries()){
    const list=sorted[source];
    const xml=decode(files['xl/worksheets/sheet'+(index+1)+'.xml']);
    const rels=decode(files['xl/worksheets/_rels/sheet'+(index+1)+'.xml.rels']);
    ok(xml.includes('sqref="G4:G'+(list.length+3)+'"'),'dropdown');
    ok(xml.includes('state="frozen"')&&xml.includes('autoFilter ref="A3:K'+(list.length+3)),'filter and freeze');
    ok((xml.match(/<row /g)||[]).length===3+list.length,'row count');
    let prev=Infinity;
    list.forEach((j,i)=>{
      const n=i+4;
      const time=w.timestamp(j.date);
      ok(time<=prev,'newest first');prev=time;
      const line=xml.split('<row r="'+n+'"')[1].split('</row>')[0];
      ok(line.includes(w.xml(j.company))&&line.includes(w.xml(j.title))&&line.includes(w.xml(j.skills)),'role content');
      ok(line.includes(time?'<v>'+(25569+(time+19800000)/86400000)+'</v>':'Unknown'),'listing date');
      ok(w.linkedin(j.url)===(index===0),'source split');
      const dates={estimated:5,'on or before':6,exact:4,unknown:0};
      ok(line.includes('r="C'+n+'" s="'+(3+8*(i%2)+dates[j.precision])+'"'),'date markers');
      for(const [c,url] of [['A',j.url],['B',j.alternate],['K',j.learn]]){
        if(!url)continue;
        const id=xml.split('hyperlink ref="'+c+n+'" r:id="')[1].split('"')[0];
        ok(rels.split('Id="'+id+'"')[1].split('/>')[0].includes('Target="'+w.xml(url)+'"'),'link association');total++;
      }
    });
  }
  ok(total===104,'all 104 links');
  const cv=decode(files['xl/worksheets/sheet3.xml']);
  for(const line of data.cv)ok(line.every(x=>cv.includes(w.xml(x))),'CV row');
  const base={title:'Product Manager',company:'Acme',url:'https://example.org/jobs/5',description:'Own the SaaS product roadmap.',location:'Remote India',date:'2026-12-17T12:00:00Z'};
  const accepts=x=>!!s.classify({...base,...x});
  ok(accepts({}),'India');
  ok(accepts({location:'Remote worldwide'}),'global remote');
  ok(!accepts({location:'Remote USA'}),'US only');
  ok(!accepts({description:'Must write code in Python.'}),'coding excluded');
  ok(accepts({description:'No coding required. SQL optional.'}),'optional skill');
  ok(!accepts({title:'Senior Java Developer'}),'developer excluded');
  ok(accepts({location:'Hybrid Andheri East, Mumbai'}),'western suburb');
  ok(!accepts({location:'Hybrid Navi Mumbai'}),'Navi Mumbai');
  ok(!accepts({location:'Hybrid Mumbai'}),'unspecified Mumbai');
  ok(!accepts({location:'Office Goregaon, Mumbai'}),'unknown pay');
  const office={location:'Onsite Goregaon, Mumbai',description:'5 days in office. ₹22–25 LPA.'};
  ok(accepts(office),'onsite salary');
  ok(!accepts({...office,description:'5 days in office. Up to 25 LPA.'}),'ceiling');
  ok(!accepts({...office,description:'5 days in office. 7 LPA.'}),'low salary');
  ok(!accepts({...office,description:'6 days in office. 25 LPA.'}),'days required');
  const li={...base,url:'https://www.linkedin.com/jobs/view/12'};
  const only=s.screen([base,li,li],data);
  ok(only.linkedin.length===1&&only.other.length===0,'LinkedIn duplicate priority');
  const extremes=[{...base,date:'',url:base.url+'/b',title:'Business Analyst'},base,{...base,company:'New',date:'2026-12-17T12:00:01Z',url:base.url+'/c'}];
  const order=s.screen(extremes,data).other;
  ok(order.length===3&&order[0].company==='New'&&order[2].date==='','exact descending time, null last');
  const other={...base,company:'=HYPERLINK("bad")',title:'Product Manager <x> & "test"',description:'<formula>\0'};
  const literal=w.parts({linkedin:[],other:[other],cv:[]})['xl/worksheets/sheet2.xml'];
  ok(literal.includes('&lt;x&gt;')&&!literal.includes('<f>')&&!literal.includes('\0'),'escape and formula safety');
  ok(s.parseFile('roles.json',JSON.stringify([base])).length===1,'JSON intake');
  const saved='<script type="application/ld+json">'+JSON.stringify({'@type':'JobPosting',title:base.title,hiringOrganization:{name:'Acme'},description:base.description,url:li.url,datePosted:base.date,jobLocationType:'TELECOMMUTE',applicantLocationRequirements:{name:'India'}})+'</script>';
  ok(s.screen(s.parseFile('saved.html',saved),data).linkedin.length===1,'JobPosting import');
  ok(s.parseFile('profile.html','<body>Profile</body>').length===0,'ignore unrelated page');
  ok(s.searches().flatMap(r=>r.slice(1)).every(u=>u.includes('sortBy=DD')&&u.startsWith('https://www.linkedin.com/jobs/search/')),'LinkedIn links');
  const now=base.date;
  const read=async url=>{
    if(url.includes('fail'))throw Error('Offline');
    if(url.includes('greenhouse'))return {jobs:[{title:base.title,absolute_url:base.url,first_published:now,content:'<p>Roadmap</p>',location:{name:base.location}}]};
    if(url.includes('lever'))return [{text:base.title,hostedUrl:base.url,descriptionPlain:'Test',categories:{location:'India'},workplaceType:'remote'}];
    return {jobs:[{title:base.title,location:'India',workplaceType:'Remote',descriptionPlain:'Test',publishedAt:now,jobUrl:base.url},{isListed:false}]};
  };
  const got=await s.collect(read,[['A','Greenhouse','x'],['B','Lever','y'],['C','Ashby','z'],['D','Lever','fail']]);
  ok(got.jobs.length===3&&got.notices.length===1,'partial outage');
  ok(got.jobs.filter(j=>j.date===now).length===2&&got.jobs.some(j=>j.date===''),'publish date only');
  const empty=await s.collect(async()=>{throw Error('unavailable');});
  ok(empty.jobs.length===0&&empty.notices.length===s.boards.length,'offline');
  const cross=data.linkedin.find(j=>j.company==='Alpaca');
  const linked=s.screen([{...base,company:'Alpaca',url:cross.alternate,description:'2+ years of product management experience.',location:'India India Remote'}],data).linkedin[0];
  ok(linked.url===cross.url&&linked.alternate===cross.alternate,'verified same requisition');
  ok(linked.date===base.date&&linked.experience==='2+ years','employer listing timestamp and experience');
  ok(linked.location==='Remote · India','location deduplication');
  const both=[base,li].map((j,i)=>({...j,company:'First '+i}));
  for(const j of [...both])both.push({...j,company:j.company+' 2',url:j.url+'2',date:'2026-12-17T12:00:01Z'});
  const byTime=s.screen(both,data);
  for(const src of ['linkedin','other']){
    ok(byTime[src].length===2&&byTime[src][0].date.endsWith('01Z'),'newest first on '+src);
  }
    const matches=(title,description,location='Remote India')=>s.classify({...base,title,description,location})?.category;
  for (const title of ['Data Analyst','Data Quality Analyst','Reporting Analyst','Senior Data Analyst','MIS Analyst','Business Intelligence Analyst','Product Data Analyst','Analyst - Data']) {
    ok(matches(title,'Power BI dashboards. Excel. SQL optional. Python is a plus.')==='Data Analyst',title+' acceptable');
    for(const d of ['Write SQL queries','R required','VBA required','Python is necessary','Expertise in DAX','Python optional but SQL mandatory','SQL essential and Python optional','Maintain SQL pipelines','Must have hands-on programming experience.'])ok(!matches(title,d),title+' coding excluded: '+d);
  }
  for (const title of ['Change Management Analyst','Senior Change Manager','Business Transformation Lead','Digital Transformation Manager','AI Transformation Specialist','Process Improvement Manager','Business Process Management Consultant','SAP OCM Consultant']){
    ok(matches(title,'ERP system adoption and business workshops.')==='Transformation',title+' transformation');
    ok(!matches(title,'ERP system adoption with mandatory Python.'),title+' noncoding');
    ok(!matches(title,'ERP rollout.','Hybrid Powai, Mumbai'),title+' location');
  }
  for(const location of ['Hybrid Bandra East','Hybrid Mumbai Andheri','Hybrid · BKC','Hybrid Borivali West','Hybrid Goregaon East'])ok(matches('Data Analyst','Excel PivotTables',location)==='Data Analyst',location);
  for (const location of ['Remote US only','Hybrid Thane','Hybrid Mumbai','Mumbai','Hybrid Lower Parel','Hybrid Powai','Remote India US only','Hybrid Andheri or Pune'])ok(!matches('Data Analyst','Data validation with Excel.',location),'ambiguous '+location);
  for (const desc of ['Hybrid schedule','Must reside in Pune.','Two days in the office','No remote work permitted','This position has been filled.'])ok(!matches('Data Analyst',desc),'conflicting restrictions');
  ok(!matches('Transformation Manager','Food preparation and menu design.'),'unrelated transformation');
  ok(!matches('Data Analyst','Process applications','Office · Malad'),'missing office pay');
  const stress=Array.from({length:1250},(_,n)=>({...base,company:'Office '+n,url:(n%2?'https://in.linkedin.com/jobs/view/':'https://jobs.example.org/post/')+(40000+n),date:n%19?'2026-12-'+String(1+n%16).padStart(2,'0')+'T04:44:'+String(n%60).padStart(2,'0')+'Z':'',title:n%2?'Data Analyst':'Digital Transformation Analyst'}));
  const large=s.screen(stress.concat(stress.slice().reverse()),data);
  for(const name of ['linkedin','other']){
    ok(large[name].length===625,'bulk deduplication '+name);
    ok(large[name].every((r,i,a)=>!i||w.timestamp(a[i-1].date)>=w.timestamp(r.date)),'bulk ordering '+name);
    ok(!large[name].at(-1).date,'undated after dated in '+name);
  }
  const many=unpack(w.workbook(large,'Batch'));
  ok(decode(many['xl/worksheets/sheet2.xml']).includes('G4:G628'),'extended validation');
  const damaged=book.slice();damaged[200]^=32;
  let rejected=false;try{unpack(damaged);}catch{rejected=true;}
  ok(rejected,'detect damaged file');
  ok(s.searches().length===16,'16 families including new roles');
  for(const name of ['linkedin','other'])ok(data[name].some(j=>j.category==='Transformation'),'both sheets have transformation');
  ok(data.linkedin.some(j=>j.category==='Data Analyst'),'Data Analyst present');
  const levers=Array.from({length:7},(_,n)=>({...base,source:'Lever',date:'',url:'https://jobs.lever.co/example/1234-a'+n,created:'2026-12-02T01:23:00Z'}));
  levers[4].url='https://example.org/lead/1';
  levers[5].date='2026-12-07';
  levers[6].title='Python Developer';
  const requested=[];
  const dates=await s.fillDates(levers,async url=>{
    requested.push(url);
    if(url.endsWith('0'))return '<script type="application/ld+json">{"@type":"JobPosting","datePosted":"2026-12-10"}</script>';
    if(url.endsWith('1'))return '<script type="application/ld+json">invalid</script><script type="application/ld+json">{"@graph":[{"@type":"JobPosting","datePosted":"2026-12-11T03:05:15Z"}]}</script>';
    if(url.endsWith('2'))return '<script type="application/ld+json">{"@type":"Article","datePosted":"2026-12-12"}</script>';
    throw Error('network failure');
  });
  ok(requested.length===4&&dates===2,'only matching approved employer detail pages requested');
  ok(levers[0].date==='2026-12-10'&&!levers[0].approx,'prefer posted date over creation date');
  ok(levers[1].date==='2026-12-11T03:05:15Z','retain published time');
  ok(levers[2].date===levers[2].created&&levers[2].approx,'ignore unrelated date');
  ok(levers[3].approx&&s.screen([levers[3]],data).other[0].precision==='estimated','label estimates after timeout');
  ok(!levers[4].date&&!levers[6].date&&levers[5].date==='2026-12-07','skip unrelated URLs and jobs with timestamps');
  return checks;
}
module.exports=tests;
module.exports.unpack=unpack;
