#!/usr/bin/env bash
# Freeze the preview engine (engine/next) as a numbered release: engine/<version>/. Released folders are never edited again.
# Usage: tools/release.sh 1.0.1
set -euo pipefail
V="${1:?version like 1.0.1}"; [[ "$V" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "bad version"; exit 1; }
cd "$(dirname "$0")/.."
[ -e "engine/$V" ] && { echo "engine/$V already exists: releases are immutable, pick a new number"; exit 1; }
cp -r engine/next "engine/$V"
sed -i "s/const VERSION = 'next'/const VERSION = '$V'/" "engine/$V/skyview-ui.js"
# the release must pass the same checks as everything else; if it doesn't, it's removed again
if ! node tools/check.mjs; then rm -rf "engine/$V"; echo "release $V aborted: checks failed"; exit 1; fi
echo "engine/$V created. Test both apps against it, then: tools/approve.sh $V"
