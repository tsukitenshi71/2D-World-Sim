@echo off
title AI World Simulator
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
node launcher\launch.mjs %*
if errorlevel 1 pause
exit /b
:nonode
echo Node.js is required to run AI World Simulator (free, about 30 MB).
where winget >nul 2>nul
if errorlevel 1 goto manual
choice /M "Install Node.js LTS now using winget"
if errorlevel 2 goto manual
winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
echo.
echo Node.js installed. Please double-click "Start AI World" again.
pause
exit /b
:manual
echo Opening https://nodejs.org - install the LTS version, then run this again.
start "" https://nodejs.org
pause
