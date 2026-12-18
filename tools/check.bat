@echo off
rem Starts the independent checker: opens a page that tests the app and shows every check as pass or fail.
rem It uses its own throw-away database, so your real spots are never touched.
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Root "." -Port 8766 -Open "/tests/"
pause
