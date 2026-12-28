@echo off
setlocal
cd /d "%~dp0"
"%LOCALAPPDATA%\Programs\Python\Python312\python.exe" -B sync.py --sync
if errorlevel 1 (
  echo Sync failed. Retry after Anki has finished syncing.
) else (
  echo Open the Anki page and refresh to see the updated statistics.
)
pause
