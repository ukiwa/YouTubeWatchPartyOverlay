# デスクトップに起動用ショートカットを作る
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$desktop = [Environment]::GetFolderPath('Desktop')
$shell = New-Object -ComObject WScript.Shell

function New-Shortcut($name, $target, $windowStyle) {
  $path = Join-Path $desktop "$name.lnk"
  $lnk = $shell.CreateShortcut($path)
  $lnk.TargetPath = $target
  $lnk.WorkingDirectory = $root
  $lnk.WindowStyle = $windowStyle
  $lnk.Save()
  Write-Host "  作成: $path"
}

try {
  # 7 = 最小化で起動
  New-Shortcut 'Watch Party Overlay 起動' (Join-Path $root 'start.bat') 7
  New-Shortcut 'Watch Party Overlay 設定' (Join-Path $root 'open-settings.bat') 7
} catch {
  Write-Host "  ショートカットを作成できませんでした（start.bat を直接実行しても起動できます）: $_"
}
