@echo off
rem Double-click to update omp and rebuild omp-lite. Accepts the options of update-omp-lite.ps1.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update-omp-lite.ps1" %*
set "RESULT=%ERRORLEVEL%"
echo.
if "%RESULT%"=="0" (echo All good.) else (echo Update failed. See the error above.)
pause
exit /b %RESULT%
