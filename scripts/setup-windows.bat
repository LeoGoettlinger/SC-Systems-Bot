@echo off
cd /d "%~dp0\.."
echo === SC-Systems Bot Setup (Windows) ===
where node >nul 2>&1 || (echo Install Node.js 20+ from https://nodejs.org & exit /b 1)
call npm install
if not exist .env copy .env.example .env
if not exist logs mkdir logs
if not exist data mkdir data
if not exist servers mkdir servers
node scripts\first-run-check.js
echo @echo off > start.bat
echo cd /d "%%~dp0" >> start.bat
echo node src\index.js >> start.bat
echo.
echo Start with: npm start  or  start.bat
pause
