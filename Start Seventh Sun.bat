@echo off
title Seventh Sun host
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 22 or newer is required: https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm install --no-audit --no-fund
if not exist dist call npm run build
echo Starting Seventh Sun... (close this window to stop; the world is saved automatically)
node --disable-warning=ExperimentalWarning src/server/main.ts --open
pause
