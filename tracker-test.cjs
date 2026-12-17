'use strict';
// Isolate every check in a temporary directory, including simulated write errors.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');
const {workbook}=require('./workbook.cjs');
const {readTracker}=require('./status.cjs');
const {updateTracker}=require('./tracker.cjs');
const source=require('./data/listings.json');
function test(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'Crys tracker test '));
  const out=path.join(root,'with spaces');
  const file=path.join(out,'Tech_Job_Shortlist.xlsx');
  const companyURL='https://example.com/careers/offer1';
  const linkedURL='https://in.linkedin.com/jobs/view/product-manager-123456789';
  const stamp='2026-12-17-12-03-04-222';
  const empty={linkedin:[],other:[],cv:[]};
  const role={...source.other[0],title:'Product Manager',company:'Test employer',date:'2026-12-01',
    url:companyURL,alternate:'',precision:'exact',status:'Applied',description:'User notes to retain'};
  const snapshot={...empty,other:[role],cv:[['Custom track','My template','Evidence','Sample job']]};
  const li={...role,url:linkedURL,date:'2026-12-12',status:'To review',description:'Incoming description'};
  const add={...role,title:'Project manager',url:'https://example.com/careers/offer2',date:'2026-12-14',status:'To review'};
  const update=batch=>updateTracker(out,batch,snapshot,stamp);
  const read=()=>fs.readFileSync(file);
  const restored=()=>readTracker(read());
  const noTemp=()=>assert(!fs.readdirSync(out).some(name=>/\.(tmp|lock)$/.test(name)));
  try{
    const built=update(empty);
    assert.deepEqual(built,{file,backup:null,added:0,updated:0});
    const original=read();
    const results=update({...empty,linkedin:[li],other:[add],cv:source.cv});
    assert.equal(results.added,1);assert.equal(results.updated,1);
    assert.equal(path.dirname(results.backup),path.join(out,'backups'));
    assert.deepEqual(fs.readFileSync(results.backup),original);
    let merged=restored();
    assert.deepEqual(merged.cv,snapshot.cv);
    assert.equal(merged.linkedin[0].status,'Applied');
    assert.equal(merged.linkedin[0].url,linkedURL);
    assert.equal(merged.linkedin[0].alternate,companyURL);
    assert.equal(merged.linkedin[0].listing,'Reposted');
    assert.equal(merged.linkedin[0].date,li.date);
    assert.equal(merged.linkedin[0].description,role.description);
    assert.equal(merged.other[0].status,'To review');
    const before=read(),stat=fs.statSync(file);
    const duplicates={...empty,linkedin:[{...li,url:'https://www.linkedin.com/jobs/view/123456789?tracking=1'}],
      other:[add,{...role,title:'Different role label',url:companyURL+'/?campaign=one'}]};
    assert.deepEqual(update(duplicates),{file,backup:null,added:0,updated:0});
    assert.deepEqual(read(),before);
    assert.equal(stat.ino,fs.statSync(file).ino);
    assert.equal(fs.readdirSync(path.join(out,'backups')).length,1);
    merged.linkedin[0].status='Closed';
    fs.writeFileSync(file,workbook(merged,'Existing'));
    const changed=update({...empty,other:[{...role,date:'2026-12-16'}]});
    assert.equal(changed.updated,1);assert.equal(changed.added,0);
    assert.equal(restored().linkedin[0].status,'Closed');
    assert.equal(restored().linkedin[0].date,'2026-12-16');
    const good=read();
    const more={...empty,other:[{...add,url:'https://example.com/careers/new',title:'Program manager'}]};
    for(const marker of ['~$Tech_Job_Shortlist.xlsx','.~lock.Tech_Job_Shortlist.xlsx#','Tech_Job_Shortlist.xlsx.lock']){
      const lock=path.join(out,marker);
      fs.writeFileSync(lock,'other process');
      assert.throws(()=>update(more),/lock/i);
      assert.equal(fs.readFileSync(lock,'utf8'),'other process');
      assert.deepEqual(read(),good);fs.unlinkSync(lock);
    }
    fs.writeFileSync(file,'not an XLSX');
    assert.throws(()=>update(more),/cannot read/i);
    assert.equal(read().toString(),'not an XLSX');noTemp();
    fs.writeFileSync(file,good);
    assert.throws(()=>update({...empty,other:[{...role,url:'file:///x'}]}),/invalid/i);
    assert.deepEqual(read(),good);noTemp();
    const rename=fs.renameSync,open=fs.openSync;
    try{
      fs.renameSync=()=>{throw Error('Simulated sharing violation');};
      assert.throws(()=>update(more),/sharing violation/);
    }finally{fs.renameSync=rename;}
    assert.deepEqual(read(),good);noTemp();
    try{
      fs.openSync=(p,...args)=>{
        if(String(p).includes(path.sep+'backups'+path.sep))throw Error('Simulated backup failure');
        return open(p,...args);
      };
      assert.throws(()=>update(more),/backup failure/);
    }finally{fs.openSync=open;}
    assert.deepEqual(read(),good);noTemp();
    const external=Buffer.from(workbook(snapshot,'Edited in Excel'));
    try{
      fs.openSync=(p,...args)=>{
        if(String(p).includes(path.sep+'backups'+path.sep) && args[0]==='wx')fs.writeFileSync(file,external);
        return open(p,...args);
      };
      assert.throws(()=>update(more),/changed during refresh/);
    }finally{fs.openSync=open;}
    assert.deepEqual(read(),external);noTemp();
    const full=updateTracker(path.join(root,'all'),more,source,stamp);
    assert.equal(full.added,1);
    assert.equal(updateTracker(path.join(root,'all'),more,source,stamp).added,0);
    console.log('Tracker merge checks passed, including statuses, backups, duplicate links, locks, concurrent edits and failed writes.');
    return 1;
  }finally{fs.rmSync(root,{recursive:true,force:true});}
}
if(require.main===module)test();
module.exports=test;
