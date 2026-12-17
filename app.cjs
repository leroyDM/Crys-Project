'use strict';
const fs=require('node:fs'), path=require('node:path');
const {spawnSync}=require('node:child_process');
const {workbook,xml,safeUrl,arrange,crc32}=require('./workbook.cjs');
const {parseFile,screen,collect,searches,fillDates}=require('./search.cjs');
const snapshot=require('./data/listings.json');
const out=path.join(__dirname,'output');
const input=path.join(__dirname,'inbox');

function saveNew(name,payload,keep=false){
  const file=path.join(out,name);
  fs.mkdirSync(out,{recursive:true});
  let fd;
  try{fd=fs.openSync(file,'wx');}
  catch(e){
    if(e.code==='EEXIST'&&keep&&fs.lstatSync(file).isFile()&&fs.statSync(file).size>0){
      console.log('Existing working file preserved, including any edits.');return file;
    }
    throw e;
  }
  try{fs.writeFileSync(fd,payload);}
  catch(e){fs.closeSync(fd);fs.unlinkSync(file);throw e;}
  fs.closeSync(fd);return file;
}
function openFile(file){
  console.log(file);
  if(!process.argv.includes('--open'))return;
  let command,args;
  if(process.platform==='win32'){command='explorer.exe';args=[file];}
  else{command=process.platform==='darwin'?'open':'xdg-open';args=[file];}
  const p=spawnSync(command,args,{shell:false,timeout:12000,stdio:'ignore'});
  if(p.error)console.log('Open the file above in your spreadsheet viewer or browser.');
}
function searchPage(){
  const links=searches().map(([q,...urls])=>'<tr><th>'+xml(q)+'</th>'+urls.map(url=>'<td><a rel="noopener noreferrer" target="_blank" href="'+xml(url)+'">Search ↗</a></td>').join('')+'</tr>').join('');
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Crys | LinkedIn search</title><style>body{max-width:960px;margin:5vh auto;padding:0 12px;font:16px/1.5 system-ui;color:#163e45}table{border-collapse:collapse;width:100%;text-align:left}td,th{padding:12px 9px;border-bottom:1px solid #d2e2e2}thead{background:#124850;color:white}tbody tr:nth-child(even){background:#f1f7f7}a{color:#005d86}div{overflow:auto}h1{margin-bottom:.3em}</style><h1>LinkedIn job searches</h1><p>Past week · newest first · remote across India or Mumbai office attendance</p><p>Check the neighbourhood, office days and pay before applying. Mumbai searches also return locations outside the western suburbs. LinkedIn may require sign-in or reset filters.</p><div><table><thead><tr><th>Role</th><th>Remote</th><th>Hybrid</th><th>Office</th></tr></thead><tbody>'+links+'</tbody></table></div><p>To screen individual results, save complete posting pages with structured job data or add JSON records to the inbox folder. Run Refresh.</p></html>';
}
function readInbox(){
  if(!fs.existsSync(input))return [];
  const jobs=[];
  for(const entry of fs.readdirSync(input,{withFileTypes:true}).filter(e=>e.isFile()&&/\.(json|html?)$/i.test(e.name)).sort((a,b)=>a.name.localeCompare(b.name)).slice(0,100)){
    const file=path.join(input,entry.name);
    try{
      if(fs.statSync(file).size>5*1024*1024)throw Error('File exceeds 5 MiB');
      const parsed=parseFile(entry.name,fs.readFileSync(file,'utf8'));
      if(!parsed.length)throw Error('No usable job data found');
      jobs.push(...parsed);
    }catch(e){console.warn('Skipped',JSON.stringify(entry.name),e.message);}
  }
  return jobs;
}
async function main(){
  const command=process.argv[2]||'build';
  if(command==='test'){
    const n=await require('./test.cjs')();console.log(n+' core checks passed.');
    require('./status-test.cjs')();
    require('./tracker-test.cjs')();
    await require('./linkedin-test.cjs')();
    return;}
  if(command==='search'){openFile(saveNew('LinkedIn_search.html',searchPage(),true));return;}
  if(command==='build'||command==='fresh'){
    const payload=workbook(snapshot);
    if(crc32(payload)!==2605366516)throw Error('Packaged job data or code has changed. Run the tests and restore the matching release.');
    const file=command==='fresh'?'Clean_copy_'+Date.now()+'.xlsx':'Tech_Job_Shortlist.xlsx';
    openFile(saveNew(file,payload,command==='build'));
    return;
  }
  if(command==='merge'){
    const name=fs.readdirSync(out).filter(x=>/^New_listings_\d{4}(?:-\d\d){5}-\d{3}\.xlsx$/.test(x)).sort().pop();
    if(!name)throw Error('No saved batch in output.');
    const file=path.join(out,name);
    const {MAX_BYTES,readTracker}=require('./status.cjs');
    if(!fs.lstatSync(file).isFile()||fs.statSync(file).size>MAX_BYTES)throw Error('Invalid saved batch.');
    const stamp=name.slice('New_listings_'.length,-5);
    const report=readTracker(fs.readFileSync(file));
    const saved=require('./tracker.cjs').updateTracker(out,report,snapshot,stamp);
    console.log(name+' merged. '+saved.added+' added, '+saved.updated+' updated.');
    openFile(saved.file);return;
  }
  if(command!=='refresh')throw Error('Choose build, fresh, search, refresh, merge or test.');
  const offline=process.argv.includes('--offline');
  const raw=[];
  if(!offline){
    console.log('Checking LinkedIn first for jobs posted in the past seven days.');
    try{
      const key=require('./key.cjs').getKey({prompt:process.argv.includes('--prompt'),replace:process.argv.includes('--configure')});
      if(key){
        const {jobs,notices,received,successful}=await require('./linkedin.cjs').collectLinkedIn({key});
        for(const notice of notices)console.warn(notice);
        const matches=screen(jobs,snapshot,15,false).linkedin.length;
        console.log('LinkedIn via JobsPipe: '+successful+'/2 searches completed, '+received+' records, '+matches+' screened matches.');
        raw.push(...jobs);
      }else console.warn('Automatic LinkedIn search skipped. Employer boards and local files will still run.');
    }catch{
      console.warn('LinkedIn search unavailable. Check the saved JobsPipe key and network.');
    }
    console.log('Checking public employer boards.');
    const {jobs,notices}=await collect();
    for(const line of notices)console.warn(line);
    console.log('Looking for public posting dates on matching jobs...');
    const estimated=await fillDates(jobs);
    if(estimated)console.log(estimated+' listing dates estimated from employer record creation.');
    raw.push(...jobs);
  }
  raw.push(...readInbox());
  const filtered=screen(raw,snapshot,15,false);
  console.log(raw.length+' rows read. '+filtered.linkedin.length+' LinkedIn and '+filtered.other.length+' other matches.');
  if(filtered.linkedin.length+filtered.other.length===0){
    console.log('No matching roles returned. Prior files are unchanged.');
    return;
  }
  const stamp=new Date(Date.now()+19800000).toISOString().slice(0,23).replace(/[T:.]/g,'-');
  const report=saveNew('New_listings_'+stamp+'.xlsx',workbook(filtered,'Screened '+stamp.slice(0,10)+' IST'));
  let target;
  try{
    const {file,added,updated,backup}=require('./tracker.cjs').updateTracker(out,filtered,snapshot,stamp);
    if(backup)console.log('Previous workbook saved at '+backup);
    console.log(added+' new jobs added, '+updated+' existing jobs updated.');
    console.log('Matches from this run: '+report);
    target=file;
  }catch(error){
    console.warn('Main workbook unchanged. '+error.message);
    console.warn('Saved separate matches. Close the tracker and run Refresh.cmd --merge to retry without using credits.');
    target=report;
  }
  openFile(target);
}
main().catch(error=>{
  console.error(error.code==='EACCES'||error.code==='EPERM'?'Check folder permissions. Close the workbook and try again.':error.message);
  process.exitCode=1;
});
