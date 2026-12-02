# SkyView360 Lab

A separate copy of SkyView360 (app shell + its own copy of the engine) for continuous improvement work.

- Live: https://skyview360.github.io/lab/
- `lab/index.html` is the app page; `lab/engine/` is this copy's engine (copied from `engine/next` on 3 Dec 2026).
- Production (`/`), `/preview/` and the Weather app never load anything from `lab/`.
- Settings are stored under the `svl.` prefix, so they don't mix with production (`sv.`) or preview (`svp.`).
- To ship a Lab improvement to both real apps, port it into `engine/next/` (or `shell/`) and release it the normal way.
- Changes: see `lab/CHANGES.md`.
- Host API addition (Lab): `onPlace(place)` — optional; SkyView calls it when you pick a place in its search, so the host can remember it.
