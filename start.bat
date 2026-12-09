@echo off
title Weird Wizard Dice
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js is not installed on this computer.
  echo Download the "LTS" version from https://nodejs.org, install it, then double-click this file again.
  echo.
  pause
  exit /b 1
)

rem Open the page in your browser a moment after the server starts.
start "" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:3000"

node src\server.js
echo.
echo The dice roller has stopped.
pause
