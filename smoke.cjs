'use strict';
// All test input and generated files live under a disposable path containing spaces.
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'Test Crys & jobs '));
const file=(...p)=>path.join(dir,...p);
const run=(...args)=>execFileSync(process.execPath,[file('app.cjs'),...args],{cwd:os.tmpdir(),encoding:'utf8',timeout:30000});
try{
  for(const script of ['app.cjs','workbook.cjs','search.cjs','test.cjs','key.cjs','linkedin.cjs','linkedin-test.cjs','status.cjs','status-test.cjs','tracker.cjs','tracker-test.cjs'])fs.copyFileSync(path.join(__dirname,script),file(script));
  fs.mkdirSync(file('data'));
  fs.copyFileSync(path.join(__dirname,'data','listings.json'),file('data','listings.json'));
  console.log(run('test').trim());
  const name='Tech_Job_Shortlist.xlsx';
  const master=fs.readFileSync(path.join(__dirname,'example',name));
  run('build');
  assert.deepEqual(fs.readFileSync(file('output',name)),master);
  const modified=require('./workbook.cjs').workbook({linkedin:[{...require('./data/listings.json').linkedin[0],status:'Applied'}],other:[],cv:[]});
  fs.writeFileSync(file('output',name),modified);
  run('build');
  assert.deepEqual(fs.readFileSync(file('output',name)),Buffer.from(modified));
  const copy=run('fresh').trim().split(/\r?\n/).pop();
  assert.deepEqual(fs.readFileSync(copy),master);
  run('search');
  const search=fs.readFileSync(file('output','LinkedIn_search.html'),'utf8');
  assert.equal((search.match(/sortBy=DD/g)||[]).length,48);
  assert.match(run('refresh','--offline'),/No matching/);
  fs.mkdirSync(file('inbox'));
  fs.writeFileSync(file('inbox','invalid.json'),'{');
  const records=[];
  for(const [n,url] of ['https://in.linkedin.com/jobs/view/','https://example.org/open/'].entries()){
    for(let i=0;i<2;i++)records.push({company:'Demo '+n+' '+i,url:url+(123+i),title:'Project Manager',location:'Remote India',description:'Manage SaaS delivery.',date:'2026-12-17T05:01:0'+i+'Z'});
  }
  fs.writeFileSync(file('inbox','records.json'),JSON.stringify(records));
  const lock=file('output','~$'+name);
  fs.writeFileSync(lock,'open');
  const text=run('refresh','--offline');
  assert.match(text,/2 LinkedIn and 2 other/);
  const result=text.trim().split(/\r?\n/).pop();
  const parts=require('./test.cjs').unpack(fs.readFileSync(result));
  for(const index of [0,1]){
    const xml=Buffer.from(parts['xl/worksheets/sheet'+(index+1)+'.xml']).toString('utf8');
    const newer=xml.indexOf('Demo '+index+' 1');
    assert(newer>0&&newer<xml.indexOf('Demo '+index+' 0'));
  }
  assert.deepEqual(fs.readFileSync(file('output',name)),Buffer.from(modified));
  fs.unlinkSync(lock);
  assert.match(run('merge'),/4 added/);
  const merged=fs.readFileSync(file('output',name));
  const saved=require('./status.cjs').readTracker(merged);
  assert.equal(saved.linkedin.length,3);
  assert.equal(saved.other.length,2);
  assert.equal(saved.linkedin.find(j=>j.status==='Applied').url,require('./data/listings.json').linkedin[0].url);
  assert.match(run('refresh','--offline'),/0 new jobs added, 0 existing jobs updated/);
  assert.deepEqual(fs.readFileSync(file('output',name)),merged);
  fs.writeFileSync(file('inbox','records.json'),'[]');
  run('refresh','--offline');
  assert(fs.existsSync(result));
  assert.deepEqual(fs.readFileSync(file('output',name)),merged);
  // Execute the real online branch with all HTTP calls intercepted in the child.
  // Reject unexpected traffic, including any key sent to employer sources.
  const fake=file('transport.cjs');
  fs.writeFileSync(fake,`
    const assert=require('node:assert/strict');
    const posted=new Date(Date.now()-3600000).toISOString();
    let li=0,boards=0;
    globalThis.fetch=async(url,init)=>{
      if(url==='https://api.jobspipe.dev/v1/jobs/search'){
        assert.equal(boards,0);
        assert.equal(init.headers.Authorization,'Bearer fake-local-key');
        li++;
        if(process.env.DENY==='1')return new Response('fake-local-key',{status:401});
        const job={url:'https://www.linkedin.com/jobs/view/999900001/',date_posted:posted,
          company:'E2E Testing',job_title:'Data Analyst',country_code:'IN',remote:true,
          description:'Use Excel PivotTables for data quality dashboards.'};
        return Response.json({data:li===1?[job]:[]});
      }
      assert(li>0);assert(!JSON.stringify(init).includes('fake-local-key'));
      boards++;
      if(url.includes('lever.co'))return Response.json([]);
      if(url.includes('/boards/alpaca/'))return Response.json({jobs:[{title:'Product Manager',location:{name:'Remote India'},
        content:'Own the SaaS product roadmap.',absolute_url:'https://example.org/vacancies/e2e',first_published:posted}]});
      return Response.json({jobs:[]});
    };
    process.on('exit',()=>{assert.equal(li,process.env.DENY==='1'?1:2);assert.equal(boards,14);});
  `);
  for(const DENY of ['0','1']){
    const child=require('node:child_process').spawnSync(process.execPath,['-r',fake,file('app.cjs'),'refresh','--prompt'],
      {cwd:os.tmpdir(),encoding:'utf8',timeout:30000,env:{...process.env,JOBSPIPE_API_KEY:'fake-local-key',DENY}});
    const log=child.stdout+child.stderr;
    assert.equal(child.status,0,log);
    assert(!log.includes('fake-local-key'));
    assert.match(log,DENY==='1'?/key rejected/:/2\/2 searches completed, 1 records, 1 screened matches/);
    const updated=require('./status.cjs').readTracker(fs.readFileSync(file('output',name)));
    assert.equal(updated.linkedin.filter(j=>j.company==='E2E Testing').length,1);
    assert.equal(updated.other.filter(j=>j.url==='https://example.org/vacancies/e2e').length,1);
    assert.equal(updated.linkedin.filter(j=>j.status==='Applied').length,1);
  }
  for(const cmd of ['Setup','Run','Find-Jobs','Refresh']){
    const contents=fs.readFileSync(path.join(__dirname,cmd+'.cmd'),'utf8');
    assert(!/(^|[^\r])\n/.test(contents));
    assert(contents.includes('--ci'));
    for(const m of contents.matchAll(/\bgoto\s+(\w+)/gi))assert(contents.includes('\r\n:'+m[1]+'\r\n'));
  }
  console.log('Clean install, workbook equality, saved edits, imports, search, offline fallback, simulated online refresh and launcher structure passed.');
} finally {fs.rmSync(dir,{recursive:true,force:true});}
