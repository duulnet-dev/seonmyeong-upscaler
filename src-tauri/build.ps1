# EXE판 만들기: 작업 폴더는 클라우드 동기화가 안 되는 C: 에 둔다
param([switch]$ExeOnly, [string]$Work = "$env:USERPROFILE\seonmyeong-web-build", [string]$Python = "python")
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
if (-not (Test-Path client.json)) { throw "client.json (구글 데스크톱 클라이언트 정보)이 필요해요. README 참고" }
& $Python prepare.py $Work
if ($LASTEXITCODE -ne 0) { throw "준비 실패" }
$w = $Work -replace '\\', '/'
$cfg = @{ bundle = @{ resources = @{ "$w/offline/" = "offline/" } } } | ConvertTo-Json -Depth 5
$cfgFile = Join-Path $Work "build.conf.json"
[IO.File]::WriteAllText($cfgFile, $cfg)
$env:CARGO_TARGET_DIR = $Work
$env:W4K_WWW_STAMP = (Get-Date).Ticks      # 화면 파일만 바뀌어도 반드시 새로 넣게
$ErrorActionPreference = "Continue"
$extra = @(); if ($ExeOnly) { $extra = @("--no-bundle") }
cargo tauri build --config $cfgFile @extra
if ($LASTEXITCODE -ne 0) { throw "만들기 실패" }
Get-ChildItem "$Work\release\bundle\nsis\*.exe" | Select-Object FullName, Length
