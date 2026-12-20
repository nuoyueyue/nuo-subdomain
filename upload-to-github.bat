@echo off
setlocal
chcp 65001 >nul
title SubHub - Upload to GitHub
cd /d "%~dp0"

set "REPO=https://github.com/nuoyueyue/nuo-subdomain.git"
set "WEB=https://github.com/nuoyueyue/nuo-subdomain"
set "GIT_HOME=%LOCALAPPDATA%\subhub-portablegit"

echo ==================================================
echo   SubHub - One-click upload to GitHub
echo ==================================================
echo.

if not exist "server\index.js" (
  echo [ERROR] Wrong folder!
  echo Put this .bat file INSIDE the extracted subhub-oss folder
  echo ^(the folder containing install.sh and the server folder^),
  echo then double-click it again.
  pause
  exit /b 1
)

where git >nul 2>nul
if not errorlevel 1 goto gotgit
if exist "%GIT_HOME%\cmd\git.exe" goto useportable

echo [1/3] Downloading portable Git (about 60 MB) from Huawei Cloud mirror...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; Invoke-WebRequest 'https://mirrors.huaweicloud.com/git-for-windows/v2.56.1.windows.1/PortableGit-2.56.1-64-bit.7z.exe' -OutFile ($env:TEMP+'\subhub-portablegit.exe')"
if errorlevel 1 goto dlfail

echo [2/3] Extracting portable Git...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Start-Process -FilePath ($env:TEMP+'\subhub-portablegit.exe') -ArgumentList @(('-o'+$env:LOCALAPPDATA+'\subhub-portablegit'),'-y') -Wait"
del /f /q "%TEMP%\subhub-portablegit.exe" >nul 2>nul
if not exist "%GIT_HOME%\cmd\git.exe" goto dlfail

:useportable
set "PATH=%GIT_HOME%\cmd;%GIT_HOME%\mingw64\bin;%GIT_HOME%\usr\bin;%PATH%"

:gotgit
echo [3/3] Uploading files to GitHub...
echo.

git rev-parse --is-inside-work-tree >nul 2>nul
if errorlevel 1 git init

git config user.name "nuoyueyue"
git config user.email "nuoyueyue@users.noreply.github.com"
git config core.autocrlf false
git config credential.helper manager

git add -A
git commit -m "init: upload full project"
git branch -M main
git remote remove origin >nul 2>nul
git remote add origin %REPO%
git push -u origin main --force
if errorlevel 1 goto pushfail

echo.
echo ==================================================
echo   SUCCESS! Opening your repository...
echo ==================================================
start "" "%WEB%"
pause
exit /b 0

:dlfail
echo.
echo [ERROR] Download or extract failed. Check network and run again.
pause
exit /b 1

:pushfail
echo.
echo [ERROR] Push did not finish.
echo.
echo - If a GitHub login window popped up, sign in as nuoyueyue,
echo   click Authorize, then run this script again.
echo - If it asks for username/password: username = nuoyueyue,
echo   password = a GitHub Personal Access Token (not your login password).
pause
exit /b 1
