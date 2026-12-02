#!/usr/bin/env bash
# Point BOTH production apps (SkyView360 and the Weather app) at an engine release. Rollback = approve the previous version.
# Usage: tools/approve.sh 1.0.1
set -euo pipefail
V="${1:?version}"; cd "$(dirname "$0")/.."
[ -f "engine/$V/skyview-engine.js" ] && [ -f "engine/$V/skyview-ui.js" ] && [ -f "engine/$V/skyview.css" ] || { echo "engine/$V is incomplete"; exit 1; }
PREV=$(node -e "console.log(require('./engine/stable.json').version)")
printf '{ "version": "%s", "previous": "%s", "approved": "%s" }\n' "$V" "$PREV" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > engine/stable.json
echo "stable: $PREV -> $V (commit and push to make it live; rollback: tools/approve.sh $PREV)"
