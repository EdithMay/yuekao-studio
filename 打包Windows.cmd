@echo off
rem Copyright (c) 2026 EdithMay. All rights reserved.
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\build_windows.ps1"
if errorlevel 1 (
  echo Build failed. See the error above.
  pause
  exit /b 1
)
echo Build completed. Open the release folder.
pause
