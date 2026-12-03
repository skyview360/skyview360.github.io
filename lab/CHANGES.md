# SkyView360 Lab changes

- 3 Dec 2026: Lab created as a copy of shell/ + engine/next (engine 1.2.2+).
- 3 Dec 2026: Keyboard + screen reader: the 3D view takes focus (arrows turn, up/down or +/− zoom, Shift for bigger turns); height buttons work with Enter/Space and announce which is selected; compass is a real button that announces the direction you're facing; speed and viewing-mode buttons announce their state.
- 3 Dec 2026: 'Use my location' on the home screen and 'My location' at the top of SkyView's search (asked only when tapped; clear message if location is blocked).
- 3 Dec 2026: Search panel: results, favourites, recent, world capitals, stars, delete/move and tour chips are now reachable with Tab and work with Enter/Space, with spoken labels; Escape closes search.
- 3 Dec 2026: A place picked inside SkyView now becomes the home screen's 'Open SkyView' place and is where a reload returns to (before, it always went back to the place you first opened).
- 3 Dec 2026: Radar timeline: a play/pause button, and the bar can be dragged or tapped to pick a moment (arrow keys / Home / End with a keyboard; screen readers hear the time and whether it's forecast).
- 3 Dec 2026: Screen readers hear SkyView's messages (notes, loading steps, errors) and the number of places found on the home search; home results no longer mislabelled as a listbox.
- 3 Dec 2026: Home screen search on phones: the search box opens right under 'Enter a location', results get room and the screen scrolls instead of running under the footer.
- 3 Dec 2026: Keyboard: Enter on the 3D view opens the weather card for the town in the middle; Escape closes it and returns to the view. The card is announced as a dialog.
- 3 Dec 2026: Reduced motion (phone/computer setting): auto-rotate starts off unless you turn it on, and decorative lightning becomes one soft glow at most every 3 s instead of a strobe.
- 3 Dec 2026: The orbit pause button has its own orbit-arrow icon (and a tooltip), so it isn't confused with the radar loop's pause.
- 3 Dec 2026: Ground fog fix (no crosshatch; fades with height), same as engine 1.3.1.
- 3 Dec 2026: Roads are their own layer and fade out below about 2,000 m (close up they looked like wide white rivers).
- 3 Dec 2026: Settings › Roads (on by default): off hides roads completely; on, they still fade out up close.
- 3 Dec 2026: Valley fog: fills low ground around the town, thins up the slopes, drifts with the wind (only when foggy).
- 3 Dec 2026: Roads on the wider maps are their own thinner layers; Settings › Roads now hides them everywhere.
- 3 Dec 2026: Town lights only at dusk and night (they showed as blotchy dots all day). Valley fog also works for towns near sea level.
- 3 Dec 2026: Settings › Fog toggle; Radar height (wide observed-rain view); smoother, less exaggerated mountains.
- 3 Dec 2026: Wide view rain shown as clouds (white to dark grey by intensity) at cloud height with ground shadows; height buttons let go when you zoom yourself; town card star fixed.
- 3 Dec 2026: Magnifier again jumps to the top of search; favourites sort Recent / A–Z.
- 3 Dec 2026: Altitude meter; missing satellite photos fall back to the zoom-out photo instead of a plain map.
- 3 Dec 2026: Wide view shows all satellite clouds (not just rain) at the Radar height.

- Ambient sound (synthesised, no files): wind and rain from the place's current weather, birds by day and crickets on warm nights near the ground, a rush of air when flying far away, a hum in space and a swish passing satellites. Settings › Sound turns it off.
- Settings › Town lights toggle.

- Plane sound (nearest plane within ~9 km, panned to its side) and Settings › Sounds to turn each sound on or off.
- Soft edge on the local map, lit flat at the rim: no circle outline (seen over Egypt at sunrise).
- Search takes latitude/longitude (decimal, N/S/E/W, or degrees-minutes-seconds).
- Satellites near your flight path look like satellites, and their names pop up only as you pass. Plane sound range grows with your height.
- ISS, Tiangong and Hubble always show as a craft on their orbit line again (names as you near them); craft shapes from 10 units away.
- World Tour: 3 slots to save tours and load them again.
- Satellites toggle in Settings; nearest satellites in view are named with height and position; the flight slows briefly as you pass one.
- Sharper close-up photos when you get low: about 2 m, then 1 m per pixel.
- Town card shows coordinates (tap to copy). Favourites can be renamed in Edit.
- Sharper close-ups load for the ground just ahead of the camera.
- Naming favourites: starring a place asks for a name straight away (search list and town card); a ✎ on every favourite.
- Zoom much closer (down to a few metres), with an even sharper photo level (~0.5 m per pixel). Press and hold the ground to drop a pin: its weather, coordinates and a star to save and name it.
