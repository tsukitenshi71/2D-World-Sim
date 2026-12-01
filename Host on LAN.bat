@echo off
title Seventh Sun host (LAN)
cd /d "%~dp0"
if not exist node_modules call npm install --no-audit --no-fund
if not exist dist call npm run build
node --disable-warning=ExperimentalWarning src/server/main.ts --open --lan
pause
