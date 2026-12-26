@echo off
chcp 65001 >nul
title Focalors - Tat che do ngu
setlocal

rem Tu xin quyen admin (powercfg can quyen quan tri)
net session >nul 2>&1
if errorlevel 1 (
    echo Dang xin quyen quan tri...
    powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
    exit /b
)

echo [1/3] Tat sleep khi cam dien...
powercfg /change standby-timeout-ac 0

echo [2/3] Tat hibernate khi cam dien...
powercfg /change hibernate-timeout-ac 0

echo [3/3] Tat tat o dia khi cam dien (giu SQLite on dinh)...
powercfg /change disk-timeout-ac 0

echo.
echo Da tat sleep/hibernate/disk-timeout khi cam dien.
echo Man hinh van tat sau 15 phut (khong anh huong bot).
powercfg /query SCHEME_CURRENT SUB_SLEEP STANDBYIDLE | findstr /c:"Current AC Power Setting Index"
echo.
echo Muon bat lai: powercfg /change standby-timeout-ac 30
pause
