@echo off
setlocal EnableExtensions DisableDelayedExpansion
node.exe -e "const [major, minor] = process.versions.node.split('.').map(Number); process.exit(major > 20 || (major === 20 && minor >= 19) ? 0 : 1)" >nul 2>&1
if not errorlevel 1 goto launch
if not defined WV_HOME set "WV_HOME=%LOCALAPPDATA%\walkthrough-video"
set "WV_PLATFORM=win-x64"
set "WV_SHA=9c125f61ae947b52e779095830f9cac267846a043ef7192183c84016aaad2812"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "WV_PLATFORM=win-arm64"
if /i "%PROCESSOR_ARCHITEW6432%"=="ARM64" set "WV_PLATFORM=win-arm64"
if "%WV_PLATFORM%"=="win-arm64" set "WV_SHA=b05e7e066f813d35ad3cd9c24eedaee074c012ac7e00071297608fdd2e948ae3"
set "WV_NODE=node-v24.12.0-%WV_PLATFORM%"
if exist "%WV_HOME%\%WV_NODE%\node.exe" goto portable
if "%WV_OFFLINE%"=="1" (
  echo Node 20.19+ is missing and WV_OFFLINE=1. 1>&2
  exit /b 1
)
echo Preparing Node v24.12.0 for %WV_PLATFORM%... 1>&2
powershell.exe -NoLogo -NonInteractive -NoProfile -Command ^
  "$ErrorActionPreference='Stop'; $root=[IO.Path]::GetFullPath($env:WV_HOME); $work=Join-Path $root ([guid]::NewGuid().ToString());" ^
  "$null=[IO.Directory]::CreateDirectory($work); $zip=Join-Path $work 'node.zip'; $dest=Join-Path $root $env:WV_NODE;" ^
  "try { $ProgressPreference='SilentlyContinue'; Invoke-WebRequest -UseBasicParsing -Uri ('https://nodejs.org/dist/v24.12.0/'+$env:WV_NODE+'.zip') -OutFile $zip;" ^
  "if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $env:WV_SHA) { throw 'Node archive checksum mismatch' };" ^
  "Expand-Archive -LiteralPath $zip -DestinationPath $work; try { [IO.Directory]::Move((Join-Path $work $env:WV_NODE),$dest) }" ^
  "catch { if (!(Test-Path -LiteralPath (Join-Path $dest 'node.exe'))) { throw } } }" ^
  "finally { Remove-Item -LiteralPath $work -Recurse -Force }"
if errorlevel 1 exit /b 1
:portable
set "PATH=%WV_HOME%\%WV_NODE%;%PATH%"
:launch
node.exe "%~dp0bootstrap.mjs" %*
exit /b %ERRORLEVEL%
