@echo off
rem Starts TRACK by hand (for testing, or with the web.arr.config reverse-proxy setup).
rem Uses TRACK's own node\node.exe when present, so an older Node on the server doesn't matter.
cd /d "%~dp0"
set HOSTNAME=0.0.0.0
if "%PORT%"=="" set PORT=3000
set NODE_ENV=production
set NODE_EXE=node
if exist "%~dp0node\node.exe" set NODE_EXE="%~dp0node\node.exe"
%NODE_EXE% -v
echo Starting TRACK on http://localhost:%PORT% ...
%NODE_EXE% server.js
