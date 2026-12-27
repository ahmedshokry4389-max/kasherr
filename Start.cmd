@echo off
setlocal
cd /d "%~dp0"
set "HOST=127.0.0.1"
set "PORT=4173"
set "NODE=node.exe"
if exist "%~dp0runtime\node.exe" set "NODE=%~dp0runtime\node.exe"
"%NODE%" -e "if(Number(process.versions.node.split('.')[0])<24)process.exit(1)"
if errorlevel 1 (
  echo This app requires Node.js 24 or newer.
  pause
  exit /b 1
)
"%NODE%" launch.js
if errorlevel 1 pause
