@echo off
REM Bygger PowerOverlay.exe (selvstaendigt program med eget vindue)
cd /d "%~dp0"

call :findpy
if not defined PY goto :nopy
echo Bruger: %PY%
%PY% --version

echo.
echo [1/3] Installerer PyInstaller...
%PY% -m pip install --upgrade pyinstaller
if errorlevel 1 goto :piperr

echo.
echo [2/3] Installerer pywebview (programvindue)...
%PY% -m pip install --upgrade pywebview
if errorlevel 1 (
  echo.
  echo   pywebview kunne ikke installeres paa denne Python-version.
  echo   Det er OK: programmet aabner i stedet i sit eget Edge-appvindue.
  echo.
)

echo.
echo [3/3] Bygger exe...
%PY% -m PyInstaller --noconfirm --clean --onefile --windowed --name PowerOverlay ^
  --icon "web\img\app.ico" --add-data "web;web" --hidden-import hotkeys --hidden-import updater server.py
if errorlevel 1 goto :builderr

echo.
echo Faerdig! Programmet ligger her: dist\PowerOverlay.exe
echo Kopier det hen hvor du vil - config.json og data\ oprettes ved siden af.
echo Har du en tidligere data\-mappe (billeder, rundown), saa laeg den ved siden af exe-filen.
pause
exit /b 0

:findpy
set "PY="
py -3 --version >nul 2>&1 && set "PY=py -3" && exit /b 0
python --version >nul 2>&1 && set "PY=python" && exit /b 0
for /d %%D in ("%LocalAppData%\Programs\Python\Python3*") do if exist "%%D\python.exe" set "PY="%%D\python.exe""
if defined PY exit /b 0
for /d %%D in ("%ProgramFiles%\Python3*") do if exist "%%D\python.exe" set "PY="%%D\python.exe""
exit /b 0

:nopy
echo.
echo Kunne ikke finde Python.
echo  1. Geninstaller fra python.org og saet flueben i "Add python.exe to PATH".
echo  2. Eller: Indstillinger ^> Apps ^> Avancerede appindstillinger ^> Aliasser for appudforelse
echo     og slaa "python.exe" og "python3.exe" FRA.
echo  3. Luk dette vindue og proev igen.
pause
exit /b 1

:piperr
echo.
echo pip kunne ikke installere PyInstaller. Tjek internetforbindelsen og proev igen.
pause
exit /b 1

:builderr
echo.
echo Bygningen fejlede - send en kopi af teksten ovenfor, saa kigger jeg paa det.
pause
exit /b 1
