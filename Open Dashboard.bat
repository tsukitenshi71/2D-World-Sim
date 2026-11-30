@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (echo Run "Start AI World" first. & pause & exit /b 1)
node launcher\launch.mjs --dashboard
if errorlevel 1 pause
