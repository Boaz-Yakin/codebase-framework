#!/usr/bin/env bash
# scripts/sync-docs.sh
# Thin wrapper delegating to the cross-platform Node.js implementation (scripts/sync-docs.mjs)
# Usage: bash scripts/sync-docs.sh [--strict] [--root <dir>]

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js is required to run scripts/sync-docs.mjs" >&2
  exit 1
fi

exec node "$SCRIPT_DIR/sync-docs.mjs" "$@"
