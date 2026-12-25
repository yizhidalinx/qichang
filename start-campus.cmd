@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (echo Install Node.js 22.13 or later first. & pause & exit /b 1)
node campus-server/cloud.js --check
if errorlevel 1 (pause & exit /b 1)
node campus-server/cloud.js
if errorlevel 1 (pause & exit /b 1)
endlocal
