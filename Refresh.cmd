@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "RC=1"
set "QUIET="
if defined CI set "QUIET=--ci"
if /I "%~1"=="--ci" set "QUIET=--ci"
pushd "%~dp0"
if errorlevel 1 exit /b 1
call ".\Setup.cmd" --ensure %QUIET%
if errorlevel 1 goto finish
if not defined CRYS_NODE goto finish
if defined QUIET (
  "%CRYS_NODE%" app.cjs refresh --offline
) else if /I "%~1"=="--merge" (
  "%CRYS_NODE%" app.cjs merge --open
) else if /I "%~1"=="--configure" (
  "%CRYS_NODE%" app.cjs refresh --configure --open
) else (
  "%CRYS_NODE%" app.cjs refresh --prompt --open
)
set "RC=%errorlevel%"
:finish
popd
if not "%RC%"=="0" echo Could not complete the request. Check the message above.
if not defined QUIET pause
exit /b %RC%
