'use strict';
// JobsPipe indexes public listings. Only direct LinkedIn job URLs qualify for this feed.
const {setTimeout:delay}=require('node:timers/promises');
const {timestamp,safeUrl}=require('./workbook.cjs');
const {clean,western}=require('./search.cjs');
const ENDPOINT='https://api.jobspipe.dev/v1/jobs/search';
const titles=[
  'data analyst','reporting analyst','data quality analyst','business intelligence analyst','MIS analyst',
  'BI analyst','data analytics analyst','data insights analyst','digital adoption','transformation','change analyst',
  'change management','change manager','process excellence','process improvement','operational excellence',
  'product manager','product owner','product analyst','product operations','business analyst','business systems analyst',
  'functional analyst','business process analyst','project manager','delivery manager','project coordinator',
  'project lead','scrum master','PMO','technical program','technical programme','technology program','IT program manager',
  'AI automation','workflow automation','AI agent','conversational AI','AI workflow','AI adoption','AI enablement',
  'no code','no-code','prompt engineer','AI product consultant','voice AI','presales','pre-sales','pre sales',
  'systems design','system design','solution design','solutions consultant','solution consultant','functional consultant',
  'solutions architect','solution architect','implementation specialist','implementation consultant','implementation manager',
  'customer success','onboarding specialist','sales development','sales specialist','account executive',
  'sales consultant','business development representative','sales executive','sales engineer'
];
const neighbourhoods=['Andheri','Bandra','BKC','Malad','Goregaon','Kandivali','Borivali','Dahisar','Vile Parle',
  'Santacruz','Jogeshwari','Versova','Juhu','Khar West','Marol','SEEPZ','Oshiwara'];
function queries(){
  const base={source_or:['linkedin'],status:'active',job_country_code_or:['IN'],posted_at_max_age_days:7,
    job_title_or:titles,order_by:[{field:'posted_at',desc:true}]};
  return [
    ['India remote',{...base,remote:true,limit:25}],
    ['Mumbai',{...base,job_location_or:['Mumbai',...neighbourhoods],work_arrangement_or:['hybrid','onsite'],limit:15}]
  ];
}
function link(value){
  if(!safeUrl(value))return '';
  const u=new URL(value);
  if(!/(?:^|\.)linkedin\.com$/i.test(u.hostname))return '';
  const id=u.pathname.match(/^\/jobs\/view\/(?:[^/]+-)?([1-9]\d*)\/?$/i)?.[1];
  return id?'https://www.linkedin.com/jobs/view/'+id+'/':'';
}
const strings=v=>Array.isArray(v)?v.filter(x=>typeof x==='string'):[];
const str=v=>typeof v==='string'?clean(v):'';
function normalizeListing(row,now){
  if(!row||typeof row!=='object'||row.has_blurred_data||row.closed_at||
     (row.status&&row.status!=='active')|| (row.expires_at&&timestamp(row.expires_at)<=now))return;
  const sources=Array.isArray(row.sources)?row.sources.filter(x=>/^linkedin$/i.test(x?.provider)):[];
  const url=[...sources.map(x=>x.url),row.source_url,row.url,row.final_url].map(link).find(Boolean);
  const company=str(row.company)||str(row.company_object?.name),title=str(row.job_title),description=str(row.description);
  const date=row.reposted&&row.date_reposted||row.date_posted;
  const when=timestamp(date);
  if(!url||!company||!title||!description||!when||when<now-7*86400000||when>now)return;
  const countries=[str(row.country_code),...strings(row.country_codes)].filter(Boolean);
  if(countries.length&&!countries.some(s=>/^IN$/i.test(s)))return;
  const locs=[row.location,row.long_location,row.short_location,...strings(row.cities),row.country].map(str).filter(Boolean);
  let place=locs.find(s=>western.test(s))||locs[0]||'';
  if(!/\bindia\b/i.test(place)&&countries.some(s=>/^IN$/i.test(s)))place=[place,'India'].filter(Boolean).join(', ');
  const kind=str(row.work_arrangement).toLowerCase();
  const mode=row.hybrid||kind==='hybrid'?'Hybrid':kind==='onsite'?'On-site':
    row.remote||kind==='remote'?'Remote':'';
  if(mode!=='Remote'&&!western.test(place)){
    // Trust a clearly labelled job location only, never a neighbourhood mentioned in passing.
    const label=description.match(/\b(?:job location|work location|office location|location|based in)\s*(?:[:–—-]\s*)?([^.;|\n]{1,72})/i)?.[1];
    if(label&&western.test(label)&&!/\b(?:or|and)\b|[/&]/i.test(label))place=label+', '+place;
  }
  const location=(mode+' '+place).trim();
  if(mode!=='Remote'&&locs.some(s=>/\b(?:thane|navi mumbai|pune|hyderabad|bengaluru|delhi)\b/i.test(s)))return;
  if(!/\bindia\b|\bworldwide\b|\banywhere in the world\b/i.test(location))return;
  const salary=String(row.salary_currency||'').toUpperCase()==='INR'&&Number.isFinite(row.min_annual_salary)&&row.min_annual_salary>0
    ?Number((row.min_annual_salary/100000).toFixed(3))+' LPA minimum':'';
  const pay=str(row.salary_string)||salary;
  const experience=str(row.experience_text)||(Number.isFinite(row.experience_years_min)?row.experience_years_min+'+ years':'');
  const alternate=[row.final_url,row.url].find(u=>safeUrl(u)&&new URL(u).pathname!=='/'&&
    !/(?:^|\.)(?:linkedin\.com|jobspipe\.dev)$/i.test(new URL(u).hostname))||'';
  return {url,company,title,date,location,description,source:'JobsPipe',pay,salary,alternate,experience,
    listing:row.reposted?'Reposted':'Posted'};
}
async function readPage(response){
  let size=0;
  const pieces=[];
  for await(const chunk of response.body){
    if((size+=chunk.length)>12*1024*1024)throw Error('Response too large');
    pieces.push(chunk);
  }
  const data=JSON.parse(Buffer.concat(pieces).toString('utf8')).data;
  if(!Array.isArray(data))throw Error('Missing jobs');
  return data;
}
const messages={401:'key rejected. Run Refresh.cmd --configure to replace it.',403:'access denied. Check your JobsPipe account.',
  402:'no credits available. Check JobsPipe before the next run.',429:'rate limit reached. Try later.'};
