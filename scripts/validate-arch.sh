#!/usr/bin/env bash
# scripts/validate-arch.sh
# Thin wrapper delegating to the cross-platform Node.js implementation (scripts/validate-arch.mjs)
# Usage: bash scripts/validate-arch.sh [--root <dir>]

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js is required to run scripts/validate-arch.mjs" >&2
  exit 1
fi

exec node "$SCRIPT_DIR/validate-arch.mjs" "$@"
