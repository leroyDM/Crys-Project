'use strict';
// No network, credentials, or user files are used by these checks.
const assert=require('node:assert/strict');
const {collectLinkedIn,link,normalizeListing}=require('./linkedin.cjs');
const {getKey}=require('./key.cjs');
const {screen}=require('./search.cjs');
const snapshot=require('./data/listings.json');
const {workbook}=require('./workbook.cjs');
const {readTracker}=require('./status.cjs');

async function test(){
  const key='mock-token-only',now=Date.parse('2026-12-17T06:00:00Z');
  const base={job_title:'Data Analyst',company:'Testing Analytics',remote:true,location:'India',country_code:'IN',
    description:'Analyse Excel dashboards and share monthly insights. SQL is optional.',
    date_posted:'2026-12-17T05:55:03Z',status:'active',url:'https://in.linkedin.com/jobs/view/data-analyst-1234567?trk=abc'};
  const local={...base,company:'Testing Transformation',job_title:'Digital Transformation Lead',remote:false,
    location:'Mumbai, Maharashtra, India',work_arrangement:'hybrid',url:'https://example.org/job/8',
    sources:[{provider:'linkedin',url:'https://www.linkedin.com/jobs/view/7654321/'}],
    description:'Location: Andheri East, Mumbai. Lead digital adoption and change management.',date_posted:'2026-12-17T10:22:03+05:30'};
  const valid=(item={})=>normalizeListing({...base,...item},now);
  const filter=job=>screen([job],snapshot,15,false).linkedin[0];
  const good=filter(valid());
  assert.equal(good.url,'https://www.linkedin.com/jobs/view/1234567/');
  assert.equal(good.category,'Data Analyst');
  assert.match(good.skills,/Excel/);assert.match(good.learn,/^https:/);
  assert.match(good.requirements,/JobsPipe/);
  assert.equal(filter(valid(local)).category,'Transformation');
  assert.equal(filter(valid({job_title:'Data Analyst – SQL and Python'})),undefined);
  assert.equal(filter(valid({...local,cities:['Pune','Andheri']})),undefined);
  assert.equal(valid({...local,url:'https://example.org/'}).alternate,'');
  assert.match(filter(valid(local)).location,/Hybrid.*Andheri/);
  assert.equal(filter(valid({...local,description:'Lead digital transformation with a client in Bandra.'})),undefined);
  assert.equal(filter(valid({...local,location:'Thane, Maharashtra'})),undefined);
  assert.equal(filter(valid({...local,location:'Pune, Maharashtra'})),undefined);
  const office={...local,work_arrangement:'onsite',description:'Location: Malad West. Deliver digital projects, five days in office.',
    salary_currency:'INR',min_annual_salary:1500000};
  assert.equal(filter(valid(office)).pay,'15 LPA minimum');
  assert.equal(filter(valid({...office,min_annual_salary:1400000})),undefined);
  assert.equal(filter(valid({...office,salary_currency:'USD'})),undefined);
  assert.equal(filter(valid({...office,description:'Location: Malad. Deliver digital projects.'})),undefined);
  for(const d of ['Python required.','Must write SQL queries.','Remote US only.','Applications closed.','R programming mandatory.']){
    assert.equal(filter(valid({description:d})),undefined);
  }
  for(const input of [
    {job_title:''},{company:null},{country_code:'US'},{date_posted:'invalid'},{date_posted:'2026-02-30'},
    {date_posted:'2026-12-10T05:59:59Z'},{date_posted:'2026-12-17T06:00:01Z'},{expires_at:'2026-12-15'},
    {closed_at:'2026-12-16'},{status:'closed'},{has_blurred_data:true},{description:''},{url:'https://example.com/jobs/1'}
  ])assert.equal(valid(input),undefined);
  assert(valid({date_posted:'2026-12-10T06:00:00Z'}));
  for(const url of ['http://www.linkedin.com/jobs/view/12','https://linkedin.com.invalid/jobs/view/123',
    'https://linkedin.com@evil.com/jobs/view/123','https://notlinkedin.com/jobs/view/123',
    'https://linkedin.com/jobs/view/abc/','https://linkedin.com/jobs/search/?currentJobId=123','file:///test',null])assert.equal(link(url),'');
  assert.equal(link('https://linkedin.com/jobs/view/123#x'),'https://www.linkedin.com/jobs/view/123/');
  assert.equal(filter(valid({reposted:true,date_reposted:'2026-12-17T05:59:00Z'})).listing,'Reposted');
  assert.equal(valid({url:null,source_url:base.url}).url,good.url);
  assert.equal(filter(valid({company:null,company_object:{name:'Test'},description:'Build dashboards.'})).company,'Test');
  const run=fetchImpl=>collectLinkedIn({key,now,fetchImpl,wait:async()=>{}});
  const response=data=>Response.json({data});
  const requests=[];
  const result=await run(async(url,init)=>{
    requests.push({url,init});
    return response(requests.length===1?[base,null,{...base,url:good.url},{bad:true}]:[local,base]);
  });
  assert.equal(requests.length,2);assert.equal(result.successful,2);assert.equal(result.received,6);
  assert.equal(result.jobs.length,2);
  assert.deepEqual(result.notices,[]);
  for(const [i,{url,init}] of requests.entries()){
    assert.equal(url,'https://api.jobspipe.dev/v1/jobs/search');
    assert.equal(init.method,'POST');assert.equal(init.redirect,'error');assert(init.signal);
    assert.equal(init.headers.Authorization,'Bearer '+key);assert(!init.body.includes(key));
    const q=JSON.parse(init.body);
    assert.deepEqual(q.source_or,['linkedin']);assert.deepEqual(q.job_country_code_or,['IN']);
    assert.deepEqual(q.order_by,[{field:'posted_at',desc:true}]);
    assert.equal(q.status,'active');assert.equal(q.posted_at_max_age_days,7);
    assert(q.job_title_or.includes('data analyst')&&q.job_title_or.includes('transformation'));
    if(!i){assert.equal(q.remote,true);assert.equal(q.limit,25);}
    else{assert(q.job_location_or.includes('Mumbai'));assert.equal(q.limit,15);}
  }
  const data=screen(result.jobs,snapshot,15,false);
  const restored=readTracker(Buffer.from(workbook(data)));
  assert.equal(restored.linkedin.length,2);assert.equal(restored.other.length,0);
  assert.equal(restored.linkedin[0].url,good.url);assert.match(restored.linkedin[1].location,/Andheri/);
  assert.equal(restored.linkedin[1].alternate,local.url);
  for(const status of [401,402,403,429]){
    let calls=0;
    const failed=await run(async()=>{calls++;return new Response(key,{status});});
    assert.equal(calls,1);assert.equal(failed.jobs.length,0);assert.equal(failed.notices.length,1);
    assert(!JSON.stringify(failed).includes(key));
  }
  for(const fault of [()=>new Response(key,{status:500}),()=>new Response('{'),()=>Response.json({data:null}),
    ()=>{throw Object.assign(Error(key),{name:'TimeoutError'});},()=>{throw Error(key);}]){
    let count=0;
    const partial=await run(async()=>count++===0?fault():response([local]));
    assert.equal(partial.jobs.length,1);assert.equal(partial.successful,1);assert.equal(partial.notices.length,1);
    assert(!JSON.stringify(partial).includes(key));
  }
  assert.deepEqual((await run(async()=>response([]))).jobs,[]);
  const mock={platform:'win32',env:{},log:()=>{},run:()=>assert.fail('Must not contact OS')};
  assert.equal(getKey({...mock,env:{JOBSPIPE_API_KEY:key}}),key);
  assert.equal(getKey({...mock,platform:'darwin'}),'');
  const saves=[];
  const configured=getKey({...mock,prompt:true,run:(exe,args,opts)=>{
    saves.push({exe,args,opts});
    return [{status:2},{status:0},{status:0,stdout:key}][saves.length-1];
  }});
  assert.equal(configured,key);assert.equal(saves.length,3);
  assert.equal(saves[1].opts.stdio,'inherit');assert.match(saves[1].args.at(-1),/-AsSecureString/);
  assert.match(saves[1].args.at(-1),/ConvertFrom-SecureString/);
  assert.equal(saves[2].opts.stdio[1],'pipe');assert(!JSON.stringify(saves).includes(key));
  assert.equal(getKey({...mock,replace:true,run:()=>({status:2})}),'');
  const bypass=await collectLinkedIn({key:'',fetchImpl:mock.run});
  assert.equal(bypass.successful,0);
  console.log('LinkedIn queries, authentication, screening, deduplication, Excel links and failure handling passed.');
}
if(require.main===module)test().catch(e=>{console.error(e);process.exitCode=1;});
module.exports=test;
