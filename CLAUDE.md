# Instructions for anyone (human or AI) developing SkyView

- This repo is the **only** home of the SkyView engine. The Weather app (`benwintle73/throttle`, `weather/`) loads it from
  `https://skyview360.github.io/engine/…`. Do not copy SkyView code into the Weather repo, and do not create a second implementation.
- **Every SkyView change applies to both apps** (standalone SkyView360 and SkyView inside Weather) unless Ben explicitly says otherwise.
- Edit only `engine/next/` and `shell/`. Never edit a released `engine/x.y.z/` folder; make a new release instead.
- Before pushing: `node tools/check.mjs` (and `tools/build.sh` after changing `shell/`).
- Test both previews after a change: https://skyview360.github.io/preview/ and https://benwintle73.github.io/throttle/weather-dev/
  (open SkyView there). Check the browser console for errors and look at the result, don't assume.
- Production for **both** apps changes only when `engine/stable.json` changes (`tools/approve.sh`), and only with Ben's approval.
  Rollback: `tools/approve.sh <previous version>`.
- The Weather host passes its own `store`, so settings keep their `wx_` names: don't rename storage keys.
- Commits are authored as Ben Wintle <admin@nolimitshealthclubs.com.au>.
- Be honest in the UI: label observed / forecast / estimated data; decorative lightning is not detected lightning; estimated plane positions are estimates.
