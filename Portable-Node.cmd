@echo off
setlocal EnableExtensions DisableDelayedExpansion
rem Used only when WinGet is absent. Keep the official executable outside the repository.
if defined CI exit /b 1
if not defined LOCALAPPDATA exit /b 1
set "PS=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
if not exist "%PS%" exit /b 1
set "ARCH=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "ARCH=%PROCESSOR_ARCHITEW6432%"
set "PLATFORM="
if /I "%ARCH%"=="AMD64" (
  set "PLATFORM=x64"
  set "DIGEST=48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e"
)
if /I "%ARCH%"=="ARM64" (
  set "PLATFORM=arm64"
  set "DIGEST=d195496fd982b3eb399836039a4e94a110c887aa500d33ac3e4c0a4f347de096"
)
if not defined PLATFORM exit /b 1
echo WinGet unavailable. Downloading a verified per-user Node.js runtime from nodejs.org...
rem Fixed script, no policy changes. Hashes from nodejs.org/dist/v24.24.0/SHASUMS256.txt.
set "SCRIPT=$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue';"
set "SCRIPT=%SCRIPT% $dir=Join-Path $env:LOCALAPPDATA 'Crys-Project\runtime'; [void][IO.Directory]::CreateDirectory($dir);"
set "SCRIPT=%SCRIPT% $tmp=Join-Path $dir ([guid]::NewGuid().ToString()+'.tmp'); $dest=Join-Path $dir 'node.exe';"
set "SCRIPT=%SCRIPT% try { [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12;"
set "SCRIPT=%SCRIPT% $url='https://nodejs.org/dist/v24.24.0/win-%PLATFORM%/node.exe';"
set "SCRIPT=%SCRIPT% Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 180 -OutFile $tmp;"
set "SCRIPT=%SCRIPT% if ((Get-FileHash -LiteralPath $tmp -Algorithm SHA256).Hash -ne '%DIGEST%') { throw 'Node.js checksum mismatch' };"
set "SCRIPT=%SCRIPT% Move-Item -LiteralPath $tmp -Destination $dest -Force } finally { if ([IO.File]::Exists($tmp)) { [IO.File]::Delete($tmp) } }"
"%PS%" -NoProfile -NonInteractive -Command "%SCRIPT%"
if not "%errorlevel%"=="0" exit /b 1
exit /b 0
