@echo off
title Zone Royale - Local Server
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js installed nai!
  echo  https://nodejs.org theke Node.js LTS install korun,
  echo  tarpor ei file abar double-click korun.
  echo.
  pause
  exit /b 1
)
start "" "http://localhost:8080"
node server.js
pause
