@echo off
rem Installs or updates EifelNav. Double-click it; nothing else needs to be installed.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install\installer.ps1" %*
echo.
pause
