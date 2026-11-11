@echo off
setlocal
cd /d "%~dp0"
set PORT=8765
set URL=http://localhost:%PORT%/

echo ============================================
echo   Ash Wasteland - local launcher
echo ============================================
echo.

where py >nul 2>nul
if %errorlevel%==0 goto USEPY
where python >nul 2>nul
if %errorlevel%==0 goto USEPYTHON
goto NOPY

:USEPY
echo Serving on %URL%
echo Keep this window open. Press Ctrl+C to stop.
start "" "%URL%"
py -m http.server %PORT%
goto END

:USEPYTHON
echo Serving on %URL%
echo Keep this window open. Press Ctrl+C to stop.
start "" "%URL%"
python -m http.server %PORT%
goto END

:NOPY
echo.
echo Python was not found on this computer.
echo.
echo Options:
echo   1. Install Python 3 from https://www.python.org/downloads/
echo      (tick "Add Python to PATH" during setup)
echo   2. Or use any static file server to serve this folder.
echo   3. Or drag this folder into https://app.netlify.com/drop
echo.
pause
goto END

:END
endlocal
