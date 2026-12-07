# scripts/sync-docs.ps1
# Thin wrapper delegating to the cross-platform Node.js implementation (scripts/sync-docs.mjs)
# Usage: powershell -ExecutionPolicy Bypass -File scripts/sync-docs.ps1 [-Strict]

param(
    [switch]$Strict,
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$RemainingArgs
)

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] Node.js is required to run scripts/sync-docs.mjs" -ForegroundColor Red
    exit 1
}

$nodeArgs = @()
if ($Strict) { $nodeArgs += "--strict" }
if ($RemainingArgs) { $nodeArgs += $RemainingArgs }

$scriptPath = Join-Path $PSScriptRoot "sync-docs.mjs"
& node $scriptPath @nodeArgs
exit $LASTEXITCODE
