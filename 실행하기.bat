@echo off
chcp 65001 >nul
cd /d "%~dp0"

set "NODE_EXE=node"
where node >nul 2>nul
if errorlevel 1 (
  if exist "C:\Program Files\nodejs\node.exe" (
    set "PATH=C:\Program Files\nodejs;%PATH%"
  )
)

echo ==================================================
echo   개인용 여행 플래너 로컬 서버를 시작합니다...
echo   주소: http://localhost:3000
echo   종료하려면 이 창을 닫거나 Ctrl+C를 누르세요.
echo ==================================================
echo.

if not exist "node_modules" (
  echo 필요한 패키지를 처음 설치하고 있습니다...
  call npm install
)

start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3000"
node server.js
pause
