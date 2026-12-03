# SkyView360

Live rain radar, real satellite clouds, live planes and the Earth from space, in 3D over the real landscape, anywhere in the world.

- **App:** https://skyview360.github.io/ (production; shows the approved engine release)
- **Preview:** https://skyview360.github.io/preview/ (always the newest engine, `engine/next`)
- **Also inside:** the Weather app, https://benwintle73.github.io/throttle/weather/ (SkyView button / card)

## One engine, two apps (permanent rule)

SkyView exists **once**, in this repository. Both apps load it from here:

| App | Repository | Loads the engine from |
|---|---|---|
| SkyView360 (standalone) | `skyview360/skyview360.github.io` | `engine/<stable version>/` (production), `engine/next/` (preview) |
| Weather (SkyView inside it) | `benwintle73/throttle`, folder `weather/` | `https://skyview360.github.io/engine/<stable version>/` (live), `.../engine/next/` (weather-dev) |

**All SkyView improvements, features and fixes apply to both apps, unless Ben explicitly says otherwise.**
Never copy SkyView code into the Weather repository or anywhere else. Never fork it. Change it here, release it, and both apps pick it up.

Both production apps read `engine/stable.json`, so they always run the **same approved version**. A release is only
approved after both previews (SkyView360 `/preview/` and Weather `weather-dev/`) have been tested with it.

## Layout

```
engine/
  next/                 the engine under development (preview channel). Edit here.
    skyview-engine.js   3D engine (three.js): terrain, radar rain, clouds, planes, storms, space view. Exposes window.Rain3D
    skyview-ui.js       the SkyView screen and its controls (search, flights, World Tour, rides, layers). Exposes window.SkyView
    skyview.css         SkyView styles
  1.0.0/ …              released versions. Never edited after release (they're cached forever by browsers).
  stable.json           { "version": "x.y.z" } = the release both production apps use
shell/                  the standalone app's own page, manifest, icons and service worker (source)
preview/                built from shell/ by tools/build.sh (loads engine/next)
index.html …            the production app (copied from shell/ by tools/publish-root.sh after approval)
tools/                  check.mjs, build.sh, release.sh, approve.sh, publish-root.sh
tests/                  smoke test run by GitHub Actions against both apps' previews
```

## Host API (how an app embeds SkyView)

```js
// load engine/<version>/skyview.css and skyview-ui.js, then:
SkyView.mount({
  store,                 // { get(key, default), set(key, value) } – settings like wx_planes, wx_tour, wx_ride persist here
  supabaseUrl,           // radar (weather-radar) and flights (weather-flights) edge functions
  placeName(lat, lon),   // → Promise<{ name, sub }>
  favs(), favsChanged(), // the app's favourite places (array, mutated in place) and a save callback
  openWeather(place),    // optional: "Full forecast" for a town; omit to hide it
  onPlace(place),        // optional: called when a place is picked in SkyView's search (SkyView360 uses it for "Open SkyView" and reloads)
  onMount(pageEl)        // optional: hook the SkyView page into the app's back button / overlays
});
SkyView.open({ name, lat, lon }, bom?)   // shows SkyView over a place (finds the best radar unless one is given)
SkyView.close();  SkyView.radarFor(lat, lon);  SkyView.version
```

### What the engine keeps in `store` (don't rename these)

| Key | What it holds |
| --- | --- |
| `wx_r3_layers` | Show/hide switches: rain, clouds, temps, labels, wind, roads, fog, lights, sats, pins |
| `wx_r3_snds`, `wx_r3_vol` | Per-sound switches: wind, rain, nature, thunder, planes, travel; and the volume (0.45, 1 or 1.8). (`wx_r3_sound` in localStorage is the master switch.) |
| `wx_tour`, `wx_tour_slots` | The tour being built, and the 3 saved tours: `[{ list, t } \| null]`. An emptied slot is `{ list: [], t }` so the deletion can sync. |
| `wx_r3_favsort`, `wx_r3_seen`, `wx_r3_recent` | Favourites order (recent / A–Z), when each was last opened, recent searches |

Favourites (`favs()`) are `{ name, sub, lat, lon, pin? }`. `pin: true` marks a spot pinned on the map or typed in as coordinates;
it is listed under "Pinned locations". Hosts that sync favourites should match places by exact position (4 decimals), not by a
radius: pins can be metres apart. SkyView360's shell (`shell/index.html`, `mergeFavs`) is the reference: per-place change times
and deletion markers, so two devices never overwrite each other.

Share links are `https://skyview360.github.io/?lat=..&lon=..&name=..`; both apps' Share buttons produce them. Add `&pin=1` and the
link opens with a pin and its card on that exact spot. A tour is `?tour=lat,lon,name;lat,lon,name…` (up to 10 stops): it opens at the
first stop with the tour in the builder.

## Releasing (coordinated, both apps)

1. Work in `engine/next/`. Push: SkyView360 `/preview/` and Weather `weather-dev/` both pick it up within a minute.
2. Test both previews (GitHub Actions also runs `tools/check.mjs` and the smoke tests on every push).
3. `tools/release.sh 1.2.0` freezes `engine/next` as `engine/1.2.0/` (immutable; aborts if checks fail).
4. With Ben's approval: `tools/approve.sh 1.2.0` updates `engine/stable.json`. Commit and push: both production apps switch together.
5. **Rollback:** `tools/approve.sh <previous version>` (the previous version is recorded in `stable.json`). Old releases stay online, so a rollback is instant and safe.

Versioned engine files are cached for good by both apps' service workers; `stable.json` and `engine/next` are never cached,
so nobody gets stuck on an old version and nobody gets half of a release.

## Data sources

| What | Source | Notes |
|---|---|---|
| Rain radar, Australia | Bureau of Meteorology radar images via the `weather-radar` Supabase function | © Commonwealth of Australia (BoM). Observed; shown as Past/Now. |
| Rain radar, elsewhere + nowcast | RainViewer public API | Free tier, attribution required. Nowcast frames are labelled Forecast. |
| Forecast cloud cover, town temperatures | Open-Meteo | Free for non-commercial use, CC BY 4.0. Modelled values. |
| Satellite cloud (and cloud-top heights) | NASA GIBS: Himawari-9 / GOES-East / GOES-West infrared | Public domain (NASA/NOAA/JMA). Heights are estimates from cloud-top temperature. |
| Aerial photos | Esri World Imagery | Attribution required (Esri, Maxar, Earthstar Geographics). |
| Roads, places | OpenStreetMap (via OpenFreeMap vector tiles), Open-Meteo geocoding | © OpenStreetMap contributors (ODbL). |
| Elevation | Mapzen/AWS Terrain Tiles | Open data, attribution. |
| Live planes | adsb.lol, airplanes.live, adsb.fi, OpenSky (via `weather-flights`) | Community ADS-B feeds; positions between updates are estimated (dead reckoning). |
| Flight routes | vrs-standing-data.adsb.lol | Community data; may be missing or wrong. |
| Plane photos | Planespotters.net public API; Wikipedia for type photos | Photographer credit shown and linked as required. |
| Satellites (ISS, Tiangong, Hubble) | CelesTrak orbital elements + satellite.js | Real orbits. |
| Earth from space | NASA Blue Marble / Black Marble (GIBS) | Public domain. |

Lightning in SkyView is a **visual effect** tied to heavy radar cells, not detected strikes.
