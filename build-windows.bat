@echo off
chcp 65001 >nul
title Quick Cut Studio — Windows Installer Build
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0build-windows.ps1" %*
set "EXIT_CODE=%ERRORLEVEL%"
if not "%EXIT_CODE%"=="0" (
  echo.
  echo [FEHLER] Build wurde mit Code %EXIT_CODE% abgebrochen.
  pause
  exit /b %EXIT_CODE%
)
echo.
pause
