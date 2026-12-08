@echo off
REM DUNGEON BAIT launcher for Windows.
cd /d "%~dp0"
where python >nul 2>nul
if %errorlevel%==0 (
  start "" http://localhost:8000/
  python -m http.server 8000 --bind 127.0.0.1
  goto :eof
)
where node >nul 2>nul
if %errorlevel%==0 (
  start "" http://localhost:8000/
  node tools\serve.mjs 8000
  goto :eof
)
echo Python or Node.js is required to run the local web server.
pause
