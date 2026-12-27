@echo off
title Collabrix
cd /d "%~dp0"
set "PATH=%PATH%;%ProgramFiles%\Git\cmd;%LocalAppData%\Programs\Python\Python312;%LocalAppData%\Programs\Python\Launcher"
where git >nul 2>nul || (echo Git is not installed. Get it from https://git-scm.com and try again. & pause & exit /b 1)
if exist ".git" (echo Looking for a newer version... & git pull --ff-only -q 2>nul || echo No update now. Starting the version on this laptop.)
python -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>nul && (python collabrix.py & goto end)
py -3 -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>nul && (py -3 collabrix.py & goto end)
echo Python 3.10 or newer is needed. Get it from https://python.org and tick Add Python to PATH.
:end
pause