async function collectLinkedIn({key,fetchImpl=fetch,now=Date.now(),wait=delay}={}){
  const jobs=new Map(),notices=[];
  let received=0,successful=0;
  if(!key||!/^[!-~]{1,2048}$/.test(key))return {jobs:[],notices:['LinkedIn skipped. Set a valid JobsPipe API key.'],received,successful};
  for(const [scope,body] of queries()){
    if(successful)await wait(550);
    const prefix='LinkedIn ('+scope+') via JobsPipe: ';
    try{
      const response=await fetchImpl(ENDPOINT,{method:'POST',redirect:'error',signal:AbortSignal.timeout(22000),
        headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(body)});
      if(!response.ok){
        notices.push(prefix+(messages[response.status]||'HTTP '+response.status+'. Check service availability.'));
        if(messages[response.status])break;
        continue;
      }
      const rows=await readPage(response);
      received+=rows.length;successful++;
      for(const item of rows.slice(0,body.limit)){
        try{
          const job=normalizeListing(item,now);
          if(job&&(!jobs.has(job.url)||timestamp(job.date)>timestamp(jobs.get(job.url).date)))jobs.set(job.url,job);
        }catch{/* Discard individual malformed listings. */}
      }
    }catch(e){
      // Errors and HTTP bodies may contain sensitive information. Never log them.
      notices.push(prefix+(e?.name==='TimeoutError'?'request timed out.':'network error or invalid response.'));
    }
  }
  if(received&&!jobs.size)notices.push('No recent, complete LinkedIn job records with direct posting URLs were returned.');
  return {jobs:[...jobs.values()],notices,received,successful};
}
module.exports={collectLinkedIn,queries,normalizeListing,link};
