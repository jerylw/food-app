@echo off
rem Run this after changing any file in the docs folder, before you publish. It updates the app's version code.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stamp.ps1"
pause
