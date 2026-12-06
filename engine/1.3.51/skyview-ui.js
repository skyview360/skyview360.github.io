/* SkyView UI: the SkyView screen, its controls (search, flights, World Tour, ride-along, layers, Earth from space) and the radar lookup.
   One copy, shared: standalone SkyView (skyview360.github.io) and the Weather app (benwintle73.github.io/throttle/weather) both load this file
   from https://skyview360.github.io/engine/<version>/. Never copy it into another repo: change it here, release a new version.
   The page that uses it calls SkyView.mount(host) once; host supplies storage, favourites and a few callbacks (see README). */
(() => {
  if (window.SkyView) return;
  const BASE = (document.currentScript && document.currentScript.src || '').replace(/[^/]*$/, '');
  const VERSION = '1.3.51';
  let H = null, SB = '', mounted = false, engineP = null;
  const $ = id => document.getElementById(id);
  // TV: the SkyView360 Android app adds "SkyView360TV" to its user agent on a TV; other TV browsers are recognised by theirs; ?tv=1 forces it (testing)
  const TV = (() => { try { return /SkyView360TV|GoogleTV|Android TV|AFT[A-Z]|BRAVIA|SMART-TV|SmartTV|Tizen|Web0S|webOS/i.test(navigator.userAgent) || /[?&]tv=1(&|$)/.test(location.search); } catch { return false; } })();
  if (TV) document.documentElement.classList.add('sv-tv');
  const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const same = (a, b) => Math.abs(a.lat - b.lat) < 0.01 && Math.abs(a.lon - b.lon) < 0.01;
  let store = { get: (k, d) => d, set: () => {} };
  let rvMapsP = null, rvMapsAt = 0;
  function rvMaps(){ if (!rvMapsP || Date.now() - rvMapsAt > 120e3){ rvMapsAt = Date.now(); rvMapsP = fetch('https://api.rainviewer.com/public/weather-maps.json').then(r => { if (!r.ok) throw 0; return r.json(); }); rvMapsP.catch(() => { rvMapsP = null; }); } return rvMapsP; }
  function loadEngine(){
    if (window.Rain3D) return Promise.resolve();
    if (!engineP){ engineP = new Promise((ok, bad) => { const s = document.createElement('script'); s.src = BASE + 'skyview-engine.js' + (!/^\d/.test(VERSION) ? '?t=' + Math.floor(Date.now() / 6e4) : ''); s.onload = ok; s.onerror = e => { engineP = null; bad(e); }; document.head.appendChild(s); }); }
    return engineP;
  }
  const MARKUP = `<div class="r3" id="r3Page">
  <div id="r3View"></div>
  <div class="r3-find" id="r3Find" style="display:none"><form id="r3Form" autocomplete="off"><input id="r3Q" type="search" placeholder="Search a town or flight (QF1, VH-OQA)" enterkeyhint="go" aria-label="Search a town or flight"><button type="button" class="r3-x" onclick="r3FindClose()">Done</button></form><span class="r3-sr" id="r3FindSay" role="status" aria-live="polite"></span><div id="r3List"></div></div>
  <div class="r3-top">
    <div class="r3-head"><b class="r3-brand">SkyView<span>360</span></b><small id="r3Time"></small><div class="r3-chips" id="r3Chips"></div></div>
    <span style="display:flex;gap:8px"><button class="icon-btn" id="r3LayBtn" aria-label="Settings" title="Settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button><button class="icon-btn" onclick="r3Find()" aria-label="Find a place"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg></button>
    <a class="icon-btn r3-solo" id="r3Solo" hidden target="_blank" rel="noopener" aria-label="Open in the SkyView360 app" title="Open in the SkyView360 app"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></a></span>
  </div>
  <div class="r3-note" id="r3Note" style="display:none" role="status" aria-live="polite"></div>
  <div class="r3-tour" id="r3Tour" hidden></div>
  <div class="r3-ridem r3-spacem" id="r3SpaceMenu" hidden></div>
  <div class="r3-laym r3-set" id="r3LayMenu" hidden role="dialog" aria-label="SkyView settings">
    <div class="r3-set-h"><b>Settings</b><button class="r3-set-x" id="r3SetX">Done</button></div>
    <h6>Show</h6>
    <div class="r3-togs" role="group" aria-label="Show or hide">
      <button class="r3-tog" id="r3PlanesBtn" aria-label="Planes" aria-pressed="false"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/></svg><span>Planes</span><em></em></button>
      <button class="r3-tog" data-tg="clouds" aria-pressed="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 19a5 5 0 0 1-.5-9.98A6.5 6.5 0 0 1 19 9.5a4.75 4.75 0 0 1-.25 9.5z"/></svg><span>Clouds</span><em></em></button>
      <button class="r3-tog" data-tg="temps" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/><path d="M12 9v7"/></svg><span>Temps</span><em></em></button>
      <button class="r3-tog" data-tg="labels" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M3 21V10l5-4 5 4v11M13 21V7l4-3 4 3v14M3 21h18"/></svg><span>Towns</span><em></em></button>
      <button class="r3-tog" data-tg="rain" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M7 15a4 4 0 0 1-.3-8A5.5 5.5 0 0 1 17 7.5a3.5 3.5 0 0 1 0 7.5z"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/></svg><span>Rain</span><em></em></button>
      <button class="r3-tog" data-tg="wind" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h7"/></svg><span>Wind</span><em></em></button>
      <button class="r3-tog" data-tg="roads" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3L4 21M16 3l4 18M12 4v3M12 11v3M12 18v2"/></svg><span>Roads</span><em></em></button>
      <button class="r3-tog" data-tg="fog" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 9h14M3 13h18M5 17h12M8 5h10"/></svg><span>Fog</span><em></em></button>
      <button class="r3-tog" data-tg="lights" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="10" r="4"/><path d="M12 2v2M4.9 4.9l1.4 1.4M19.1 4.9l-1.4 1.4M3 10h2M19 10h2M8 20h8M9 17h6"/></svg><span>Town lights</span><em></em></button>
      <button class="r3-tog" data-tg="sats" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M3 6l4 4M17 14l4 4M6 3l4 4M14 17l4 4M2 9l3-3 4 4-3 3zM15 18l3-3 4 4-3 3z"/></svg><span>Satellites</span><em></em></button>
      <button class="r3-tog" data-tg="pins" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg><span>Pinned places</span><em></em></button>
    </div>
    <h6>Auto-rotate</h6>
    <div class="r3-rot"><button class="r3-tog" id="r3AutoBtn" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/></svg><span>Auto-rotate</span><em></em></button>
      <div class="r3-spd" role="group" aria-label="Rotation speed"><button data-sp2="0.5">Slow</button><button data-sp2="1">Normal</button><button data-sp2="2">Fast</button></div></div>
    <p class="r3-set-help" style="margin-top:-4px!important">Off: the view only turns while you drag it, and stops when you let go.</p>
    <h6>Viewing mode</h6><div class="r3-lm-modes" id="r3ModeList"></div>
    <h6>Sounds</h6>
    <div class="r3-togs" role="group" aria-label="Sounds"><button class="r3-tog" data-snd="wind" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h7"/></svg><span>Wind</span><em></em></button><button class="r3-tog" data-snd="rain" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 15a4 4 0 0 1-.3-8A5.5 5.5 0 0 1 17 7.5a3.5 3.5 0 0 1 0 7.5z"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/></svg><span>Rain</span><em></em></button><button class="r3-tog" data-snd="nature" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14c3-1 5-4 8-4s4 2 6 2l2-2M12 10l-1-3M18 12l1 4"/></svg><span>Birds &amp; crickets</span><em></em></button><button class="r3-tog" data-snd="thunder" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2 4 14h6l-1 8 9-12h-6z"/></svg><span>Thunder</span><em></em></button><button class="r3-tog" data-snd="planes" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z"/></svg><span>Planes</span><em></em></button><button class="r3-tog" data-snd="travel" aria-pressed="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h13M12 7l5 5-5 5"/><circle cx="20" cy="12" r="1.5"/></svg><span>Flying &amp; space</span><em></em></button></div>
    <div class="r3-rot"><span class="r3-vol-l">Volume</span><div class="r3-spd" role="group" aria-label="Sound volume"><button data-vol="0.45">Quiet</button><button data-vol="1">Normal</button><button data-vol="1.8">Loud</button></div></div>
    <p class="r3-set-help" id="r3SndHelp">All sounds (under More) turns all of them off at once. Wind and rain follow this place's current weather.</p>
    <h6>More</h6><div class="r3-set-row"><button class="r3-sbtn r3-rec" id="r3Rec" aria-label="Record a clip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="13" height="12" rx="3"/><path d="M16 10l5-3v10l-5-3"/></svg><span>Record a clip</span></button><button class="r3-sbtn r3-snd" id="r3Snd" aria-pressed="true" title="All sounds: wind, rain, birds, thunder, planes"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10v4h4l5 4V6l-5 4z"/><path class="w" d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/><path class="x" d="M17 9l5 6M22 9l-5 6"/></svg><span>All sounds</span><em></em></button><label class="r3-sbtn r3-gfxw"><span>Graphics</span><button class="r3-gfx" id="r3Gfx" aria-label="Graphics quality"></button></label></div>
    <h6>How to use</h6><p class="r3-set-help">Drag to spin · tap a town to fly there · tap a storm to track it · tap the compass to face your way · press and hold the map to pin a spot (right-click on a computer), then tap a gold pin to go back there. With a keyboard: Tab to the view, then arrow keys turn and zoom, Enter shows the weather for the town in the middle, and P pins the spot in the middle. Lightning is drawn from heavy radar rain, not detected strikes.</p>
    <button class="r3-src" onclick="const c=document.getElementById('r3Credit');c.hidden=!c.hidden;this.textContent=c.hidden?'Sources ›':'Hide sources'">Sources ›</button>
    <p id="r3Credit" hidden></p>
    <button class="r3-exit r3-acctb" id="r3Acct" hidden></button>
    <button class="r3-exit" id="r3Exit" onclick="document.getElementById('r3LayMenu').hidden=true;Rain3D.close()">Close SkyView</button>
  </div>
  <button class="r3-cinex" id="r3CineX" hidden>Show controls</button>
  <div class="r3-msg" id="r3Msg"><div class="r3-spin"></div><b id="r3Pct" aria-hidden="true">0%</b><div class="r3-barw"><i id="r3Bar"></i></div><span id="r3Step" role="status" aria-live="polite">Starting…</span><em id="r3Err" role="alert"></em></div>
  <div class="r3-am" id="r3Alt" aria-hidden="true"><i class="r3-am-bar"><b id="r3AltMk"></b></i><span id="r3AltTx"></span></div>
  <div class="r3-cmp" id="r3Cmp" role="button" tabindex="0" aria-pressed="false" aria-label="Compass. Turn the view to face the way your phone points"><div class="r3-dial"><i class="n">N</i><i class="e">E</i><i class="s">S</i><i class="w">W</i></div><b></b></div>
  <div class="r3-storm" id="r3Storm" hidden></div>
  <div class="r3-bot">
    <div class="r3-modes" id="r3Modes" style="display:none;justify-content:center"><button data-m="orbit" class="on">🔄 Back to orbit</button></div>
    <div class="r3-ctl" style="display:none"><button id="r3Play" aria-label="Play">❚❚</button><input type="range" id="r3Slider" min="0" max="9" value="9"></div>
    <div class="r3-hrow"><button class="r3-mini r3-hold" id="r3HoldBtn" aria-label="Pause the orbit"></button><div class="r3-hts" id="r3Hts" role="group" aria-label="View height"><button data-h="low" aria-pressed="false">Low</button><button data-h="mid" class="on" aria-pressed="true">Medium</button><button data-h="high" aria-pressed="false">High</button><button data-h="max" aria-pressed="false">Max</button><button data-h="radar" aria-pressed="false">Radar</button></div></div>
  </div>
</div>`;
  function mount(host){
    if (mounted) return; mounted = true; H = host; SB = host.supabaseUrl; if (host.store) store = host.store;
    const wrap = document.createElement('div'); wrap.innerHTML = MARKUP; const page = wrap.firstElementChild; (host.container || document.body).appendChild(page);
    async function radar3D(lat, lon){
      const km = store.get('wx_radar_km', 128);
      if (store.get('wx_radar_src', 'bom') === 'bom') try {   // fit=1: the server picks the radar and range that keep this town well inside the picture
        const j = await (await fetch(`${SB}/functions/v1/weather-radar?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}&km=${km}&fit=1`)).json();
        if (!j.outside && j.frames && j.frames.length) return { ...j, base: SB };
      } catch {}
      const j = await rvMaps(), fr = ((j.radar && j.radar.past) || []).map(f => ({ name: f.path, t: f.time }));
      if (!fr.length) throw new Error('none');
      const dLat = km / 111.32, dLon = km / (111.32 * Math.cos(lat * Math.PI / 180));
      return { id: `rv${lat.toFixed(1)}_${lon.toFixed(1)}`, name: 'RainViewer', km, rv: j.host, base: SB, frames: fr, bounds: [[lat - dLat, lon - dLon], [lat + dLat, lon + dLon]] };
    }
    // 3D rain: jump to a favourite or any searched place; a place outside this radar loads the radar that covers it
    let r3Res = [], r3T, r3Edit = false, r3Fl = [];
    let r3Recent = store.get('wx_r3_recent', []);
    const r3Fav = p => H.favs().findIndex(q => same(q, p));
    // favourite a town straight from its weather card
    window.r3IsFav = p => r3Fav(p) >= 0;
    window.r3Favs = () => H.favs();
    window.r3GoTo = p => r3Go(p);   // a saved pin tapped on the map
    window.r3FavRename = (p, name) => { const f = H.favs()[r3Fav(p)]; if (!f || !name || name === f.name) return; if (!f.sub || !/°/.test(f.sub)) f.sub = [f.sub, `${Math.abs(f.lat).toFixed(4)}° ${f.lat < 0 ? 'S' : 'N'}, ${Math.abs(f.lon).toFixed(4)}° ${f.lon < 0 ? 'W' : 'E'}`].filter(Boolean).join(' · '); f.name = name; H.favsChanged(); };
    window.r3FavToggle = p => { const i = r3Fav(p); if (i >= 0) H.favs().splice(i, 1); else H.favs().push({ name: p.name, sub: p.sub || '', lat: p.lat, lon: p.lon, ...(p.pin ? { pin: true } : {}) }); H.favsChanged(); return i < 0; };
    const STAR = on => `<svg viewBox="0 0 24 24" fill="${on ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>`;
    const BIN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg>`;
    // rename a favourite in place: its row's name becomes a text box (Enter saves, Esc keeps the old name)
    function favRename(row, i){ const f = H.favs()[i], b = row && row.querySelector('.r3-n b'); if (!f || !b) return;
      const inp = document.createElement('input'); inp.className = 'r3-ren'; inp.value = f.name; inp.maxLength = 60; inp.placeholder = 'Name this place'; inp.setAttribute('aria-label', 'Favourite name'); b.replaceWith(inp);
      const tip = document.createElement('small'); tip.className = 'r3-ren-tip'; tip.textContent = 'Name it, then press Enter'; inp.after(tip); inp.focus(); inp.select();
      let done = false; const save = keep => { if (done) return; done = true; const v = inp.value.trim(); if (keep && v && v !== f.name){ if (!f.sub || !/°/.test(f.sub)) f.sub = [f.sub, llTxt(f.lat, f.lon)].filter(Boolean).join(' · '); f.name = v; H.favsChanged(); } r3Draw(); };
      inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter'){ ev.preventDefault(); save(true); } else if (ev.key === 'Escape'){ ev.preventDefault(); save(false); } });
      inp.addEventListener('click', ev => ev.stopPropagation()); inp.addEventListener('blur', () => save(true)); }
    const SHARE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg>';
    function r3Rows(list, tag){ return list.map((p, i) => { if (p.i != null) i = p.i; const fav = r3Fav(p) >= 0;
      const act = tag === 'f' && r3Edit ? `<span class="r3-a"><i data-ren="${i}" aria-label="Rename" title="Rename">✎</i><i data-up="${i}" class="${i ? '' : 'off'}">↑</i><i data-del="f${i}" class="del">${BIN}</i></span>`
        : tag === 'c' && r3Edit ? `<span class="r3-a"><i data-del="c${i}" class="del">${BIN}</i></span>`
        : `<span class="r3-a">${tag === 'f' && !tourBuild ? `<i data-share="${i}" class="shr" aria-label="Share" title="Share">${SHARE}</i><i data-ren="${i}" class="ren" aria-label="Rename" title="Rename">✎</i>` : ''}<i data-star="${tag}${i}" class="star ${fav ? 'on' : ''}" aria-label="${fav ? 'Remove from' : 'Add to'} favourites">${STAR(fav)}</i></span>`;
      const tn = tourBuild ? tourList.findIndex(q => same(q, p)) : -1;
      return `<div class="r3-row" data-k="${tag}${i}">${tourBuild ? `<span class="r3-num ${tn < 0 ? 'off' : ''}">${tn < 0 ? '' : tn + 1}</span>` : ''}<span class="r3-n"><b>${esc(p.name)}</b>${p.sub ? `<small>${esc(p.sub)}</small>` : ''}</span>${act}</div>`; }).join(''); }
    // the search list is drawn from plain markup: make every tappable bit reachable and announced for keyboards and screen readers
    function r3Draw(){ r3Draw0(); const L = $('r3List'), nm = el => { const r = el.closest('.r3-row'), b = r && r.querySelector('.r3-n b'); return b ? b.textContent : ''; };
      L.querySelectorAll('.r3-row,[data-star],[data-del],[data-up],[data-world],[data-tdel],[data-ren],[data-share]').forEach(el => { el.setAttribute('role', 'button'); el.tabIndex = 0; });
      L.querySelectorAll('[data-del]').forEach(el => el.setAttribute('aria-label', `Remove ${nm(el)}`));
      L.querySelectorAll('[data-up]').forEach(el => { el.setAttribute('aria-label', `Move ${nm(el)} up`); if (el.classList.contains('off')) el.setAttribute('aria-disabled', 'true'); });
      L.querySelectorAll('[data-star]').forEach(el => el.setAttribute('aria-label', `${el.classList.contains('on') ? 'Remove' : 'Add'} ${nm(el)} ${el.classList.contains('on') ? 'from' : 'to'} favourites`));
      L.querySelectorAll('[data-tdel]').forEach(el => el.setAttribute('aria-label', `Take ${el.textContent.replace(/✕/, '').trim()} out of the tour`));
      L.querySelectorAll('[data-world]').forEach(el => el.setAttribute('aria-expanded', String(r3WorldOpen)));
      if (r3Kf){ const f = L.querySelector(r3Kf); r3Kf = null; if (f) f.focus(); }   // keep the keyboard where it was after a redraw
    }
    let r3Kf = null;
    $('r3List').addEventListener('keydown', e => { const t = e.target; if ((e.key === 'Enter' || e.key === ' ') && t.getAttribute && t.getAttribute('role') === 'button'){ e.preventDefault();
      const k = ['data-star', 'data-del', 'data-up', 'data-world', 'data-tdel', 'data-k', 'data-fl'].find(a => t.hasAttribute(a)); if (k) r3Kf = `[${k}="${t.getAttribute(k)}"]`; t.click(); } });
    $('r3Find').addEventListener('keydown', e => { if (e.key === 'Escape'){ e.preventDefault(); r3FindClose(); } });
    function r3Draw0(){
      const q = $('r3Q').value.trim();
      if (q.length >= 2){ const fl = r3Fl.length ? '<h6>Flights</h6>' + r3Fl.map((a, i) => `<div class="r3-row" data-fl="${i}"><span class="r3-n">✈️ ${esc(a[1] || a[8] || a[0].toUpperCase())}<small>${esc([a[8], a[7], a[9] ? 'on the ground' : a[4] != null ? Math.round(a[4] / 100) * 100 + ' ft' : ''].filter(Boolean).join(' · '))}</small></span></div>`).join('') : '';
        $('r3List').innerHTML = (tourBuild ? tourBuilderHTML() : '') + fl + (r3Res.length ? (fl ? '<h6>Places</h6>' : '') + r3Rows(r3Res, 'r') : r3Down ? '<p class="r3-empty">Search isn’t answering right now. Check your connection and try again in a moment.</p>' : fl ? '' : '<h6>No places found</h6>'); return; }
      const edit = `<button class="r3-ed" data-edit>${r3Edit ? 'Done' : 'Edit'}</button>`;
      $('r3List').innerHTML = (tourBuild ? '' : navigator.geolocation ? `<button class="r3-tourbtn r3-here" data-here><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg><span><b>My location</b><small>SkyView over where you are (only used to centre the view)</small></span></button>` : '') + (tourBuild ? tourBuilderHTML() : `<button class="r3-tourbtn" data-tour>${PLANE}<span><b>World Tour</b><small>Pick up to ${TOUR_MAX} places and SkyView flies between them</small></span></button>`) + `<h6>Favourites ${H.favs().length > 1 && !r3Edit ? `<span class="r3-fsort" role="group" aria-label="Sort favourites"><button data-fsort="recent" aria-pressed="${favSort() === 'recent'}" class="${favSort() === 'recent' ? 'on' : ''}">Recent</button><button data-fsort="az" aria-pressed="${favSort() === 'az'}" class="${favSort() === 'az' ? 'on' : ''}">A–Z</button></span>` : ''}${H.favs().length || r3Recent.length ? edit : ''}</h6>${(() => { const all = favView(), pl = all.filter(q => !isPinFav(q)), pn = all.filter(isPinFav);
          return (pl.length ? r3Rows(pl, 'f') : '<p class="r3-empty">Tap ☆ next to a place to add it here</p>') + (`<h6>Pinned locations</h6>` + (pn.length ? r3Rows(pn, 'f') : '<p class="r3-empty">Press and hold the map to pin any spot (right-click on a computer), then tap ☆ to keep it</p>')); })()}
        ${r3Recent.length ? `<h6>Recent</h6>${r3Rows(r3Recent, 'c')}` : ''}
        <h6 class="r3-wh" data-world>World capitals <small>${WORLD_CAPS.length}</small><svg class="${r3WorldOpen ? 'on' : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></h6>
        ${r3WorldOpen ? [...new Set(WORLD_CAPS.map(p => p.region))].map(r => `<p class="r3-reg">${r}</p>${r3Rows(WORLD_CAPS.map((p, i) => ({ ...p, i })).filter(p => p.region === r), 'w')}`).join('') : ''}`;
    }
    const WORLD_CAPS = [{r:'Oceania',list:[{name:'Canberra',sub:'Australia',lat:-35.28,lon:149.13},{name:'Wellington',sub:'New Zealand',lat:-41.29,lon:174.78},{name:'Suva',sub:'Fiji',lat:-18.14,lon:178.44},{name:'Port Moresby',sub:'Papua New Guinea',lat:-9.44,lon:147.18},{name:'Apia',sub:'Samoa',lat:-13.83,lon:-171.76}]},{r:'Asia',list:[{name:'Tokyo',sub:'Japan',lat:35.68,lon:139.69},{name:'Seoul',sub:'South Korea',lat:37.57,lon:126.98},{name:'Beijing',sub:'China',lat:39.9,lon:116.41},{name:'Taipei',sub:'Taiwan',lat:25.03,lon:121.57},{name:'Manila',sub:'Philippines',lat:14.6,lon:120.98},{name:'Hanoi',sub:'Vietnam',lat:21.03,lon:105.85},{name:'Bangkok',sub:'Thailand',lat:13.76,lon:100.5},{name:'Kuala Lumpur',sub:'Malaysia',lat:3.14,lon:101.69},{name:'Singapore',sub:'Singapore',lat:1.35,lon:103.82},{name:'Jakarta',sub:'Indonesia',lat:-6.21,lon:106.85},{name:'New Delhi',sub:'India',lat:28.61,lon:77.21},{name:'Kathmandu',sub:'Nepal',lat:27.72,lon:85.32},{name:'Dhaka',sub:'Bangladesh',lat:23.81,lon:90.41},{name:'Colombo',sub:'Sri Lanka',lat:6.93,lon:79.86}]},{r:'Middle East and Africa',list:[{name:'Abu Dhabi',sub:'United Arab Emirates',lat:24.45,lon:54.38},{name:'Riyadh',sub:'Saudi Arabia',lat:24.71,lon:46.68},{name:'Doha',sub:'Qatar',lat:25.29,lon:51.53},{name:'Ankara',sub:'Türkiye',lat:39.93,lon:32.86},{name:'Cairo',sub:'Egypt',lat:30.04,lon:31.24},{name:'Nairobi',sub:'Kenya',lat:-1.29,lon:36.82},{name:'Addis Ababa',sub:'Ethiopia',lat:9.03,lon:38.74},{name:'Abuja',sub:'Nigeria',lat:9.08,lon:7.4},{name:'Pretoria',sub:'South Africa',lat:-25.75,lon:28.19},{name:'Rabat',sub:'Morocco',lat:34.02,lon:-6.83}]},{r:'Europe',list:[{name:'London',sub:'United Kingdom',lat:51.51,lon:-0.13},{name:'Dublin',sub:'Ireland',lat:53.35,lon:-6.26},{name:'Paris',sub:'France',lat:48.86,lon:2.35},{name:'Madrid',sub:'Spain',lat:40.42,lon:-3.7},{name:'Lisbon',sub:'Portugal',lat:38.72,lon:-9.14},{name:'Rome',sub:'Italy',lat:41.9,lon:12.5},{name:'Berlin',sub:'Germany',lat:52.52,lon:13.4},{name:'Amsterdam',sub:'Netherlands',lat:52.37,lon:4.9},{name:'Brussels',sub:'Belgium',lat:50.85,lon:4.35},{name:'Vienna',sub:'Austria',lat:48.21,lon:16.37},{name:'Bern',sub:'Switzerland',lat:46.95,lon:7.45},{name:'Copenhagen',sub:'Denmark',lat:55.68,lon:12.57},{name:'Oslo',sub:'Norway',lat:59.91,lon:10.75},{name:'Stockholm',sub:'Sweden',lat:59.33,lon:18.07},{name:'Helsinki',sub:'Finland',lat:60.17,lon:24.94},{name:'Warsaw',sub:'Poland',lat:52.23,lon:21.01},{name:'Prague',sub:'Czechia',lat:50.08,lon:14.44},{name:'Athens',sub:'Greece',lat:37.98,lon:23.73},{name:'Reykjavík',sub:'Iceland',lat:64.15,lon:-21.94},{name:'Moscow',sub:'Russia',lat:55.76,lon:37.62}]},{r:'Americas',list:[{name:'Washington, D.C.',sub:'United States',lat:38.91,lon:-77.04},{name:'Ottawa',sub:'Canada',lat:45.42,lon:-75.7},{name:'Mexico City',sub:'Mexico',lat:19.43,lon:-99.13},{name:'Havana',sub:'Cuba',lat:23.11,lon:-82.37},{name:'Bogotá',sub:'Colombia',lat:4.71,lon:-74.07},{name:'Lima',sub:'Peru',lat:-12.05,lon:-77.04},{name:'Brasília',sub:'Brazil',lat:-15.79,lon:-47.88},{name:'Santiago',sub:'Chile',lat:-33.45,lon:-70.67},{name:'Buenos Aires',sub:'Argentina',lat:-34.6,lon:-58.38},{name:'Montevideo',sub:'Uruguay',lat:-34.9,lon:-56.16}]}].flatMap(g => g.list.map(p => ({ ...p, region: g.r })));
    let r3WorldOpen = false;
    // favourites order: Recent = the place you last viewed first; A–Z = by name. Edit shows (and changes) your own order.
    const seenKey = p => (+p.lat).toFixed(2) + ',' + (+p.lon).toFixed(2), favSort = () => store.get('wx_r3_favsort', 'recent');
    function markSeen(p){ try { const m = store.get('wx_r3_seen', {}) || {}; m[seenKey(p)] = Date.now(); const ks = Object.keys(m); if (ks.length > 200) ks.sort((a, b) => m[a] - m[b]).slice(0, ks.length - 200).forEach(k => delete m[k]); store.set('wx_r3_seen', m); } catch {} }
    const isPinFav = q => !!q.pin || /^(Coordinates|\d+(\.\d+)?° [NS])/.test(q.sub || '');   // saved pins and typed-in coordinates: listed under Pinned locations
    function favView(){ const list = H.favs().map((p, i) => ({ ...p, i })); if (r3Edit) return list;
      if (favSort() === 'az') return list.sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { sensitivity: 'base' }));
      const m = store.get('wx_r3_seen', {}) || {}; return list.sort((a, b) => (m[seenKey(b)] || 0) - (m[seenKey(a)] || 0) || a.i - b.i); }
    function r3Remember(p){ r3Recent = [{ name: p.name, sub: p.sub || '', lat: p.lat, lon: p.lon }, ...r3Recent.filter(q => !same(q, p))].slice(0, 8); store.set('wx_r3_recent', r3Recent); }
    const r3Pick = k => ({ f: H.favs(), c: r3Recent, r: r3Res, w: WORLD_CAPS }[k[0]] || [])[+k.slice(1)];
    function r3Find(){ const box = $('r3Find'), wasOpen = box.style.display !== 'none';
      if (wasOpen){ box.scrollTo({ top: 0, behavior: 'smooth' }); $('r3Q').focus(); return; }   // already open: tap the magnifier again to jump back up to the search box
      if (tour && !tour.flying){ tour.paused = true; tourBar(); } box.style.display = ''; box.scrollTop = 0; $('r3Q').value = ''; r3Res = []; r3Down = false; r3Edit = false; $('r3FindSay').textContent = '';
      $('r3Q').placeholder = innerWidth < 440 ? 'Search a town or flight' : 'Search a town or flight (QF1, VH-OQA)'; r3Draw();
      try { if (matchMedia('(hover: hover) and (pointer: fine)').matches) $('r3Q').focus({ preventScroll: true }); } catch {} }   /* with a mouse and keyboard you can type straight away; phones don't get the keyboard thrown up over the list */   // phones: the short prompt fits the box
    // place search: Open-Meteo first; if it is down or finds nothing, OpenStreetMap search (Photon). null = neither answered
    let r3Down = false;
    async function r3Geo(q){
      const get = async u => { const ac = new AbortController(), t = setTimeout(() => ac.abort(), 7000); try { const r = await fetch(u, { signal: ac.signal }); if (!r.ok) throw 0; return await r.json(); } finally { clearTimeout(t); } };
      let a = null;
      try { const j = await get(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=7&language=en&format=json`);
        a = (j.results || []).map(x => ({ name: x.name, sub: [x.admin1, x.country].filter(Boolean).join(', '), lat: x.latitude, lon: x.longitude })); if (a.length) return a; } catch {}
      try { const j = await get(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=7&lang=en`), seen = new Set();
        return (j.features || []).map(f => { const pr = f.properties || {}, g = (f.geometry && f.geometry.coordinates) || []; return { name: pr.name, sub: [pr.city !== pr.name && pr.city, pr.state, pr.country].filter(Boolean).join(', '), lat: +g[1], lon: +g[0] }; })
          .filter(x => x.name && isFinite(x.lat) && isFinite(x.lon) && !seen.has(x.name + '|' + x.sub) && seen.add(x.name + '|' + x.sub)); } catch {}
      return a;
    }
    function r3FindClose(){ $('r3Find').style.display = 'none'; $('r3Q').blur(); }
    // coordinates typed in: "29.9792, 31.1342", "29.9792° N latitude, 31.1342° E longitude", "-37.81 144.96", 29°58'45"N 31°8'3"E
    function parseLatLon(q){
      const t = q.replace(/\b(latitude|longitude|lat|lng|lon|long)\b/gi, ' '), re = /([-+]?\d+(?:\.\d+)?)\s*(?:°|º|deg\b)?\s*(?:(\d+(?:\.\d+)?)\s*['′’]\s*)?(?:(\d+(?:\.\d+)?)\s*(?:"|″|''|”)\s*)?([NSEW])?(?![a-z])/gi;
      if (/[a-df-mo-rt-vx-z]/i.test(t.replace(/deg/gi, ''))) return null;   // other words in it: a place name, not coordinates
      const m = [...t.matchAll(re)].filter(x => x[0].trim()); if (m.length !== 2) return null;
      const v = m.map(x => { let d = Math.abs(+x[1]) + (+x[2] || 0) / 60 + (+x[3] || 0) / 3600; const h = (x[4] || '').toUpperCase(); if (x[1].startsWith('-') || h === 'S' || h === 'W') d = -d; return { d, h }; });
      let [a, b] = v; if ('EW'.includes(a.h) && a.h && (!b.h || 'NS'.includes(b.h))) [a, b] = [b, a];
      if (Math.abs(a.d) > 90 || Math.abs(b.d) > 180) return null; return { lat: a.d, lon: b.d };
    }
    const llTxt = (la, lo) => `${Math.abs(la).toFixed(4)}° ${la < 0 ? 'S' : 'N'}, ${Math.abs(lo).toFixed(4)}° ${lo < 0 ? 'W' : 'E'}`;
    $('r3Q').oninput = () => { clearTimeout(r3T); r3T = setTimeout(async () => {
      const q = $('r3Q').value.trim(); if (q.length < 2){ r3Res = []; r3Fl = []; r3Down = false; $('r3FindSay').textContent = ''; return r3Draw(); }
      const ll = parseLatLon(q);
      if (ll){ r3Fl = []; r3Down = false; $('r3FindSay').textContent = '1 result found'; const tx = llTxt(ll.lat, ll.lon); r3Res = [{ name: tx, sub: 'Coordinates', lat: ll.lat, lon: ll.lon, pin: true }]; r3Draw();
        try { const nm = H.placeName ? await H.placeName(ll.lat, ll.lon) : null; if (nm && nm.name && $('r3Q').value.trim() === q){ r3Res = [{ name: nm.name, sub: tx + (nm.sub ? ' · ' + nm.sub : ''), lat: ll.lat, lon: ll.lon, pin: true }]; r3Draw(); } } catch {}
        return; }
      // looks like a flight number (QF435, JQ773, VOZ091), a registration (VH-VXH) or a transponder code: look for the plane too
      const flightish = /^[A-Za-z0-9]{2,3}\s?\d{1,4}[A-Za-z]?$|^[A-Za-z]{1,2}-[A-Za-z0-9]{2,5}$|^[0-9a-fA-F]{6}$/.test(q);
      const fl = flightish ? fetch(`${SB}/functions/v1/weather-flights?find=${encodeURIComponent(q)}`).then(r => r.json()).then(j => j.ac || []).catch(() => []) : Promise.resolve([]);
      const res = await r3Geo(q), fls = flightish ? await fl : []; if ($('r3Q').value.trim() !== q) return;   // an answer to an older search is dropped whole
      r3Down = res == null; r3Res = res || []; r3Fl = fls;
      r3Draw(); const n = r3Res.length + r3Fl.length; $('r3FindSay').textContent = n ? `${n} result${n > 1 ? 's' : ''} found` : r3Down ? 'Search isn’t answering right now' : 'No places found'; }, 300); };
    $('r3Form').onsubmit = e => { e.preventDefault(); if (r3Fl[0]) r3GoPlane(r3Fl[0]); else if (r3Res[0]) r3Go(r3Res[0]); };
    $('r3List').onclick = e => {
      { const fr = e.target.closest('[data-fl]'); if (fr){ e.stopPropagation(); return r3GoPlane(r3Fl[+fr.dataset.fl]); } }
      if (e.target.closest('[data-world]')){ e.stopPropagation(); r3WorldOpen = !r3WorldOpen; r3Draw(); return; }
      { const fs = e.target.closest('[data-fsort]'); if (fs){ e.stopPropagation(); store.set('wx_r3_favsort', fs.dataset.fsort); r3Draw(); return; } }
      if (e.target.closest('[data-here]')){ e.stopPropagation(); r3Here(e.target.closest('[data-here]')); return; }
      if (e.target.closest('[data-tour]')){ e.stopPropagation(); tourBuild = true; r3Edit = false; r3Draw(); return; }
      const tb = e.target.closest('[data-tdel],[data-tgo],[data-tcancel],[data-tclear],[data-tsave],[data-tload],[data-tsdel],[data-tshare]');
      if (tb){ e.stopPropagation();
        if (tb.dataset.tshare != null){ const t = tourSlots()[+tb.dataset.tshare]; if (t && window.r3ShareUrl) window.r3ShareUrl(tourLink(t.list), `A SkyView360 world tour: ${t.list.map(p => p.name).join(' → ')}`.slice(0, 140)); return; }
        { const raw = store.get('wx_tour_slots', null), sl = [0, 1, 2].map(i => (Array.isArray(raw) && raw[i]) || null); let n = null;
          if (tb.dataset.tsave != null && tourList.length){ n = +tb.dataset.tsave; sl[n] = { list: tourList.slice(), t: Date.now() }; }
          else if (tb.dataset.tload != null && sl[+tb.dataset.tload] && sl[+tb.dataset.tload].list.length){ tourList = sl[+tb.dataset.tload].list.slice(); }
          else if (tb.dataset.tsdel != null){ n = +tb.dataset.tsdel; sl[n] = { list: [], t: Date.now() }; }   // an emptied slot keeps its time, so the deletion carries to your other devices
          if (tb.dataset.tsave != null || tb.dataset.tload != null || tb.dataset.tsdel != null){ store.set('wx_tour_slots', sl); store.set('wx_tour', tourList); r3Draw(); return; } }
        if (tb.dataset.tdel != null) tourList.splice(+tb.dataset.tdel, 1);
        else if (tb.dataset.tclear != null) tourList = [];
        else if (tb.dataset.tcancel != null) tourBuild = false;
        else if (tb.dataset.tgo != null && tourList.length){ tourBuild = false; store.set('wx_tour', tourList); r3FindClose(); tourStart(); return; }
        store.set('wx_tour', tourList); r3Draw(); return; }
      if (tourBuild && !e.target.closest('[data-edit],[data-star],[data-del],[data-up]')){ const b = e.target.closest('[data-k]'); if (!b) return; e.stopPropagation();
        const p = r3Pick(b.dataset.k); if (!p) return; const i = tourList.findIndex(q => same(q, p));
        if (i >= 0) tourList.splice(i, 1); else if (tourList.length < TOUR_MAX) tourList.push({ name: p.name, sub: p.sub || '', lat: p.lat, lon: p.lon });
        else { const n = $('r3Note'); n.textContent = `The tour holds ${TOUR_MAX} places`; n.style.display = ''; setTimeout(() => { n.style.display = 'none'; }, 2000); }
        store.set('wx_tour', tourList); r3Draw(); return; }
      { const sh = e.target.closest('[data-share]'); if (sh){ e.stopPropagation(); const f = H.favs()[+sh.dataset.share]; if (f && window.r3Share) window.r3Share(f); return; } }
      { const rn = e.target.closest('[data-ren]'); if (rn){ e.stopPropagation(); favRename(rn.closest('.r3-row'), +rn.dataset.ren); return; } }
      const t = e.target.closest('[data-edit],[data-star],[data-del],[data-up]');
      if (t){ e.stopPropagation();
        if (t.dataset.edit !== undefined) r3Edit = !r3Edit;
        else if (t.dataset.star){ const k = t.dataset.star, p = r3Pick(k), i = r3Fav(p); if (i >= 0) H.favs().splice(i, 1); else { H.favs().push({ name: p.name, sub: p.sub || '', lat: p.lat, lon: p.lon, ...(p.pin ? { pin: true } : {}) }); const fi = H.favs().length - 1;
            H.favsChanged(); r3Draw(); const row = $('r3List').querySelector(`.r3-row[data-k="${k[0] === 'f' ? 'f' + fi : k}"]`); favRename(row, fi); return; } }   // just starred: offer to name it right there
        else if (t.dataset.del){ const k = t.dataset.del; if (k[0] === 'f') H.favs().splice(+k.slice(1), 1); else { r3Recent.splice(+k.slice(1), 1); store.set('wx_r3_recent', r3Recent); } }
        else if (t.dataset.up){ const i = +t.dataset.up; if (i > 0){ const s = H.favs(); [s[i - 1], s[i]] = [s[i], s[i - 1]]; } }
        H.favsChanged(); r3Draw(); return; }
      const b = e.target.closest('[data-k]'); if (!b || r3Edit) return; r3Go(r3Pick(b.dataset.k));
    };
    // move SkyView to a place: stay on this map only if the place sits near its middle (or no better-placed radar exists); otherwise fly to the radar that centres it
    window.r3RadarFor = (lat, lon) => radar3D(lat, lon); window.r3PlaceName = (lat, lon) => H.placeName(lat, lon);   // SkyView asks for a better-placed radar when you fly to a town near the edge
    async function r3Move(p){
      if (window.Rain3D.goTo(p)) return 'here';
      const b = radar3D(p.lat, p.lon);
      try { const bb = await b; if (bb && bb.id && bb.id === window.Rain3D.radarId() && window.Rain3D.goTo(p, true)) return 'here'; } catch {}
      return await window.Rain3D.hopTo({ name: p.name, lat: p.lat, lon: p.lon }, b) ? 'flew' : 'fail';   // on this map: glide over the land; further away: the globe
    }
    // a flight you searched for: turn flights on, go to where it is, then open its card and ride along with it
    async function r3GoPlane(a){
      if (!a) return; window.r3Planes = true; store.set('wx_planes', true); try { planesBtn(); } catch {}
      const name = a[1] || a[8] || a[0].toUpperCase(); r3FindClose(); const note = $('r3Note'); note.textContent = `Finding ${name}…`; note.style.display = '';
      const res = await r3Move({ name, lat: a[2], lon: a[3] }); if (res === 'fail'){ note.textContent = `Couldn’t load the radar there`; setTimeout(() => { note.style.display = 'none'; }, 3000); return; }
      window.Rain3D.follow(a[0], name); setTimeout(() => { note.style.display = 'none'; }, 2500);
    }
    // My location: asked for only when tapped, used only to centre the view (never stored as coordinates beyond Recent)
    function r3Here(btn){
      const sm = btn && btn.querySelector('small'), say = t => { if (sm) sm.textContent = t; };
      say('Finding where you are…');
      navigator.geolocation.getCurrentPosition(async pos => { const { latitude: lat, longitude: lon } = pos.coords;
        let n = null; try { n = H.placeName ? await H.placeName(lat, lon) : null; } catch {}
        r3Go({ name: (n && n.name) || 'My location', sub: (n && n.sub) || '', lat, lon }); },
        er => say(er && er.code === 1 ? 'Location is turned off for this site. Allow it in your browser settings, or search for a town' : 'Couldn’t get your location. Try again, or search for a town'),
        { timeout: 10000, maximumAge: 300000 });
    }
    async function r3Go(p){
      if (!p) return; if (tour){ tour.paused = true; tour.n++; tour.flying = false; tourBar(); } r3Remember(p); markSeen(p); r3FindClose(); try { H.onPlace && H.onPlace({ name: p.name, sub: p.sub || '', lat: p.lat, lon: p.lon }); } catch {} const note = $('r3Note');
      const res = await r3Move(p);
      if (res === 'here'){ note.textContent = `Centred on ${p.name}`; note.style.display = ''; setTimeout(() => { note.style.display = 'none'; }, 2200); return; }
      if (res === 'fail'){ note.textContent = `Couldn’t load the radar for ${p.name}`; note.style.display = ''; setTimeout(() => { note.style.display = 'none'; }, 3500); }
    }
    /* ---------- World Tour: fly between up to 10 places, look around each, move on; touch anything to take over ---------- */
    const TOUR_MAX = 10, TOUR_STAY = 22;   // seconds of orbit at each place once it has finished loading
    const PLANE = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.5 13.5L3 11l1.5-1.5 7.5.5 4-4.5c.8-.9 2.2-1 3-.2s.7 2.2-.2 3l-4.5 4 .5 7.5L13 21.5l-2.5-7.5"/></svg>`;
    let tourList = store.get('wx_tour', []), tourBuild = false, tour = null;
    const tourSlots = () => { const a = store.get('wx_tour_slots', null); return [0, 1, 2].map(i => (Array.isArray(a) && a[i] && Array.isArray(a[i].list) && a[i].list.length) ? a[i] : null); };   // 3 slots to keep tours in
    function tourBuilderHTML(){
      return `<div class="r3-tb"><h5>World Tour <small>${tourList.length}/${TOUR_MAX} · tap places below to add</small></h5>
        <div class="r3-tchips">${tourList.length ? tourList.map((p, i) => `<span data-tdel="${i}">${i + 1}. ${esc(p.name)} <i>✕</i></span>`).join('') : '<em>Search for places, or pick favourites and world capitals below</em>'}</div>
        ${(() => { const sl = tourSlots(), free = sl.findIndex(t => !t), rows = sl.map((t, i) => t
          ? `<div class="r3-tslot"><button data-tload="${i}" title="Load this tour"><b>${i + 1}</b><span>${esc(t.list.map(p => p.name).join(' → '))}</span><em>${t.list.length}</em></button>${tourList.length ? `<button class="sv" data-tsave="${i}" title="Save the current list over this slot">Save here</button>` : ''}<button class="x" data-tshare="${i}" aria-label="Share saved tour ${i + 1}" title="Share this tour">${SHARE}</button><button class="x" data-tsdel="${i}" aria-label="Delete saved tour ${i + 1}">✕</button></div>` : '').join('')
            + (tourList.length && free >= 0 ? `<div class="r3-tslot empty"><button data-tsave="${free}"><b>+</b><span>Save this tour (slot ${free + 1} of 3)</span></button></div>` : '');
          return rows ? `<div class="r3-tslots"><small>Saved tours</small>${rows}</div>` : ''; })()}
        <div class="r3-tgo"><button data-tcancel>Close</button>${tourList.length ? '<button data-tclear>Clear</button>' : ''}<button class="go" data-tgo ${tourList.length ? '' : 'disabled'}>Start tour</button></div></div>`;
    }
    const T_ICON = { pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
      play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12-7.5z"/></svg>',
      next: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 5v14l9-7zM15 5h3v14h-3z"/></svg>',
      stop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>' };
    function tourBar(){
      const el = $('r3Tour'); if (!tour){ el.hidden = true; return; }
      const p = tour.list[tour.i], st2 = tour.paused ? 'Paused' : tour.flying ? 'Flying to' : 'Looking around';
      el.hidden = false;
      el.innerHTML = `${PLANE.replace('<svg', '<svg style="width:18px;height:18px;flex:none"')}<span class="tl">${st2} <b>${esc(p.name)}</b><small>${tour.i + 1}/${tour.list.length}</small></span>
        <button data-t="${tour.paused ? 'play' : 'pause'}" aria-label="${tour.paused ? 'Resume tour' : 'Pause tour'}">${T_ICON[tour.paused ? 'play' : 'pause']}</button>
        <button data-t="next" aria-label="Next place">${T_ICON.next}</button><button data-t="stop" aria-label="End tour">${T_ICON.stop}</button><span class="tbar"><i id="r3TourBar"></i></span>`;
    }
    $('r3Tour').onclick = e => { const b = e.target.closest('[data-t]'); if (!b || !tour) return; e.stopPropagation(); const a = b.dataset.t;
      if (a === 'stop') return tourEnd(); if (a === 'next'){ tour.paused = false; return tourGo(tour.i + 1); }
      tour.paused = a === 'pause'; if (!tour.paused && !tour.flying) tour.left = Math.max(tour.left, 6); tourBar(); };
    // a tour as a link: ?tour=lat,lon,name;lat,lon,name… Opening it puts the tour in the builder, ready to start or save
    const tourLink = list => 'https://skyview360.github.io/?tour=' + list.slice(0, TOUR_MAX).map(p => [(+p.lat).toFixed(4), (+p.lon).toFixed(4), encodeURIComponent(String(p.name).slice(0, 40))].join(',')).join(';');
    window.r3TourLoad = list => { if (!Array.isArray(list) || !list.length) return false; tourEnd(); tourList = list.slice(0, TOUR_MAX).map(p => ({ name: String(p.name).slice(0, 40), sub: p.sub || '', lat: +p.lat, lon: +p.lon })); store.set('wx_tour', tourList);
      tourBuild = true; r3Edit = false; const box = $('r3Find'); box.style.display = ''; box.scrollTop = 0; r3Draw(); return true; };
    function tourStart(){ if (!tourList.length) return; tourEnd(); tour = { list: tourList.slice(0, TOUR_MAX), i: 0, paused: false, flying: false, left: 0, n: 0 }; tourGo(0); tourTick(); }
    function tourEnd(){ if (!tour) return; clearInterval(tour.tick); tour = null; tourBar(); }
    async function tourGo(i){
      if (!tour) return; const t = tour, run = ++t.n; t.i = ((i % t.list.length) + t.list.length) % t.list.length; t.flying = true; tourBar();
      const p = t.list[t.i], note = $('r3Note');
      try {
        { const ok = (await r3Move(p)) !== 'fail';
          if (tour !== t || run !== t.n) return;
          if (!ok){ note.textContent = `Couldn’t load ${p.name}, skipping`; note.style.display = ''; setTimeout(() => { note.style.display = 'none'; }, 2500); return setTimeout(() => { if (tour === t && run === t.n) tourGo(t.i + 1); }, 1500); } }
      } catch { if (tour === t && run === t.n) setTimeout(() => tourGo(t.i + 1), 1500); return; }
      if (tour !== t || run !== t.n) return;
      t.flying = false; t.left = TOUR_STAY; t.stay = TOUR_STAY; tourBar();
    }
    function tourTick(){ tour.tick = setInterval(() => { const t = tour; if (!t) return;
      if (!$('r3Page').classList.contains('open')) return tourEnd();   // SkyView closed: tour over
      const bar = document.getElementById('r3TourBar');
      if (t.flying || t.paused || document.hidden) return;
      t.left -= .25; if (bar) bar.style.width = (100 * (1 - t.left / t.stay)) + '%';
      if (t.left <= 0) tourGo(t.i + 1); }, 250); }
    // take over at any time: dragging, zooming or tapping the view pauses the tour (Resume picks up where it left off)
    ['pointerdown', 'wheel'].forEach(ev => $('r3View').addEventListener(ev, () => { if (tour && !tour.paused && !tour.flying){ tour.paused = true; tourBar(); } }, { passive: true }));
    addEventListener('keydown', e => { if (tour && e.key === ' ' && $('r3Page').classList.contains('open') && !e.target.closest('input,button,a,select,textarea,[role=button],[role=slider]')){ e.preventDefault(); tour.paused = !tour.paused; tourBar(); } });   // Space on a button presses that button (it used to be swallowed during a tour)
    window.r3Ride = 'orbit';   // the plane / balloon / spaceship ride-alongs were removed (Dec 2026); SkyView orbits
    // live flights on or off (remembered)
    window.r3Planes = store.get('wx_planes', false);   // off until you turn them on
    const planesBtn = () => { const on = window.r3Planes !== false, b = $('r3PlanesBtn'); b.setAttribute('aria-pressed', String(on)); b.querySelector('em').textContent = on ? 'On' : 'Off'; };
    $('r3PlanesBtn').onclick = e => { e.stopPropagation(); window.r3Planes = window.r3Planes === false; store.set('wx_planes', window.r3Planes); planesBtn();
      const n = $('r3Note'); n.textContent = window.r3Planes ? 'Live flights on' : 'Live flights off'; n.style.display = ''; setTimeout(() => { n.style.display = 'none'; }, 1800); };
    planesBtn();
    window.r3Ring = false;   // the radar edge ring and its button were removed (Dec 2026)
    // pause the orbit (hold the view still to watch the planes and rain go by); tap again to carry on
    window.r3Hold = false;
    const holdBtn = () => { const b = $('r3HoldBtn'); b.classList.toggle('on', !!window.r3Hold); b.setAttribute('aria-label', window.r3Hold ? 'Carry on orbiting' : 'Pause the orbit');
      b.title = window.r3Hold ? 'Carry on orbiting' : 'Pause the orbit';   // an orbit arrow around the pause/play, so it isn't mistaken for the radar loop's pause at the top
      const ring = '<path d="M20.5 12a8.5 8.5 0 1 1-2.5-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M18.6 2.6l.1 4.2-4.2.1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';
      b.innerHTML = window.r3Hold ? `<svg viewBox="0 0 24 24" fill="#fff">${ring}<path d="M10 8.6v6.8l5.4-3.4z"/></svg>` : `<svg viewBox="0 0 24 24" fill="currentColor">${ring}<rect x="9.2" y="8.6" width="2.1" height="6.8" rx=".7"/><rect x="12.7" y="8.6" width="2.1" height="6.8" rx=".7"/></svg>`; };
    $('r3HoldBtn').onclick = e => { e.stopPropagation(); window.r3Hold = !window.r3Hold; holdBtn();
      const n = $('r3Note'); n.textContent = window.r3Hold ? 'Orbit paused · drag to look around' : 'Orbiting'; n.style.display = ''; setTimeout(() => { n.style.display = 'none'; }, 1800); };
    holdBtn();
    // Earth from space: the ISS, Tiangong and Hubble as they orbit, or a weather satellite's whole-planet view
    const SPACES = [['iss', '🛰️', 'ISS'], ['tiangong', '🛰️', 'Tiangong'], ['hubble', '🔭', 'Hubble'], ['himawari', '🌏', 'Himawari-9'], ['goesw', '🌎', 'GOES-West'], ['goese', '🌎', 'GOES-East']];
    if ($('r3SpaceBtn')) $('r3SpaceBtn').onclick = e => { e.stopPropagation(); const m = $('r3SpaceMenu'); if (!m.hidden){ m.hidden = true; return; }
      m.innerHTML = SPACES.map(([k, ic, nm]) => `<button data-sp="${k}"><span>${ic}</span>${nm}</button>`).join(''); m.hidden = false; };
    $('r3SpaceMenu').onclick = e => { const b = e.target.closest('[data-sp]'); if (!b) return; e.stopPropagation(); $('r3SpaceMenu').hidden = true; if (tour){ tour.paused = true; tourBar(); } window.Rain3D.space(b.dataset.sp); };
    document.addEventListener('pointerdown', e => { const m = $('r3SpaceMenu'); if (!m.hidden && !e.target.closest('#r3SpaceMenu,#r3SpaceBtn')) m.hidden = true; });
    // layers and viewing modes: modes are presets of the same engine (which layers show, flights on/off, orbit, controls)
    const LAYERS = [['rain', 'Rain (radar)'], ['clouds', 'Clouds'], ['temps', 'Temperatures'], ['labels', 'Other town names'], ['wind', 'Wind']];
    const MODES = { explore: ['🧭', 'Explore', { rain: true, clouds: true, labels: true, wind: false }, false],
      weather: ['🌦️', 'Weather', { rain: true, clouds: true, labels: true, wind: true }, false],
      aviation: ['✈️', 'Aviation', { rain: false, clouds: false, labels: true, wind: false }, true],
      storm: ['⛈️', 'Storm Watch', { rain: true, clouds: true, labels: false, wind: true }, false],
      cine: ['🎬', 'Cinematic', { rain: true, clouds: true, labels: false, wind: false }, null] };
    window.r3Layers = Object.assign({ rain: true, clouds: true, temps: true, labels: true, wind: true, roads: true, fog: true, lights: true, sats: true, pins: true }, store.get('wx_r3_layers', {}) || {});
    const layMenu = () => { const cur = store.get('wx_r3_mode', '');
      $('r3ModeList').innerHTML = Object.entries(MODES).map(([k, m]) => `<button data-md="${k}" class="${cur === k ? 'on' : ''}" aria-pressed="${cur === k}"><span>${m[0]}</span>${m[1]}</button>`).join(''); };
    const togPaint = () => document.querySelectorAll('.r3-tog[data-tg]').forEach(b => { const on = window.r3Layers[b.dataset.tg] !== false; b.setAttribute('aria-pressed', String(on)); b.querySelector('em').textContent = on ? 'On' : 'Off'; });
    const setLayer = (k, on) => { window.r3Layers[k] = on; store.set('wx_r3_layers', window.r3Layers); if (k === 'temps' && window.r3RedrawLabels) window.r3RedrawLabels(); togPaint(); };
    document.querySelectorAll('.r3-tog[data-tg]').forEach(b => { b.onclick = e => { e.stopPropagation(); const k = b.dataset.tg; setLayer(k, window.r3Layers[k] === false); store.set('wx_r3_mode', ''); layMenu(); }; });
    setTimeout(togPaint, 0);
    window.r3Snds = Object.assign({ wind: true, rain: true, nature: true, thunder: true, planes: true, travel: true }, store.get('wx_r3_snds', {}) || {});
    const sndPaint = () => document.querySelectorAll('.r3-tog[data-snd]').forEach(b => { const on = window.r3Snds[b.dataset.snd] !== false; b.setAttribute('aria-pressed', String(on)); b.querySelector('em').textContent = on ? 'On' : 'Off'; });
    document.querySelectorAll('.r3-tog[data-snd]').forEach(b => { b.onclick = e => { e.stopPropagation(); const k = b.dataset.snd; window.r3Snds[k] = window.r3Snds[k] === false; store.set('wx_r3_snds', window.r3Snds); sndPaint(); if (window.r3Amb) window.r3Amb.unlock(); }; });
    setTimeout(sndPaint, 0);
    window.r3Vol = +store.get('wx_r3_vol', 1) || 1;
    const volPaint = () => document.querySelectorAll('[data-vol]').forEach(x => { const on = +x.dataset.vol === window.r3Vol; x.classList.toggle('on', on); x.setAttribute('aria-pressed', String(on)); });
    document.querySelectorAll('[data-vol]').forEach(x => { x.onclick = e => { e.stopPropagation(); window.r3Vol = +x.dataset.vol; store.set('wx_r3_vol', window.r3Vol); volPaint(); if (window.r3Amb) window.r3Amb.unlock(); }; });
    setTimeout(volPaint, 0);
    window.r3Auto = store.get('wx_r3_auto', !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) !== false;   // reduced motion: no auto-rotate unless you turn it on
    window.r3Speed = +store.get('wx_r3_speed', 1) || 1;
    const rotPaint = () => { const b = $('r3AutoBtn'); b.setAttribute('aria-pressed', String(window.r3Auto)); b.querySelector('em').textContent = window.r3Auto ? 'On' : 'Off';
      document.querySelectorAll('[data-sp2]').forEach(x => { x.classList.toggle('on', +x.dataset.sp2 === window.r3Speed); x.setAttribute('aria-pressed', String(+x.dataset.sp2 === window.r3Speed)); x.disabled = !window.r3Auto; }); };
    $('r3AutoBtn').onclick = e => { e.stopPropagation(); window.r3Auto = !window.r3Auto; store.set('wx_r3_auto', window.r3Auto); if (window.r3Auto && window.r3Hold){ window.r3Hold = false; holdBtn(); } rotPaint(); };
    document.querySelectorAll('[data-sp2]').forEach(x => { x.onclick = e => { e.stopPropagation(); window.r3Speed = +x.dataset.sp2; store.set('wx_r3_speed', window.r3Speed); rotPaint(); }; });
    rotPaint();
    const cine = on => { page.classList.toggle('r3-cine', on); $('r3CineX').hidden = !on; if (on){ window.r3Hold = false; holdBtn(); } };
    $('r3LayBtn').onclick = e => { e.stopPropagation(); const m = $('r3LayMenu'); if (!m.hidden){ m.hidden = true; return; } layMenu(); m.hidden = false; };
    $('r3LayMenu').onclick = e => { e.stopPropagation();
      if (e.target.closest('#r3SetX')){ $('r3LayMenu').hidden = true; return; }
      if (!e.target.closest('[data-md]')) return;
      const md = e.target.closest('[data-md]'); if (!md) return; const k = md.dataset.md; $('r3LayMenu').hidden = true;
      if (k === 'space'){ $('r3SpaceBtn').click(); return; }
      const m = MODES[k]; Object.entries(m[2]).forEach(([lk, lv]) => setLayer(lk, lv)); store.set('wx_r3_mode', k);
      if (m[3] != null && !!window.r3Planes !== m[3]) $('r3PlanesBtn').click();
      cine(k === 'cine');
      const n = $('r3Note'); n.textContent = `${m[0]} ${m[1]}`; n.style.display = ''; setTimeout(() => { n.style.display = 'none'; }, 1600); };
    $('r3CineX').onclick = e => { e.stopPropagation(); cine(false); store.set('wx_r3_mode', ''); };
    document.addEventListener('pointerdown', e => { const m = $('r3LayMenu'); if (!m.hidden && !e.target.closest('#r3LayMenu,#r3LayBtn')) m.hidden = true; });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && page.classList.contains('r3-cine')) cine(false); });
    document.addEventListener('keydown', e => { const m = $('r3LayMenu'); if (e.key === 'Escape' && m && !m.hidden){ m.hidden = true; $('r3LayBtn').focus(); } });   // Escape closes Settings and puts you back on its button
    $('r3LayBtn').addEventListener('click', () => { const m = $('r3LayMenu'); if (!m.hidden){ const x = $('r3SetX'); if (x) x.focus(); } });   // opening Settings moves the keyboard into it
    // graphics mode: Auto / Battery saver / High, kept on this device (applies the next time the view opens)
    const GFX = { auto: ['Auto', 'Graphics: automatic'], battery: ['Saver', 'Battery saver: fewer pixels, 30 fps'], high: ['High', 'High: full sharpness'] };
    const gfxNow = () => { try { return localStorage.getItem('sv_gfx') || 'auto'; } catch { return 'auto'; } };
    const gfxPaint = () => { const b = $('r3Gfx'); if (b){ const g = GFX[gfxNow()] || GFX.auto; b.textContent = g[0]; b.title = g[1]; b.setAttribute('aria-label', g[1]); } };
    $('r3Gfx').onclick = e => { e.stopPropagation(); const k = Object.keys(GFX), nx = k[(k.indexOf(gfxNow()) + 1) % k.length]; try { localStorage.setItem('sv_gfx', nx); } catch {} gfxPaint();
      const n = $('r3Note'); n.textContent = GFX[nx][1] + ' · reopen SkyView to apply'; n.style.display = ''; setTimeout(() => { n.style.display = 'none'; }, 2600); };
    gfxPaint();
    if (H.closeLabel) $('r3Exit').textContent = H.closeLabel;
    // host option account: { label(): 'Sign in' | 'Signed in as …', open() } adds an Account button to Settings
    if (H.account){ const ab = $('r3Acct'); ab.hidden = false; const paint = () => { ab.textContent = H.account.label(); }; paint(); ab.onclick = e => { e.stopPropagation(); $('r3LayMenu').hidden = true; H.account.open(); };
      $('r3LayBtn').addEventListener('click', paint); }   // e.g. 'Back to the weather' in the Weather app
    window.r3OpenWeather = H.openWeather ? (p => { window.Rain3D && window.Rain3D.close(); H.openWeather(p); }) : null;
    Object.assign(window, { r3Find, r3FindClose });
    api.radarFor = radar3D; api.tourEnd = tourEnd;
    if (H.onMount) H.onMount(page);
  }
  // ---- TV (Android TV / Google TV): remote-control navigation; the engine also switches to its light TV graphics profile ----
  // How it works with a remote:
  //   on the 3D view:  ◀ ▶ turn, ▲ ▼ zoom (hold to keep going), OK = go to the buttons, Back = "press Back again to exit"
  //   on the buttons:  arrows move between them, OK presses, Back = back to the 3D view (closes any open panel first)
  // The SkyView360 Android app calls window.svTvBack() for the remote's Back key: true = handled here, false = leave the app.
  function tvSetup(){
    const css = document.createElement('style');
    css.textContent = `
      .sv-tv *{backdrop-filter:none!important;-webkit-backdrop-filter:none!important;transition-duration:0s!important}
      .sv-tv .icon-btn,.sv-tv .r3-laym,.sv-tv .r3-ridem,.sv-tv .r3-find,.sv-tv .r3-tour{background-color:rgba(10,16,38,.92)!important}
      .sv-tv :focus{outline:3px solid #5CC8FF!important;outline-offset:3px;box-shadow:0 0 0 6px rgba(92,200,255,.25)!important}
      .sv-tv #r3View canvas:focus{outline:none!important;box-shadow:none!important}
      #svTvHint{position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:9999;padding:10px 18px;border-radius:999px;background:rgba(7,12,34,.9);
        color:#fff;font:600 15px/1.3 system-ui,sans-serif;letter-spacing:.2px;white-space:nowrap;pointer-events:none;opacity:0;transition:opacity .3s!important}
      #svTvHint.show{opacity:1} #svTvHint b{color:#5CC8FF;font-weight:800}`;
    document.head.appendChild(css);
    const hint = document.createElement('div'); hint.id = 'svTvHint'; hint.setAttribute('role', 'status');
    const say = (html, ms = 5000) => { if (!hint.isConnected) document.body.appendChild(hint); hint.innerHTML = html; hint.classList.add('show'); clearTimeout(hint._t); hint._t = setTimeout(() => hint.classList.remove('show'), ms); };
    const MAP_HINT = '<b>◀ ▶</b> Turn &nbsp; <b>▲ ▼</b> Zoom &nbsp; <b>OK</b> Buttons &nbsp; <b>Back</b> Exit';
    const page = () => $('r3Page'), isOpen = () => !!(page() && page().classList.contains('open'));
    const canvas = () => { const v = $('r3View'); return v && v.querySelector('canvas'); };
    const shown = e => { if (!e || e.disabled || e.closest('[hidden]')) return false; const r = e.getBoundingClientRect(); if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return false;
      const s = getComputedStyle(e); return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > .05 && !e.closest('[style*="display:none"],[style*="display: none"]'); };
    // the panel the remote should stay inside: an open settings/space menu or search beats the rest of the screen
    const scope = () => { for (const id of ['r3LayMenu', 'r3SpaceMenu', 'r3Find']){ const m = $(id); if (m && shown(m)) return m; } return isOpen() ? page() : document.body; };
    const items = () => [...scope().querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"]), [role="button"]')].filter(e => e !== canvas() && shown(e));
    const onMap = () => { const a = document.activeElement, c = canvas(); return isOpen() && (!a || a === document.body || a === c || a === page()); };
    const toMap = () => { const c = canvas(); if (c){ c.focus({ preventScroll: true }); say(MAP_HINT); } };
    const toButtons = () => { const list = items(); if (!list.length) return; const top = list.slice().sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return (ra.top - rb.top) || (rb.left - ra.left); });
      top[0].focus({ preventScroll: true }); say('<b>Arrows</b> Move &nbsp; <b>OK</b> Select &nbsp; <b>Back</b> Return to the view', 4000); };
    // spatial navigation: the nearest control in the pressed direction (closest along the direction, penalising sideways drift)
    function move(dir){
      const cur = document.activeElement, list = items(); if (!list.length) return false;
      if (!cur || cur === document.body || !list.includes(cur)){ list[0].focus({ preventScroll: true }); return true; }
      const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2; let best = null, bs = Infinity;
      for (const e of list){ if (e === cur) continue; const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, dx = x - ax, dy = y - ay;
        const along = dir === 'ArrowRight' ? dx : dir === 'ArrowLeft' ? -dx : dir === 'ArrowDown' ? dy : -dy, side = dir === 'ArrowRight' || dir === 'ArrowLeft' ? Math.abs(dy) : Math.abs(dx);
        if (along <= 2) continue; const sc = along + side * 2.5; if (sc < bs){ bs = sc; best = e; } }
      if (best){ best.focus({ preventScroll: true }); best.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
      return true;
    }
    function closePanel(){
      const lay = $('r3LayMenu'), sp = $('r3SpaceMenu'), f = $('r3Find'), info = $('r3Info');
      if (lay && !lay.hidden){ lay.hidden = true; return true; }
      if (sp && !sp.hidden){ sp.hidden = true; return true; }
      if (f && shown(f) && window.r3FindClose){ window.r3FindClose(); return true; }
      if (info && !info.hidden){ const c = canvas(); if (c) c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; }
      if (page() && page().classList.contains('r3-cine')){ document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true; }
      return false;
    }
    let exitAt = 0;
    window.svTvBack = () => {
      if (isOpen() && closePanel()){ toMap(); return true; }
      if (isOpen() && !onMap()){ toMap(); return true; }
      if (Date.now() - exitAt < 2500) return false;   // second Back within a moment: leave the app
      exitAt = Date.now(); say('Press <b>Back</b> again to exit', 2500); return true;
    };
    document.addEventListener('keydown', e => {
      const k = e.key, t = e.target, typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
      if (onMap()){
        if (k === 'Enter' || k === ' ' || k === 'MediaPlayPause'){ e.preventDefault(); e.stopPropagation(); toButtons(); return; }   // OK: go to the buttons (not the engine's town card)
        if (/^Arrow/.test(k) && document.activeElement !== canvas()){ const c = canvas(); if (c){ c.focus({ preventScroll: true }); c.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); e.preventDefault(); } }
        return;   // arrows on the canvas: the engine turns and zooms
      }
      if (!/^Arrow/.test(k)) return;
      if (typing && (k === 'ArrowLeft' || k === 'ArrowRight')) return;   // moving the cursor in a search box
      if (move(k)){ e.preventDefault(); e.stopPropagation(); }
    }, true);
    // when SkyView opens (or a panel closes), give the remote to the 3D view
    const watch = () => { const p = page(); if (!p) return setTimeout(watch, 500);
      let was = false; new MutationObserver(() => { const on = isOpen(); if (on && !was) setTimeout(() => { if (onMap() || document.activeElement === document.body) toMap(); }, 600); was = on; }).observe(p, { attributes: true, attributeFilter: ['class'] }); };
    watch();
    document.addEventListener('focusout', () => setTimeout(() => { if (isOpen() && (!document.activeElement || document.activeElement === document.body)) toMap(); }, 50));
  }
  // open SkyView at a place: finds the best radar for it, loads the 3D engine, shows it
  async function open(place, bom){
    try { if (place && isFinite(place.lat)) { const m = store.get('wx_r3_seen', {}) || {}; m[(+place.lat).toFixed(2) + ',' + (+place.lon).toFixed(2)] = Date.now(); store.set('wx_r3_seen', m); } } catch {}
    // host option standaloneUrl: a small button that opens this place in the standalone SkyView360 app (Weather uses it)
    const so = $('r3Solo'); if (so && H && H.standaloneUrl){ so.hidden = false; so.href = `${H.standaloneUrl}?lat=${(+place.lat).toFixed(4)}&lon=${(+place.lon).toFixed(4)}&name=${encodeURIComponent((place.name || '').slice(0, 60))}`; }
    const b = bom || await api.radarFor(place.lat, place.lon);
    await loadEngine(); window.Rain3D.open(b, { lat: place.lat, lon: place.lon, name: place.name, sub: place.sub || '' });
  }
  const api = { version: VERSION, base: BASE, mount, open, loadEngine, radarFor: null, close: () => window.Rain3D && window.Rain3D.close(), tourEnd: () => {}, tv: TV };
  window.SkyView = api;
  if (TV) tvSetup();
})();
