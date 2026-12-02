#!/usr/bin/env bash
# Production: copy the app shell to the site root. Only after Ben has approved the release (see README "Releasing").
set -euo pipefail; cd "$(dirname "$0")/.."
for f in shell/*; do cp "$f" .; done
node tools/check.mjs && echo "root updated from shell/ (commit and push to make it live)"
