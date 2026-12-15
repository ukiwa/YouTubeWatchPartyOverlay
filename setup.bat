@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title YouTube Watch Party Overlay セットアップ
echo ============================================
echo  YouTube Watch Party Overlay セットアップ
echo ============================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [1/3] Node.js が見つかりません。winget でインストールします...
  winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
  if errorlevel 1 (
    echo.
    echo Node.js のインストールに失敗しました。
    echo https://nodejs.org/ja から LTS 版をインストールしてから、もう一度 setup.bat を実行してください。
    pause
    exit /b 1
  )
  echo.
  echo Node.js をインストールしました。
  echo 設定を反映するため、このウィンドウを閉じて、もう一度 setup.bat を実行してください。
  pause
  exit /b 0
)
for /f "delims=" %%v in ('node -v') do echo [1/3] Node.js %%v を確認しました

echo [2/3] 必要なパッケージをインストールしています...
call npm install --omit=dev --no-audit --no-fund
if errorlevel 1 (
  echo パッケージのインストールに失敗しました。ネットワーク接続を確認してください。
  pause
  exit /b 1
)

echo [3/3] デスクトップにショートカットを作成しています...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\create-shortcuts.ps1"

echo.
echo セットアップが完了しました。
echo.
echo 次にブラウザ拡張機能を導入してください（初回のみ）:
echo   1. Chrome で chrome://extensions を開く（Edge は edge://extensions）
echo   2. 右上の「デベロッパー モード」をオンにする
echo   3. 「パッケージ化されていない拡張機能を読み込む」で、いま開くフォルダ（extension）を選ぶ
echo.
echo 詳しくは README.md を見てください。
explorer "%~dp0extension"
pause
