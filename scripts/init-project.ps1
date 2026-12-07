# scripts/init-project.ps1
# Thin wrapper delegating to the cross-platform Node.js implementation (scripts/init-project.mjs)
# Usage: powershell -ExecutionPolicy Bypass -File scripts/init-project.ps1 -ProjectName "MyProject" -Author "Developer" [-UiPreset "b2b-saas"]

param(
    [string]$ProjectName,
    [string]$Author,
    [string]$UiPreset,
    [switch]$NonInteractive
)

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] Node.js is required to run scripts/init-project.mjs" -ForegroundColor Red
    exit 1
}

$nodeArgs = @()
if ($ProjectName) { $nodeArgs += @("--name", $ProjectName) }
if ($Author) { $nodeArgs += @("--author", $Author) }
if ($UiPreset) { $nodeArgs += @("--ui-preset", $UiPreset) }
if ($NonInteractive) { $nodeArgs += "--non-interactive" }

$scriptPath = Join-Path $PSScriptRoot "init-project.mjs"
& node $scriptPath @nodeArgs
exit $LASTEXITCODE
