# scripts/validate-arch.ps1
# Thin wrapper delegating to the cross-platform Node.js implementation (scripts/validate-arch.mjs)
# Usage: powershell -ExecutionPolicy Bypass -File scripts/validate-arch.ps1

param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$RemainingArgs
)

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] Node.js is required to run scripts/validate-arch.mjs" -ForegroundColor Red
    exit 1
}

$scriptPath = Join-Path $PSScriptRoot "validate-arch.mjs"
& node $scriptPath @RemainingArgs
exit $LASTEXITCODE
