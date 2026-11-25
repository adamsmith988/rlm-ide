# RLM IDE preview launcher (Windows)
#   .\scripts\dev-preview.ps1
#   .\scripts\dev-preview.ps1 electron
#   .\scripts\dev-preview.ps1 web
$ErrorActionPreference = "Stop"
$Repo = Split-Path -Parent $PSScriptRoot
Set-Location $Repo
node "$PSScriptRoot\dev-preview.mjs" @args
