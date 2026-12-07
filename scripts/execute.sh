#!/usr/bin/env bash
# scripts/execute.sh
# Thin wrapper delegating to the cross-platform Node.js implementation (scripts/execute.mjs)
# Usage: bash scripts/execute.sh <phase-dir> [--push] [--dry-run] [--agent claude|gemini|codex]

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js is required to run scripts/execute.mjs" >&2
  exit 1
fi

exec node "$SCRIPT_DIR/execute.mjs" "$@"
