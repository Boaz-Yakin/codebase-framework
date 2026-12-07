# scripts/execute.ps1
# Thin wrapper delegating to the cross-platform Node.js implementation (scripts/execute.mjs)
# Usage: powershell -ExecutionPolicy Bypass -File scripts/execute.ps1 0-mvp [-Push] [-DryRun]

param(
    [Parameter(Position = 0)]
    [string]$PhaseDir,
    [switch]$Push,
    [switch]$DryRun,
    [string]$Agent,
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$RemainingArgs
)

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] Node.js is required to run scripts/execute.mjs" -ForegroundColor Red
    exit 1
}

$nodeArgs = @()
if ($PhaseDir) { $nodeArgs += $PhaseDir }
if ($Push) { $nodeArgs += "--push" }
if ($DryRun) { $nodeArgs += "--dry-run" }
if ($Agent) { $nodeArgs += @("--agent", $Agent) }
if ($RemainingArgs) { $nodeArgs += $RemainingArgs }

$scriptPath = Join-Path $PSScriptRoot "execute.mjs"
& node $scriptPath @nodeArgs
exit $LASTEXITCODE
