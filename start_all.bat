@echo off
chcp 65001 >nul
title Focalors - Khoi dong
setlocal EnableExtensions
cd /d "%~dp0"

echo ============================================
echo   FOCALORS - Khoi dong Server + Bot + Tunnel
echo ============================================
echo.

set "PYTHON=%~dp0.venv\Scripts\python.exe"
if not exist "%PYTHON%" (
    echo [LOI] Khong tim thay .venv\Scripts\python.exe
    echo Tao moi truong truoc:
    echo    python -m venv .venv
    echo    .venv\Scripts\python.exe -m pip install -r requirements.txt
    echo.
    pause
    exit /b 1
)

set "CF=C:\Program Files (x86)\cloudflared\cloudflared.exe"
if not exist "%CF%" for /f "delims=" %%i in ('where cloudflared 2^>nul') do set "CF=%%i"
if not exist "%CF%" (
    echo [LOI] Khong tim thay cloudflared.exe
    echo Cai bang: winget install --id Cloudflare.cloudflared -e
    echo.
    pause
    exit /b 1
)

if not exist "logs" mkdir "logs"

netstat -ano | findstr /r /c:":8000 .*LISTENING" >nul 2>&1
if not errorlevel 1 (
    echo [CANH BAO] Port 8000 dang co tien trinh chay.
    echo Neu server da mo san thi bo qua cua so Server moi, hoac tat no truoc.
    echo.
)

rem Bot can 2 bien nay: khong buffer log + import duoc package server/*
set "PYTHONUNBUFFERED=1"
set "PYTHONPATH=%~dp0"

rem Dung timeout cua Windows that (khong bi nham voi timeout cua Git Bash)
set "SLEEP=%SystemRoot%\System32\timeout.exe"
if not exist "%SLEEP%" set "SLEEP=%SystemRoot%\System32\ping.exe"

echo [1/4] FastAPI server  -> http://127.0.0.1:8000
start "Focalors - Server" /D "%~dp0" cmd /k ""%PYTHON%" -m uvicorn server.main:app --host 127.0.0.1 --port 8000"

"%SLEEP%" /t 3 /nobreak >nul

echo [2/4] Telegram bot    -> @Foca1ors_bot
start "Focalors - Bot" /D "%~dp0" cmd /k ""%PYTHON%" bot\telegram_admin.py"

"%SLEEP%" /t 2 /nobreak >nul

echo [3/4] Cloudflare tunnel (log: logs\tunnel.log)
start "Focalors - Tunnel" /D "%~dp0" cmd /k ""%CF%" tunnel --url http://127.0.0.1:8000 --no-autoupdate --logfile logs\tunnel.log --loglevel info"

echo [4/4] Cho cloudflared lay URL...
"%PYTHON%" tools\tunnel_url.py 45

echo.
echo ------------------------------------------------------------
echo Da mo 3 cua so: Server / Bot / Tunnel
echo URL webhook in o tren, dong thoi luu trong tunnel_url.txt
echo Dan vao SePay -^> Webhooks -^> URL.
echo.
echo LUU Y: URL tunnel doi moi lan khoi dong, phai cap nhat lai o SePay.
echo Dong cua so nao thi tat dung phan do.
echo ------------------------------------------------------------
echo.
"%SLEEP%" /t 12 /nobreak >nul
exit /b 0
