@echo off
setlocal EnableExtensions
title CVBuildr Server
cd /d "%~dp0"
if not exist "logs" mkdir "logs"
set "LOG=%~dp0logs\launcher.log"
echo ==== %date% %time% ==== > "%LOG%"
echo Project folder: %cd%>> "%LOG%"

rem ---- Locate Node.js (PATH first, then default install folders) ----
set "NODE="
for /f "delims=" %%N in ('where node 2^>nul') do if not defined NODE set "NODE=%%N"
if not defined NODE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "NODE=%ProgramFiles(x86)%\nodejs\node.exe"
if not defined NODE if exist "%LocalAppData%\Programs\nodejs\node.exe" set "NODE=%LocalAppData%\Programs\nodejs\node.exe"
if not defined NODE (
  echo [ERROR] Node.js not found. Install Node 20+ from https://nodejs.org
  echo [ERROR] Node.js not found>> "%LOG%"
  pause
  exit /b 1
)
for %%D in ("%NODE%") do set "NODE_DIR=%%~dpD"
set "PATH=%NODE_DIR%;%PATH%"
echo Node: %NODE%>> "%LOG%"
"%NODE%" -v >> "%LOG%" 2>&1

rem ---- Install dependencies if missing ----
if not exist "node_modules\sanitize-html\package.json" (
  echo Installing dependencies...
  call "%NODE_DIR%npm.cmd" install --omit=dev >> "%LOG%" 2>&1
)

if not defined PORT set "PORT=8765"
set "URL=http://127.0.0.1:%PORT%"

rem ---- Open browser once the server answers ----
start "" /min powershell -NoProfile -ExecutionPolicy Bypass -Command "for($i=0;$i -lt 60;$i++){try{Invoke-WebRequest -UseBasicParsing '%URL%/api/health' -TimeoutSec 2 | Out-Null; Start-Process '%URL%'; break}catch{Start-Sleep 1}}"

echo.
echo CVBuildr is starting at %URL%
echo Keep this window open. Close it to stop the server.
echo Log: %LOG%
echo.
"%NODE%" "%~dp0config\server.js" >> "%LOG%" 2>&1

echo.
echo ===== Server stopped. Last log lines: =====
type "%LOG%"
pause
