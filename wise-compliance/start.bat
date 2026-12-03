@echo off
title Wise Compliance Manager
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Install the LTS version from https://nodejs.org then run this again. & pause & exit /b)
set NEED=0
if not exist node_modules\express\package.json set NEED=1
if not exist node_modules\adm-zip\package.json set NEED=1
if "%NEED%"=="1" (
  echo Installing / updating, please wait...
  call npm install
  if errorlevel 1 (echo. & echo Install failed - send a screenshot of this window to Claude. & pause & exit /b)
)
set PORT=3000
set NODE_NO_WARNINGS=1
echo.
echo Opening Wise Compliance Manager at http://localhost:3000
echo Keep this window open while you use the app and while reminders are being sent.
start "" http://localhost:3000
:run
node server.js
if "%ERRORLEVEL%"=="75" (echo Restarting after restore... & goto run)
pause
