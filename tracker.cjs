'use strict';
// Merge an offline snapshot or a previous tracker with a screened batch. No
// network access and no changes to the workbook unless the whole merge passes.
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {isDeepStrictEqual}=require('node:util');
const {workbook,arrange,linkedin,safeUrl,timestamp,statuses}=require('./workbook.cjs');
const {readTracker,MAX_BYTES}=require('./status.cjs');
const NAME='Tech_Job_Shortlist.xlsx';
const rows=data=>[...data.linkedin,...data.other];
const info=file=>fs.lstatSync(file,{throwIfNoEntry:false});
function check(ok,message){if(!ok)throw Error(message);}

// Match workbook.cjs/arrange, including slugs that share the same LinkedIn ID.
// Employer links are also identities when a role was cross-posted.
function identity(url){
  const base=url.split(/[?#]/)[0].replace(/\/$/,'');
  return linkedin(url)?'li:'+base.split('/').pop().split('-').pop():base;
}
function keys(j){
  check(typeof j.company==='string' && j.company.trim() && typeof j.title==='string' && j.title.trim()
    && safeUrl(j.url) && (!j.alternate||safeUrl(j.alternate)),'Invalid job details or URL.');
  const role=(j.company+'|'+j.title).trim().toLowerCase().replace(/\s+/g,' ');
  const ids=['role:'+role,identity(j.url)];
  if(j.alternate)ids.push(identity(j.alternate));
  return ids;
}
function merge(base,batch){
  const all=[],index=new Map(),added=new Set(),updated=new Set();
  function register(row,ids){
    for(const id of ids){
      const prior=index.get(id);
      check(!prior||prior===row,'Conflicting job identities. Review duplicate URLs and titles in the tracker.');
      index.set(id,row);
    }
  }
  for(const prior of rows(base)){
    const row={...prior,status:prior.status||'To review'};
    check(statuses.includes(row.status),'Unexpected tracker status.');
    register(row,keys(row));all.push(row);
  }
  for(const job of rows(batch)){
    const ids=keys(job);
    const existing=ids.map(id=>index.get(id)).find(Boolean);
    if(!existing){
      const fresh={...job,status:'To review'};
      register(fresh,ids);all.push(fresh);added.add(fresh);
      continue;
    }
    // Keep old identities during the merge, even if the preferred URL changes.
    register(existing,ids);
    const old={...existing}, before=timestamp(old.date), after=timestamp(job.date);
    const newer=after>0 && after>before;
    if(linkedin(job.url)){
      if(!linkedin(old.url)){
        existing.url=job.url;
        existing.alternate=old.url;
      } else if(newer && identity(old.url)!==identity(job.url)) existing.url=job.url;
    }else if(!linkedin(old.url) && newer && identity(old.url)!==identity(job.url)){
      existing.url=job.url;
      if(!existing.alternate)existing.alternate=old.url;
    }
    const direct=linkedin(job.url)?job.alternate:job.url;
    if(linkedin(existing.url) && direct && !linkedin(direct) && !existing.alternate)existing.alternate=direct;
    if(newer){
      existing.date=job.date;
      existing.precision=job.precision||'exact';
      existing.listing=before>0?'Reposted':(job.listing||'Posted');
    }
    // Never replace manually researched information with a generated summary.
    for(const field of ['pay','experience','category','description','requirements','skills']){
      if(!existing[field] && job[field])existing[field]=job[field];
    }
    if(!existing.learn && job.learn){
      existing.learn=job.learn;
      if(job.course)existing.course=job.course;
    }
    if(!added.has(existing) && !isDeepStrictEqual(old,existing))updated.add(existing);
  }
  const sorted=arrange(all);
  check(rows(sorted).length===all.length,'A job would be lost during deduplication.');
  return {data:{...sorted,cv:base.cv},added:added.size,updated:updated.size};
}
function inspect(file){
  const st=info(file);
  if(!st)return null;
  check(st.isFile() && st.size<=MAX_BYTES,'Expected a regular tracker file up to 16 MiB.');
  const bytes=fs.readFileSync(file);
  return {st,bytes};
}
function verify(data,bytes){
  const decoded=readTracker(bytes), actual=rows(decoded), expected=rows(data);
  check(isDeepStrictEqual(decoded.cv,data.cv) && expected.length===actual.length,'The new workbook failed CV or row checks.');
  const byUrl=new Map(actual.map(j=>[j.url,j]));
  for(const j of expected){
    const saved=byUrl.get(j.url);
    check(saved && saved.status===j.status && saved.title===j.title && saved.company===j.company &&
      saved.alternate===(j.alternate||'') && saved.learn===(j.learn||'') && timestamp(saved.date)===timestamp(j.date),
      'The new workbook failed validation for '+j.title+'.');
  }
}
function writeExclusive(file,bytes){
  const fd=fs.openSync(file,'wx',0o600);
  try{
    try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}
    finally{fs.closeSync(fd);}
    check(fs.readFileSync(file).equals(bytes),'Saved file failed verification.');
  }catch(error){
    fs.rmSync(file,{force:true});throw error;
  }
}
function updateTracker(out,filtered,snapshot,stamp){
  check(typeof stamp==='string' && /^\d{4}-\d\d-\d\d-\d\d-\d\d-\d\d-\d{3}$/.test(stamp),'Invalid refresh timestamp.');
  const dir=path.resolve(out),file=path.join(dir,NAME),lock=file+'.lock';
  fs.mkdirSync(dir,{recursive:true});
  check(info(dir)?.isDirectory(),'Expected an output directory.');
  function unlocked(){
    for(const marker of ['~$'+NAME,'.~lock.'+NAME+'#']){
      check(!info(path.join(dir,marker)),'The tracker is locked. Close it in Excel or LibreOffice and retry.');
    }
  }
  unlocked();
  let fd;
  try{fd=fs.openSync(lock,'wx',0o600);}
  catch(e){if(e.code==='EEXIST')throw Error('Another refresh holds the tracker lock. Wait for it to finish.');throw e;}
  const nonce=randomUUID(),temp=path.join(dir,'.tracker-'+nonce+'.tmp');
  let staged=false,backup=null;
  try{
    const original=inspect(file);
    const base=original?readTracker(original.bytes):snapshot;
    const {data,added,updated}=merge(base,filtered);
    if(original && !added && !updated)return {file,added,updated,backup};
    const bytes=Buffer.from(workbook(data,'Updated '+stamp.slice(0,10)+' IST'));
    verify(data,bytes);
    writeExclusive(temp,bytes);staged=true;
    if(original){
      const backups=path.join(dir,'backups');
      fs.mkdirSync(backups,{recursive:true});
      check(info(backups)?.isDirectory(),'Expected a local backups directory.');
      backup=path.join(backups,'Tech_Job_Shortlist_'+stamp+'_'+nonce+'.xlsx');
      writeExclusive(backup,original.bytes);
      // Detect a workbook saved externally while the merge or backup ran.
      const now=inspect(file);
      check(now && now.st.ino===original.st.ino && now.st.mtimeMs===original.st.mtimeMs &&
        now.bytes.equals(original.bytes),'Tracker changed during refresh. Reopen it and retry.');
      unlocked();
      fs.renameSync(temp,file);staged=false;
    }else{
      // Atomic create without replacing a file that appeared after our read.
      unlocked();fs.linkSync(temp,file);
    }
    return {file,added,updated,backup};
  }finally{
    try{if(staged)fs.rmSync(temp,{force:true});}
    finally{fs.closeSync(fd);fs.rmSync(lock,{force:true});}
  }
}
module.exports={updateTracker};
