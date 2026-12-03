@echo off
REM Start PowerOverlay uden at bygge en exe
cd /d "%~dp0"
set "PY="
py -3 --version >nul 2>&1 && set "PY=py -3"
if not defined PY python --version >nul 2>&1 && set "PY=python"
if not defined PY (
  echo Kunne ikke finde Python. Se build_exe.bat for hjaelp, eller geninstaller med "Add python.exe to PATH".
  pause
  exit /b 1
)
%PY% server.py
pause
