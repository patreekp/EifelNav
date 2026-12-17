@echo off
rem Removes EifelNav (both the loader app and the standalone package).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install\installer.ps1" -Uninstall %*
echo.
pause
