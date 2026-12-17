'use strict';
// Exercise launcher controls with a local fixture archive. No network or system installation.
const fs=require('node:fs'), path=require('node:path'), os=require('node:os');
const assert=require('node:assert/strict');
const {spawnSync,execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');

function test(){
  if(process.platform!=='darwin'){console.log('Run the macOS launcher tests on a Mac.');return;}
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'Crys & launcher test '));
  const file=(...p)=>path.join(root,...p);
  const write=(p,s)=>{fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,s,{mode:0o700});};
  const env={HOME:file('Test home'),PATH:file('path')+':/usr/bin:/bin',TMPDIR:root};
  const runtime=file('Test home','Library','Application Support','Crys-Project','runtime','node');
  const script=fs.readFileSync(path.join(__dirname,'Run.command'),'utf8');
  const version=script.match(/node-v([\d.]+)-darwin/)[1];
  const arch=execFileSync('/usr/bin/uname',['-m'],{encoding:'utf8'}).trim()==='arm64'?'arm64':'x64';
  const pkg='node-v'+version+'-darwin-'+arch;
  const logs=file('activity');
  const probe='#!/bin/bash\nif [ "$1" = -e ]; then echo probe >>activity; exit 0; fi\necho "$*" >>activity\n';
  function run(name,args,expected,fail=false,extra={}){
    write(logs,'');
    const r=spawnSync('/bin/bash',[file(name+'.command'),...args],{cwd:os.tmpdir(),encoding:'utf8',
      env:{...env,...extra},timeout:10000});
    if(r.error)throw r.error;
    const info=r.stdout+r.stderr;
    assert.equal(r.status===0,!fail,info);
    assert.deepEqual(fs.readFileSync(logs,'utf8').split('\n').filter(Boolean),expected,info);
  }
  try{
    for(const f of ['app.cjs','search.cjs','key.cjs','workbook.cjs','linkedin.cjs','tracker.cjs','status.cjs','data/listings.json'])write(file(f),'');
    fs.copyFileSync(path.join(__dirname,'Refresh.command'),file('Refresh.command'));
    write(file(pkg,'bin','node'),probe);
    execFileSync('/usr/bin/tar',['-czf','fixture.tar.gz',pkg],{cwd:root});
    const digest=createHash('sha256').update(fs.readFileSync(file('fixture.tar.gz'))).digest('hex');
    write(file('get-test-archive'),'#!/bin/bash\necho fetch >>activity\nwhile [ "$1" != --output ]; do shift || exit 1; done\n'+
      'case "$MODE" in bad) echo corrupt > "$2";; fail) exit 22;; *) cp fixture.tar.gz "$2";; esac\n');
    // Replace only host discovery and the network boundary in this temporary copy.
    const isolated=script.replaceAll('/usr/bin/curl','./get-test-archive').replaceAll('/opt/homebrew','./absent')
      .replaceAll('/usr/local','./absent').replace('$(command -v node || true)','./path/node')
      .replace(/digest=[0-9a-f]{64}/g,'digest='+digest);
    assert(!isolated.includes('/usr/bin/curl')&&isolated.includes('./get-test-archive'));
    write(file('Run.command'),isolated);
    run('Run',['--ci'],[],true);
    run('Refresh',[],[],true,{CI:'true'});
    fs.renameSync(file('data/listings.json'),file('saved.json'));
    run('Run',[],[],true);
    fs.renameSync(file('saved.json'),file('data/listings.json'));
    for(const MODE of ['bad','fail']){
      run('Run',[],['fetch'],true,{MODE});
      assert(!fs.existsSync(runtime));
      assert.deepEqual(fs.readdirSync(path.dirname(runtime)),[]);
    }
    write(file('path','node'),'#!/bin/bash\necho obsolete >>activity\nexit 1\n');
    run('Refresh',[],['obsolete','fetch','probe','probe','app.cjs refresh --open']);
    assert(fs.existsSync(runtime));
    fs.unlinkSync(file('path','node'));
    run('Run',[],['probe','app.cjs build --open']);
    run('Run',['setup','--ci'],['probe','app.cjs test','app.cjs build']);
    run('Refresh',['--ci'],['probe','app.cjs refresh --offline']);
    fs.unlinkSync(runtime);
    write(file('path','node'),probe);
    run('Run',['--ci'],['probe','app.cjs build']);
    run('Refresh',['--offline'],['probe','app.cjs refresh --offline']);
    assert(!fs.existsSync(runtime));
    console.log('Mac fast path, old and missing Node, installation, reuse, bad download, offline and CI tests passed.');
  }finally{fs.rmSync(root,{recursive:true,force:true});}
}
if(require.main===module)test();
module.exports=test;
