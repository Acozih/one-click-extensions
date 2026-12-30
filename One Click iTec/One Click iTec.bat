@echo off
if not exist "%~dp0One Click iTec.ps1" (
    echo [One Click iTec] Error: "One Click iTec.ps1" not found in "%~dp0"
    pause
    exit /b 1
)
start "" powershell.exe -NoProfile -STA -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0One Click iTec.ps1"
