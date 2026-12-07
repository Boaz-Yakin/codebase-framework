#!/usr/bin/env bash
# scripts/init-project.sh
# Thin wrapper delegating to the cross-platform Node.js implementation (scripts/init-project.mjs)
# Usage: bash scripts/init-project.sh "ProjectName" "AuthorName" [amazon-commerce|b2b-saas|minimal]

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js is required to run scripts/init-project.mjs" >&2
  exit 1
fi

exec node "$SCRIPT_DIR/init-project.mjs" "$@"
