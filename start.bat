@echo off
chcp 65001 >nul
cd /d "%~dp0"
title YouTube Watch Party Overlay
if not exist "node_modules\ws" (
  echo 先に setup.bat を実行してください。
  pause
  exit /b 1
)
node server\server.js --open
echo.
echo サーバーが終了しました。
pause
