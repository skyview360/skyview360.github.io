#!/usr/bin/env bash
# The app shell's source lives in shell/. The preview app (/preview/) is always rebuilt from it and loads engine/next.
# The production app (the site root) is only replaced by tools/publish-root.sh, after Ben approves a release.
set -euo pipefail; cd "$(dirname "$0")/.."
mkdir -p preview; cp shell/* preview/
sed -i 's/"name": "SkyView360"/"name": "SkyView360 Preview"/; s/"short_name": "SkyView360"/"short_name": "SV360 Preview"/' preview/manifest.webmanifest
node tools/check.mjs
