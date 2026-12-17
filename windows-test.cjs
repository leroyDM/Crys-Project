'use strict';
// Run with "node windows-test.cjs" on Windows. Real cmd.exe and Node, no network or installers.
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {spawnSync}=require('node:child_process');

function test(){
  if(process.platform!=='win32'){
    console.log('Windows launcher integration tests require Windows.');
    return;
  }
  const root=fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(),'Crys & launcher tests ')));
  const file=(...p)=>path.join(root,...p);
  const system=path.join(process.env.SystemRoot,'System32');
  const x86=file('Program Files (x86)'),pf=file('Program Files'),local=file('Local application data');
  const bin=path.join(x86,'bin'),exe=path.join(bin,'CrysTestInstaller.exe');
  const old=path.join(bin,'node.exe'),installed=path.join(pf,'nodejs','node.exe');
  const portable=path.join(local,'Crys-Project','runtime','node.exe');
  const log=file('events.log');
  // Allow only the fixture and Windows utilities on PATH. Do not inherit the
  // runner's CI, NODE_OPTIONS, package manager paths, credentials or Node path.
  const env={
    SystemRoot:process.env.SystemRoot,windir:process.env.SystemRoot,ComSpec:path.join(system,'cmd.exe'),
    PATH:bin+';'+system,PATHEXT:'.EXE;.CMD;.BAT',ProgramFiles:pf,'ProgramFiles(x86)':x86,
    ProgramW6432:pf,LOCALAPPDATA:local,APPDATA:file('Roaming'),USERPROFILE:root,TEMP:root,TMP:root,
    NODE_OPTIONS:'--require=./simulate.cjs',TEST_OLD:old,TEST_INSTALLED:installed,TEST_PORTABLE:portable
  };
  function run(name,expected,{args=[],vars={},fail=false}={}){
    fs.writeFileSync(log,'');
    const child=spawnSync(env.ComSpec,['/d','/v:off','/c',name+'.cmd',...args],{
      cwd:root,env:{...env,...vars},encoding:'utf8',input:'\r\n',timeout:30000
    });
    if(child.error)throw child.error;
    const info=name+' '+args.join(' ')+'\n'+child.stdout+child.stderr;
    assert(Number.isInteger(child.status),info);
    assert.equal(child.status===0,!fail,info);
    const events=fs.readFileSync(log,'utf8').split(/\r?\n/).filter(Boolean);
    assert.deepEqual(events,expected,info);
  }
  try{
    for(const dir of [bin,local,pf,file('data')])fs.mkdirSync(dir,{recursive:true});
    for(const f of ['Run.cmd','Refresh.cmd','Find-Jobs.cmd','search.cjs','workbook.cjs','key.cjs',
      'linkedin.cjs','tracker.cjs','status.cjs','data/listings.json'])
      fs.copyFileSync(path.join(__dirname,f),file(f));
    // Rename every WinGet executable reference in the temporary copy, including
    // the discovery command. Never copy the real portable download script.
    const setup=fs.readFileSync(path.join(__dirname,'Setup.cmd'),'utf8');
    assert.match(setup,/winget\.exe\s+install\b/i);
    const isolated=setup.replace(/winget\.exe/gi,'CrysTestInstaller.exe');
    assert(!/\bwinget(?:\.exe)?\s+(?:install|upgrade)\b/i.test(isolated));
    fs.writeFileSync(file('Setup.cmd'),isolated);
    fs.copyFileSync(process.execPath,exe);
    fs.writeFileSync(file('simulate.cjs'),`
      if(process.execPath.toLowerCase()===process.env.TEST_OLD.toLowerCase()){
        Object.defineProperty(process.versions,'node',{value:'18.0.0'});
        Object.defineProperty(process,'version',{value:'v18.0.0'});
        require('node:fs').writeFileSync('old-probed','yes');
      }
    `);
    fs.writeFileSync(file('app.cjs'),`
      require('node:fs').appendFileSync('events.log',process.argv.slice(2).join(' ')+'\\n');
      if(process.env.TEST_APP_FAIL)process.exit(9);
    `);
    // CrysTestInstaller.exe is a copy of node.exe. Its first argument,
    // "install", is this local JavaScript entry point.
    fs.writeFileSync(file('install'),`
      const fs=require('node:fs'),args=process.argv.slice(2);
      const portable=args[0]==='portable';
      fs.appendFileSync('events.log',portable?'portable\\n':'install\\n');
      if(!portable&&(!args.includes('--exact')||!args.includes('--id')||
        args[args.indexOf('--id')+1]!=='OpenJS.NodeJS.LTS'))process.exit(8);
      if(process.env.TEST_INSTALL==='fail')process.exit(7);
      if(process.env.TEST_INSTALL==='empty')process.exit(0);
      const target=portable?process.env.TEST_PORTABLE:process.env.TEST_INSTALLED;
      fs.mkdirSync(require('node:path').dirname(target),{recursive:true});
      fs.copyFileSync(process.execPath,target);
    `);
    fs.writeFileSync(file('Portable-Node.cmd'),'@echo off\r\n"%~dp0fake-portable.exe" install portable\r\nexit /b %errorlevel%\r\n');
    assert(!fs.existsSync(path.join(system,'node.exe')),'Cannot isolate system Node in this test.');
    run('Setup',[],{args:['--ci'],fail:true});
    run('Run',[],{args:['--ci'],fail:true});
    run('Refresh',[],{vars:{CI:'true'},fail:true});
    run('Find-Jobs',[],{args:['--ci'],fail:true});
    fs.renameSync(file('data','listings.json'),file('data','hold.json'));
    run('Setup',[],{args:['--ensure'],fail:true});
    fs.renameSync(file('data','hold.json'),file('data','listings.json'));
    for(const result of ['fail','empty'])
      run('Setup',['install'],{args:['--ensure'],vars:{TEST_INSTALL:result},fail:true});
    // One real launcher invocation proves a successful install continues into
    // refresh in the same process. Its app only records argv, no UI or network.
    run('Refresh',['install','refresh --prompt --open']);
    assert(fs.existsSync(installed));
    run('Run',['build'],{args:['--ci']});
    run('Refresh',['refresh --offline'],{args:['--ci']});
    run('Find-Jobs',['search'],{args:['--ci']});
    run('Setup',[],{args:['--ensure']});
    run('Setup',['test'],{args:['--ci']});
    run('Run',['build'],{args:['--ci'],vars:{TEST_APP_FAIL:'1'},fail:true});
    fs.renameSync(installed,old);
    run('Setup',[],{args:['--ensure'],vars:{TEST_OLD:'valid-on-path'}});
    run('Setup',['install'],{args:['--ensure']});
    assert(fs.existsSync(file('old-probed')));
    run('Setup',[],{args:['--ensure']}); // Skip the stale runtime on PATH.
    fs.unlinkSync(installed);
    fs.renameSync(exe,file('fake-portable.exe'));
    run('Setup',['portable'],{args:['--ensure']});
    assert(fs.existsSync(portable));
    run('Refresh',['refresh --offline'],{args:['--ci']});
    console.log('Windows fast path, CI isolation, simulated install, upgrade, fallback and errors passed.');
  }finally{fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});}
}
if(require.main===module)test();
module.exports=test;
