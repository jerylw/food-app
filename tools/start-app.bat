@echo off
rem Runs the app from this folder on this computer and opens it in your browser. Works from a USB stick too.
rem Your spots are stored by the browser on THIS computer, not on the stick: use Settings > Save backup file to carry them.
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Root "docs" -Port 8765 -Open "/"
pause
