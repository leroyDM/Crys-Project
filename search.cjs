'use strict';
const {arrange,safeUrl,linkedin,timestamp}=require('./workbook.cjs');
const platforms={
  Greenhouse:'https://boards-api.greenhouse.io/v1/boards/{id}/jobs?content=true',
  Lever:'https://api.lever.co/v0/postings/{id}?mode=json',
  Ashby:'https://api.ashbyhq.com/posting-api/job-board/{id}?includeCompensation=true'
};
const boards=[
  ['Alpaca','Greenhouse','alpaca'],['Lingaro','Lever','lingarogroup'],['NiCE','Greenhouse','nice'],
  ['AlphaSense India','Greenhouse','alphasenseindia'],['Precision Medicine Group','Greenhouse','precisionmedicinegroup'],
  ['Twilio','Greenhouse','twilio'],['Workera AI','Greenhouse','workera'],
  ['Highstreet IT','Lever','highstreetit'],['Drivetrain','Lever','drivetrain'],['HighLevel','Lever','gohighlevel'],
  ['Weave','Ashby','weave'],['SigNoz','Ashby','signoz'],['Emergence Software','Ashby','emergence'],['SpotOn','Ashby','spoton']
];
function clean(v) {
  return String(v??'').replace(/&lt;/gi,'<').replace(/&gt;/gi,'>').replace(/&amp;/gi,'&')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').replace(/<(?:br|\/p|li|\/li|\/div)\b[^>]*>/gi,'. ')
    .replace(/<[^>]*>/g,' ').replace(/&nbsp;/gi,' ').replace(/&quot;/gi,'"').replace(/&#(?:39|x27);/gi,"'")
    .replace(/(?:\.\s*){2,}/g,'. ').replace(/\s+/g,' ').trim();
}
function normalize(board,item){
  const [company,src]=board;
  let title,location,description,url,date;
  if(src==='Greenhouse'){
    title=item.title;location=item.location?.name;description=item.content;
    url=item.absolute_url; date=item.first_published;
  }else if(src==='Lever'){
    title=item.text; location=[item.categories?.location,item.country==='IN'?'India':item.country,item.workplaceType].filter(Boolean).join(' ');
    description=[item.descriptionPlain||item.description,...(item.lists||[]).map(o=>o.text+' '+o.content),
      item.additionalPlain,item.salaryDescriptionPlain].filter(Boolean).join('. ');
    url=item.hostedUrl||item.applyUrl;date=item.publishedAt;
  }else{
    title=item.title;
    const country=item.address?.postalAddress?.addressCountry;
    location=[item.location,country==='IN'?'India':country,item.workplaceType].filter(Boolean).join(' ');
    description=[item.descriptionPlain||item.descriptionHtml,item.compensation?.scrapeableCompensationSalarySummary].filter(Boolean).join('. ');
    url=item.jobUrl||item.applyUrl;date=item.publishedAt;
  }
  const created=src==='Lever'&&Number.isSafeInteger(item.createdAt)&&item.createdAt>946684800000&&item.createdAt<Date.now()+86400000?new Date(item.createdAt).toISOString():'';
  return {company,title:clean(title),location:clean(location),description:clean(description),date:typeof date==='string'?date:'',url,source:src,created};
}
async function download(url,html=false){
  const res=await fetch(url,{signal:AbortSignal.timeout(html?8500:25000),redirect:'error',headers:{Accept:html?'text/html':'application/json'}});
  if(!res.ok)throw Error('HTTP '+res.status);
  const pieces=[];let total=0;
  for await(const chunk of res.body){
    total+=chunk.length;
    if(total>16*1024*1024)throw Error('Response exceeds 16 MiB');
    pieces.push(chunk);
  }
  const body=Buffer.concat(pieces).toString('utf8');
  return html?body:JSON.parse(body);
}
async function collect(read=download,selected=boards){
  const jobs=[],notices=[];let next=0;
  async function worker(){
    while(next<selected.length){
      const board=selected[next++], [name,platform,slug]=board;
      try{
        const response=await read(platforms[platform].replace('{id}',slug));
        const listings=platform==='Lever'?response:response.jobs;
        if(!Array.isArray(listings))throw Error('Unexpected response');
        let bad=0;
        for(const item of listings) {
          try{
            if(item?.isListed===false)continue;
            const job=normalize(board,item);
            if(job.title&&safeUrl(job.url))jobs.push(job);else bad++;
          }catch{bad++;}
        }
        if(bad)notices.push(name+' skipped '+bad+' incomplete listings');
      }catch{notices.push(name+' did not return usable results.');}
    }
  }
  await Promise.all(Array.from({length:4},()=>worker()));
  return {jobs,notices:notices.sort()};
}
const topics=[
  ['Transformation',/\b(?:business process management consultant|ocm consultant|change manager|change analyst|transformation lead)\b|\b(?:digital|business|enterprise|organisational|organizational|process|finance|technology|it|ai|operations?|strategy|hr|data|customer|service|workforce|agile|erp)\b.{0,30}\btransformation\b|\btransformation (?:analyst|manager|lead|consultant|director|specialist|programme?|project)|\b(?:process improvement|change management|business change|change adoption|process excellence|digital adoption|operational excellence)\b/i],
  ['Data Analyst',/\bdata analytics analyst\b|\b(?:data (?:quality |reporting |insights? |visuali[sz]ation )?analyst|analyst\s*[-–,:/]\s*data\b|reporting analyst|mi[s]? analyst|business intelligence analyst|bi analyst|data analytics? (?:associate|specialist))\b/i],
  ['AI agents',/voice ai|conversational ai|ai agent|prompt (?:design|engineer|specialist)|ai product consultant/i],
  ['AI adoption',/ai adoption|artificial intelligence consultant|ai enablement|ai transformation consultant/i],
  ['AI automation',/no[ -]?code|ai workflow|(?:marketing|business|ai|workflow) automation|clay expert/i],
  ['Technical program',/(?:technical|technology|it) (?:programme?|portfolio) (?:manager|coordinator|lead)/i],
  ['Product management',/product (?:manager|owner|analyst|associate|operations)|product management/i],
  ['Business analysis',/business (?:systems? |process )?analyst|functional analyst|salesforce analyst|commercial operations analyst/i],
  ['Project management',/project (?:manager|management|lead|coordinator)|delivery manager|\bpmo\b|scrum master|resource management executive/i],
  ['Solution design',/solution[s]? (?:architect|consultant|design)|pre[ -]?sales|functional consultant|systems? design (?:analyst|consultant)/i],
  ['Implementation',/implementation (?:specialist|manager|consultant)|onboarding (?:specialist|manager)/i],
  ['Customer success',/customer (?:success|experience) (?:manager|lead|specialist|associate|director)|director.+customer success/i],
  ['Tech sales',/sales (?:development|consultant|specialist|representative|executive|engineer)|account executive|business development representative/i]
];
const western=/\b(?:andheri|malad|goregaon|borivali|kandivali|dahisar|bandra|bkc|vile parle|santacruz|jogeshwari|versova|juhu|khar west|marol|seepz|oshiwara)\b/i;
function classify(raw,minLpa=15){
  const title=clean(raw.title),desc=clean(raw.description),loc=clean(raw.location),both=loc+'. '+(raw.salary||raw.pay ? clean(raw.salary||raw.pay)+'. ' : '')+desc;
  if(!raw.company||!title||!desc||!safeUrl(raw.url)||/applications closed|no longer accepting|position (?:has been )?filled/i.test(desc))return;
  const category=topics.find(([,pattern])=>pattern.test(title))?.[0];
  if(!category||/software engineer|developer|data scientist|test automation|sdet|machine learning engineer|devops engineer/i.test(title))return;
  if(/^(Tech sales|Customer success|Business analysis|Project management|Implementation)$/.test(category)&&
      !/\b(?:tech|technology|it project|saas|software|crm|cloud|ai|erp|api|jira|salesforce|sap|digital|platform|agile|fintech|scrum)\b/i.test(title+' '+desc))return;
  if(category==='Transformation'&&!/\b(?:technology|digital|tech|software|automation|ai|saas|cloud|platform|crm|erp|system|systems|sap|it|agile|data|transformation office)\b/i.test(title+' '+desc))return;
  if(/(?:programmer|software development engineer|data engineer|data scientist|etl developer|developer|architect and engineer)/i.test(title))return;
  const code=/\b(?:coding|programming|python|javascript|java|typescript|c\+\+|sql|t-sql|mysql|postgresql|pyspark|vba|dax|power query m|r programming|r language|scripting|write code|writing code|hands-on development)\b/i;
  for(const part of [title,...desc.split(/[.;\n]/)]){
    const phrase=part.replace(/\b(?:no |without |non[- ]|does not require )(?:writing )?(?:any )?(?:code|coding|programming|scripting)\b/gi,'');
    const clauses=phrase.replace(/\b(?:SQL|Python|R|VBA|DAX)(?:\s+(?:is\s+)?(?:optional|not required|not mandatory|preferred|a plus))\b/gi,'').split(/(?:,\s*(?:but|however)\b|\bbut\b)/i);
    for (const clause of clauses){
      const technical=code.test(clause)||/\bR\b/.test(clause.replace(/R&D/g,''));
      if(!technical)continue;
      const required=/\b(?:required|mandatory|essential|must.have|proficien\w*|expertise|required to|hands.on|strong|advanced)\b/i.test(clause);
      const optional=/optional|nice.to.have|a plus|preferred|not (?:required|mandatory)|bonus|desirable/i.test(clause);
      if(required||!optional)return;
    }
  }
  let mode;
  const hybrid=/\bhybrid\b/i.test(loc)||/\b(?:hybrid (?:work|model|role|position)|work (?:mode|type)\W+hybrid)\b/i.test(desc);
  const office=/\b(?:on[ -]?site|in[ -]office|office only|wfo)\b/i.test(loc)||/\b(?:in (?:the )?office|on[ -]?site) (?:only|required)\b/i.test(desc);
  if(hybrid||office){
    if(!western.test(loc)||/navi mumbai|thane\b|pune\b|bengaluru|hyderabad|delhi\b/i.test(loc))return;
    if(hybrid)mode='Hybrid';
    else{
      const m=both.match(/(\d+(?:\.\d+)?)\s*(?:[-–—]|to)?\s*(?:₹?\s*\d+(?:\.\d+)?)?\s*(?:lpa|lakhs? (?:per annum|annually))/i);
      if(!/(5|five)[ -]days?(?: a week)? (?:in (?:the )?office|on[ -]?site|wfo)|(?:office|on[ -]?site|wfo).{0,45}\b(?:5|five)[ -]days?\b/i.test(both)||
        !m||/up to|max(?:imum)?|upto/i.test(both.slice(Math.max(0,m.index-18),m.index))||Number(m[1])<minLpa)return;
      mode='Office';
    }
  }else{
    if(/\b(?:on.site (?:role|position)|hybrid (?:schedule|role)|must (?:be based|live|reside) in (?:bengaluru|bangalore|pune|delhi|hyderabad)|not remote|no remote|temporary remote)\b/i.test(both))return;
    if(!/\b(?:remote|work from home|wfh|home-based)\b/i.test(loc)&&!/\b(?:fully remote|100% remote|remote (?:in|within) india|remote (?:role|position))\b/i.test(desc))return;
    if(!/\b(?:india|worldwide|anywhere in the world|global remote)\b/i.test(loc)&&!/\bremote (?:across|in|within) india\b/i.test(desc))return;
    if(/\b(?:us|usa|u\.s\.|uk|eu|canada|europe|us residents|australia)[ -]only\b|excluding india|except india|(?:must|need to) (?:live|reside|be based) in (?:the )?(?:us|uk|united states|canada|europe)|days? (?:in (?:the )?office|on[ -]?site)|office attendance required/i.test(both))return;
    mode='Remote';
  }
  return {category,mode};
}
const skillMap=[
  ['PivotTables',/pivot ?tables?/i],['Lookups',/vlookup|xlookup/i],['Dashboards',/dashboard/i],['Data quality',/data quality|validation/i],['Process mapping',/process mapping|as.is|to.be process/i],['Change management',/change management/i],['Adoption',/adoption/i],
  ['AI agents',/ai agents?/i],['CRM',/\bcrm\b/i],['Salesforce',/salesforce/i],['Excel',/\bexcel\b/i],
  ['Power BI',/power bi/i],['Jira',/\bjira\b/i],['Agile',/\bagile\b/i],['Scrum',/scrum/i],
  ['UAT',/user acceptance|\buat\b/i],['n8n',/\bn8n\b/i],['Zapier',/zapier/i],
  ['API concepts',/\bapis?\b/i],['Demos',/demos?|demonstrations/i],['Stakeholder management',/stakeholder/i],
  ['Onboarding',/onboarding/i],['Product roadmap',/roadmap/i],['Requirements analysis',/requirements gathering|gather requirements/i],
  ['Customer retention',/retention|renewals/i],['SAP',/\bsap\b/i],['Software delivery',/software delivery|sdlc/i]
];
function place(raw,mode){
  const text=clean(raw).replace(/\b(?:remote|hybrid|on[ -]?site|wfo|wfh|office only)\b/gi,' ')
    .replace(/\bindia\s+india\b/gi,'India').replace(/\s+/g,' ').replace(/^[-\s,()]+|[-\s,()]+$/g,'');
  return mode+' · '+(text||'See listing');
}
function experience(text) {
  return text.match(/\b\d{1,2}\+?(?:\s*(?:[-–]|to)\s*\d{1,2}\+?)?\s+years?\b(?= (?:in|of|as|working|experience|managing|relevant|with)\b)/i)?.[0]||'';
}
function screen(raw,data,minimum=15,linkKnown=true){
  const hits=[];
  for(const r of raw){
    if(!r||typeof r!=='object')continue;
    const match=classify(r,minimum);
    if(!match)continue;
    const study=[...data.linkedin,...data.other].find(x=>x.category===match.category)||{};
    const d=clean(r.description);
    const keywords=skillMap.filter(([,p])=>p.test(d)).map(([s])=>s).join(', ');
    hits.push({title:clean(r.title),company:clean(r.company),location:place(r.location,match.mode),url:r.url,
      listing:r.listing==='Reposted'?'Reposted':'Posted',alternate:safeUrl(r.alternate)?r.alternate:'',
      date:timestamp(r.date)>0?r.date:'',precision:r.approx?'estimated':'',category:match.category,skills:keywords?'Mentioned in listing: '+keywords:'Check required skills in the full listing.',
      description:d.slice(0,500)+(d.length>500?'…':''),requirements:(r.source==='JobsPipe'?'LinkedIn via JobsPipe. Date may reflect first indexing. ':'')+(r.approx?'Estimated from the employer record creation date. The public posting date was unavailable. ':'')+'Automated screening. Verify eligibility, coding, working hours, pay and location on the listing.',
      learn:study.learn||'',course:study.course||'',experience:clean(r.experience)||experience(d),pay:clean(r.pay)});
  }
  // If the employer still lists the exact requisition behind a known LinkedIn URL,
  // keep both links, without claiming the LinkedIn posting was newly published.
  const direct=new Map((linkKnown?data.linkedin:[]).filter(j=>j.alternate).map(j=>[j.alternate.split('?')[0],j]));
  for(const j of hits){
    const saved=direct.get(j.url.split('?')[0]);
    if(!saved || j.company.toLowerCase()!==saved.company.toLowerCase())continue;
    if(hits.some(t=>t.url===saved.url))continue;
    j.alternate=j.url;
    j.url=saved.url;
    j.requirements='The company link opens the current employer requisition. The LinkedIn cross-post may have closed. Date shown is from the employer. '+j.requirements;
  }
  const sorted=arrange(hits);
  // A second source may report the same role during this run.
  const role=j=>(j.company+'|'+j.title).trim().toLowerCase().replace(/\s+/g,' ');
  const directJobs=new Map(hits.filter(j=>!linkedin(j.url)).map(j=>[role(j),j.url]));
  for(const job of sorted.linkedin)if(!job.alternate&&directJobs.has(role(job)))job.alternate=directJobs.get(role(job));
  return {...sorted,cv:data.cv};
}
function parseFile(name,source){
  const text=source.replace(/^\uFEFF/,'');
  const html=/\.html?$/i.test(name);
  const blocks=html?[...text.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)].map(x=>x[1]):[text];
  const canonical=html?text.match(/<link\b[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i)?.[1]:null;
  const items=[];
  function visit(x,depth=0){
    if(!x||depth>10||items.length>=1000)return;
    if(Array.isArray(x)){for(const entry of x)visit(entry,depth+1);return;}
    if(typeof x!=='object')return;
    if(x['@graph'])visit(x['@graph'],depth+1);
    if(x['@type']&&!([x['@type']].flat().includes('JobPosting')))return;
    const url=x.url||canonical;
    if(!x.title||!safeUrl(url))return;
    const address=[x.jobLocation].flat().map(e=>e?.address).filter(Boolean).map(a=>[a.streetAddress,a.addressLocality,a.addressCountry?.name||a.addressCountry].filter(Boolean).join(' '));
    const geo=[x.applicantLocationRequirements].flat().map(e=>e?.name).filter(Boolean);
    const location=x.location||[...address,...geo,x.jobLocationType==='TELECOMMUTE'?'Remote':x.jobLocationType].filter(Boolean).join(' ').replace(/\bIN\b/g,'India');
    const job={url,company:x.company||x.hiringOrganization?.name,title:x.title,location,
      date:x.datePosted||x.date||'',description:[x.description,x.qualifications,x.skills,x.responsibilities].filter(Boolean).join('. '),pay:x.pay,experience:x.experience};
    if(job.company&&job.location&&job.description)items.push(job);
  }
  for(const block of blocks){try{visit(JSON.parse(block));}catch{if(!html)throw Error('Invalid job JSON');}}
  return items;
}
// Lever does not always include a publish date in its public feed.
// Only follow public job detail links returned by our configured employer boards.
async function fillDates(raw,get=download) {
  const candidates=raw.filter(j=>j.source==='Lever'&&!timestamp(j.date)&&
    /^https:\/\/jobs\.lever\.co\/[\w-]+\/[0-9a-f-]+$/i.test(j.url)&&classify(j));
  let index=0;
  async function worker(){
    while(index<Math.min(50,candidates.length)){
      const j=candidates[index++];
      try{
        const html=await get(j.url,true);
        for(const part of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi)){
          let value;
          try{value=JSON.parse(part[1]);}catch{continue;}
          const records=[value].flatMap(v=>v?.['@graph']||v).flat();
          const post=records.find(v=>[v?.['@type']].flat().includes('JobPosting')&&timestamp(v.datePosted)>0);
          if(post){j.date=post.datePosted;break;}
        }
      }catch{ /* Keep the listing if the public job detail page is unavailable. */ }
    }
  }
  await Promise.all(Array.from({length:4},()=>worker()));
  for(const j of candidates){
    if(!j.date&&j.created){j.date=j.created;j.approx=true;}
  }
  return candidates.filter(j=>j.approx).length;
}
function searches(){
  const keywords=['data analyst','digital transformation','business transformation','process improvement','change management','product manager','project coordinator','business analyst','technical program manager','no code automation','AI agent consultant','AI adoption','SaaS sales','implementation specialist','solutions consultant','customer success manager'];
  return keywords.map(q=>[q,...['2','3','1'].map(m=>'https://www.linkedin.com/jobs/search/?keywords='+encodeURIComponent(q)+'&location='+(m==='2'?'India':'Mumbai%2C%20Maharashtra%2C%20India')+'&f_WT='+m+'&sortBy=DD&f_TPR=r604800')]);
}
module.exports={fillDates,normalize,collect,screen,parseFile,searches,classify,boards,clean,western};
