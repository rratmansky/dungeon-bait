@echo off
rem DUNGEON BAIT launcher for Windows.
rem
rem Serves this folder on 127.0.0.1 and opens the game in the default browser.
rem Node.js is preferred: it sets the MIME type for .js itself, where Python asks
rem the Windows registry and some installs have .js registered as text/plain (the
rem game then fails with "Expected a JavaScript module script").
setlocal enabledelayedexpansion
cd /d "%~dp0"

rem ---------------------------------------------------------------- free port
set TMPF=%TEMP%\dungeon-bait-ports.txt
netstat -ano | findstr "LISTENING" > "%TMPF%" 2>nul
set PORT=8000
:scan
findstr /c:":!PORT! " "%TMPF%" >nul 2>nul
if not errorlevel 1 (
  set /a PORT+=1
  if !PORT! GTR 8010 (
    del "%TMPF%" >nul 2>nul
    echo Could not find a free port between 8000 and 8010.
    echo Close whatever is using them and run Play.bat again.
    pause
    exit /b 1
  )
  goto scan
)
del "%TMPF%" >nul 2>nul

rem ------------------------------------------------------------- what to run
rem A bare "python" on a fresh Windows 11 is a Microsoft Store stub: "where
rem python" finds it, it opens the Store, and no server ever starts. Skip it.
set RUNTIME=
for /f "delims=" %%N in ('where node 2^>nul') do if not defined RUNTIME set RUNTIME=node
if not defined RUNTIME for /f "delims=" %%P in ('where py 2^>nul') do if not defined RUNTIME set RUNTIME=py
if not defined RUNTIME (
  for /f "delims=" %%P in ('where python 2^>nul') do (
    if not defined RUNTIME (
      echo %%P | findstr /i "WindowsApps" >nul
      if errorlevel 1 set RUNTIME=python
    )
  )
)

if not defined RUNTIME (
  echo.
  echo DUNGEON BAIT needs Node.js or Python 3 to serve this folder.
  echo.
  echo   Node.js  https://nodejs.org/          ^(take the .msi installer^)
  echo   Python   https://www.python.org/downloads/windows/
  echo.
  echo Install either one, close this window, and run Play.bat again.
  echo.
  pause
  exit /b 1
)

rem ------------------------------------------------------------- open the game
rem Only once something is actually listening on the port, or the browser lands
rem on a stale "can't reach this page" that has to be refreshed by hand.
start "" powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command "$p=!PORT!; for($i=0;$i -lt 100;$i++){ try{ $c=New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1',$p); $c.Close(); Start-Process ('http://127.0.0.1:'+$p+'/'); break }catch{ Start-Sleep -Milliseconds 200 } }"

echo.
if "!RUNTIME!"=="node" (
  echo Serving with Node.js on http://127.0.0.1:!PORT!/
) else (
  echo Serving with Python on http://127.0.0.1:!PORT!/
)
echo Keep this window open while you play. Close it, or press Ctrl+C, to stop.
echo.

if "!RUNTIME!"=="node" (
  node tools\serve.mjs !PORT!
) else if "!RUNTIME!"=="py" (
  py -3 -m http.server !PORT! --bind 127.0.0.1
) else (
  python -m http.server !PORT! --bind 127.0.0.1
)

rem If the server died immediately (rare: port stolen between the scan and the
rem bind), keep the window up so the message above is readable.
if errorlevel 1 (
  echo.
  echo The local server stopped. If the game never opened, look for the error above.
  pause
)
endlocal
