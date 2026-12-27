@echo off
setlocal
title Install Collabrix
set "REPO=https://github.com/Goutham123-l/collabrix.git"
set "HOMEDIR=%USERPROFILE%\Collabrix"
echo.
echo  Collabrix is being installed. This can take a few minutes.
echo.
set "PATH=%PATH%;%ProgramFiles%\Git\cmd;%LocalAppData%\Programs\Python\Python312;%LocalAppData%\Programs\Python\Launcher"
where git >nul 2>nul || (echo  Installing Git... & winget install --id Git.Git -e --silent --accept-package-agreements --accept-source-agreements)
where git >nul 2>nul || (echo  Git could not be installed. Get it from https://git-scm.com and run this file again. & pause & exit /b 1)
python -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>nul || (echo  Installing Python... & winget install --id Python.Python.3.12 -e --silent --accept-package-agreements --accept-source-agreements)
python -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>nul || py -3 -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>nul || (echo  Close this window and run this file once more. If it stops here again, get Python from https://python.org & pause & exit /b 1)
if exist "%HOMEDIR%\.git" (git -C "%HOMEDIR%" pull --ff-only) else (git clone "%REPO%" "%HOMEDIR%")
if not exist "%HOMEDIR%\collabrix.py" (echo  The download did not work. Check the internet and run this file again. & pause & exit /b 1)
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\Collabrix.lnk'); $s.TargetPath=$env:USERPROFILE+'\Collabrix\Start Collabrix.bat'; $s.WorkingDirectory=$env:USERPROFILE+'\Collabrix'; $s.Save()"
echo.
echo  Done. Use the Collabrix icon on your desktop from now on.
echo.
call "%HOMEDIR%\Start Collabrix.bat"
