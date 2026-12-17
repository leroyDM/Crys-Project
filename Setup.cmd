@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "RC=1"
set "NODE_EXE="
set "QUICK="
set "QUIET="
set "NO_INSTALL="
if defined CI set "NO_INSTALL=1"
if /I "%~1"=="--ci" set "NO_INSTALL=1"
if /I "%~2"=="--ci" set "NO_INSTALL=1"
if /I "%~1"=="--ensure" set "QUICK=1"
if defined QUICK set "QUIET=1"
if defined NO_INSTALL set "QUIET=1"
pushd "%~dp0"
if errorlevel 1 goto folder_error
for %%F in (app.cjs workbook.cjs search.cjs key.cjs linkedin.cjs tracker.cjs status.cjs data\listings.json) do (
  if not exist "%%F" (
    echo Missing %%F. Extract the complete project before running.
    goto finish
  )
)
call :find_node
if defined NODE_EXE goto ready
if defined NO_INSTALL goto missing
echo Node.js 22 or newer is needed. Installing Node.js LTS...
set "NoDefaultCurrentDirectoryInExePath=1"
where.exe $PATH:winget.exe >nul 2>&1
if errorlevel 1 goto portable
winget.exe install --exact --id OpenJS.NodeJS.LTS --source winget --silent --disable-interactivity
if not "%errorlevel%"=="0" goto install_failed
goto recheck
:portable
if not exist ".\Portable-Node.cmd" goto missing
call ".\Portable-Node.cmd"
if errorlevel 1 goto install_failed
:recheck
rem The current process may still have the pre-install PATH.
call :find_node
if not defined NODE_EXE goto missing
:ready
if defined QUICK goto success
echo Checking project files and testing the workbook...
"%NODE_EXE%" "app.cjs" test
if not "%errorlevel%"=="0" goto finish
echo Setup complete.
:success
set "RC=0"
goto finish
:find_node
set "NODE_EXE="
for /f "delims=" %%P in ('where.exe $PATH:node.exe 2^>nul') do (
  set "CANDIDATE=%%~fP"
  call :probe
  if defined NODE_EXE exit /b 0
)
for %%P in ("%LOCALAPPDATA%\Crys-Project\runtime\node.exe" "%ProgramFiles%\nodejs\node.exe" "%ProgramW6432%\nodejs\node.exe" "%ProgramFiles(x86)%\nodejs\node.exe" "%LOCALAPPDATA%\Programs\nodejs\node.exe" "%LOCALAPPDATA%\Microsoft\WinGet\Links\node.exe") do (
  set "CANDIDATE=%%~fP"
  call :probe
  if defined NODE_EXE exit /b 0
)
exit /b 1
:probe
if not exist "%CANDIDATE%" exit /b 1
"%CANDIDATE%" -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>&1
if not "%errorlevel%"=="0" exit /b 1
set "NODE_EXE=%CANDIDATE%"
exit /b 0
:install_failed
echo Node.js installation failed or was cancelled. Check permissions and network access.
:missing
echo A working Node.js 22 or newer is required. Install from https://nodejs.org/ and retry.
echo The workbook in example can be opened directly without Node.js.
goto finish
:folder_error
echo Cannot access the project folder.
goto done
:finish
popd
:done
if not "%RC%"=="0" echo Setup failed. See the message above.
if not defined QUIET pause
endlocal & set "CRYS_NODE=%NODE_EXE%" & exit /b %RC%
