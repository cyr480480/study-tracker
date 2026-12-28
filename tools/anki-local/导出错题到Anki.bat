@echo off
setlocal
cd /d "%~dp0"
set "PY=%LOCALAPPDATA%\Programs\Python\Python312\python.exe"
if not exist "%PY%" set "PY=python"
"%PY%" -B export_wrong.py %*
if errorlevel 1 (
  echo.
  echo Export failed. Check the message above.
) else (
  echo.
  echo Import the .apkg into Anki: File - Import.
)
pause
