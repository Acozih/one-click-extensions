@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ==================================================
echo   One Click Extensions - Auto Updater
echo ==================================================
echo.

REM Find Git executable (PATH or default Windows install location)
set "GIT_CMD=git"
where git >nul 2>&1
if errorlevel 1 (
    if exist "C:\Program Files\Git\cmd\git.exe" (
        set "GIT_CMD=C:\Program Files\Git\cmd\git.exe"
    ) else if exist "%LOCALAPPDATA%\Programs\Git\cmd\git.exe" (
        set "GIT_CMD=%LOCALAPPDATA%\Programs\Git\cmd\git.exe"
    ) else (
        echo [ERROR] ไม่พบโปรแกรม Git ในเครื่องนี้
        echo กรุณาติดตั้ง Git ก่อนที่: https://git-scm.com/downloads
        echo.
        pause
        exit /b 1
    )
)

REM Check if this folder is a Git repository
if not exist ".git" (
    echo [ERROR] โฟลเดอร์นี้ไม่ได้ดาวน์โหลดด้วย git clone
    echo หากต้องการอัปเดตอัตโนมัติ ให้ลบโฟลเดอร์นี้แล้วดาวน์โหลดใหม่ด้วยคำสั่ง:
    echo   git clone https://github.com/Acozih/one-click-extensions.git
    echo.
    pause
    exit /b 1
)

echo กำลังดึงเวอร์ชันล่าสุดจาก GitHub...
echo.
"%GIT_CMD%" pull origin main
if errorlevel 1 (
    echo.
    echo [ERROR] อัปเดตไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ตหรือไฟล์ที่แก้ไขค้างไว้
    echo.
    pause
    exit /b 1
)

echo.
echo ==================================================
echo   อัปเดตเรียบร้อยแล้ว!
echo   ขั้นตอนถัดไป: เปิด chrome://extensions หรือ brave://extensions
echo   แล้วกดปุ่ม Reload ที่การ์ดส่วนขยายเพื่อใช้เวอร์ชันใหม่
echo ==================================================
echo.
pause
