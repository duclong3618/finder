@echo off
chcp 65001 >nul
title Focalors - Bat tu khoi dong cung Windows
setlocal

set "TARGET=%~dp0start_all.bat"
set "LNK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Focalors.lnk"

if not exist "%TARGET%" (
    echo [LOI] Khong thay start_all.bat cung thu muc.
    pause
    exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$w=New-Object -ComObject WScript.Shell; $s=$w.CreateShortcut('%LNK%'); $s.TargetPath='%TARGET%'; $s.WorkingDirectory='%~dp0'; $s.WindowStyle=7; $s.Description='Focalors: server + bot + tunnel'; $s.Save()"

if exist "%LNK%" (
    echo [OK] Da them vao Startup:
    echo      %LNK%
    echo.
    echo Tu lan khoi dong Windows sau, Focalors se tu mo ca 3 cua so.
    echo Muon bo: xoa file Focalors.lnk trong thu muc Startup do.
) else (
    echo [LOI] Khong tao duoc shortcut. Thu chay file nay bang quyen thuong, khong can admin.
)
echo.
pause
