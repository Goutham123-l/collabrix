@echo off
rem Only for the developer. Tests Collabrix, then sends the new version to everybody.
title Publish Collabrix
cd /d "%~dp0"
if not exist ".git" (git init -b main && git remote add origin https://github.com/Goutham123-l/collabrix.git)
python -m pip install -q pytest
python -m pytest -q tests || (echo. & echo A test failed, so nothing was sent. Fix it first. & pause & exit /b 1)
git add -A
git status --short
echo.
set "MSG="
set /p MSG=What did you change? 
if "%MSG%"=="" (echo Nothing was sent. & pause & exit /b 1)
git commit -m "%MSG%"
git push -u origin main && echo Sent. Your friends get it the next time they start Collabrix.
pause
