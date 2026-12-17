'use strict';
const path=require('node:path');
const {spawnSync}=require('node:child_process');

// Only static PowerShell scripts run. Never pass a token on a command line or print it.
const prefix=String.raw`
$ErrorActionPreference = 'Stop'
$dir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Crys-Project'
$file = Join-Path $dir 'jobspipe.dpapi'
`;
const configure=prefix+String.raw`
$key = Read-Host 'Paste the JobsPipe API key (hidden), or press Enter to skip' -AsSecureString
if ($null -eq $key -or $key.Length -eq 0) { exit 2 }
$null = [IO.Directory]::CreateDirectory($dir)
$cipher = ConvertFrom-SecureString -SecureString $key
[IO.File]::WriteAllText($file, $cipher, [Text.Encoding]::ASCII)
`;
const read=prefix+String.raw`
if (-not [IO.File]::Exists($file)) { exit 2 }
$secure = ConvertTo-SecureString -String ([IO.File]::ReadAllText($file))
[Console]::Out.Write(([System.Net.NetworkCredential]::new('', $secure)).Password)
`;
function getKey({prompt=false,replace=false,env=process.env,platform=process.platform,run=spawnSync,log=console.log}={}){
  if(env.JOBSPIPE_API_KEY?.trim()){
    if(replace)log('JOBSPIPE_API_KEY overrides the saved key. Change or unset it to switch keys.');
    return env.JOBSPIPE_API_KEY.trim();
  }
  if(platform!=='win32'){
    log('LinkedIn needs JOBSPIPE_API_KEY. Get a key at https://jobspipe.dev/signup and follow README.md.');
    return '';
  }
  const exe=path.win32.join(env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const invoke=(script,interactive)=>run(exe,['-NoLogo','-NoProfile',...(interactive?[]:['-NonInteractive']),'-Command',script],
    {shell:false,encoding:'utf8',stdio:interactive?'inherit':['ignore','pipe','ignore'],timeout:interactive?0:12000});
  let result=replace?{status:2}:invoke(read,false);
  if(result.status===2&&(prompt||replace)){
    log('Enable automatic LinkedIn results at https://jobspipe.dev/signup');
    log('Use a JobsPipe API key only. Never enter your LinkedIn password.');
    log('Windows encrypts the key for this user. Each refresh requests up to 40 JobsPipe credits.');
    const saved=invoke(configure,true);
    if(saved.status===2)return '';
    if(saved.status===0)result=invoke(read,false);
    else result={status:1};
  }
  if(result.status===0&&result.stdout?.trim())return result.stdout.trim();
  log('No saved key available. Use Refresh.cmd --configure or set JOBSPIPE_API_KEY.');
  return '';
}
module.exports={getKey};
