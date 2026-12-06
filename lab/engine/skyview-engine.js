// 3D rain: turns the Bureau of Meteorology radar frames into falling rain over the map that you can fly through.
// Opened from the radar screen. Loads three.js on first use.
(function(){
  const LEVELS = ['#F5F5FF','#B4B4FF','#7878FF','#1414FF','#00D8C3','#009690','#006666','#FFFF00','#FFC800','#FF9600','#FF6400','#FF0000','#C80000','#780000','#280000']
    .map(h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
  const G = 128;            // grid cells across the radar picture (1 km cells at 128 km)
  // a tiling block of 3D noise for the clouds (billowing cells for the shape, finer cells for the wispy edges); made once
  let cloudNz = null;
  function cloudNoise3(){
    if (cloudNz) return cloudNz; const N = 32, d = new Uint8Array(N * N * N * 4), fr = v => v - Math.floor(v);
    const h3 = (x, y, z, s2) => fr(Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + s2 * 19.19) * 43758.5453);
    const wr = (i, P) => ((i % P) + P) % P;
    const vno = (x, y, z, P) => { const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = x - ix, fy = y - iy, fz = z - iz, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), sz = fz * fz * (3 - 2 * fz);
      const g = (a, b, c) => h3(wr(ix + a, P), wr(iy + b, P), wr(iz + c, P), 1), l = (a, b, u) => a + (b - a) * u;
      return l(l(l(g(0, 0, 0), g(1, 0, 0), sx), l(g(0, 1, 0), g(1, 1, 0), sx), sy), l(l(g(0, 0, 1), g(1, 0, 1), sx), l(g(0, 1, 1), g(1, 1, 1), sx), sy), sz); };
    const wor = (x, y, z, P) => { const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z); let m = 9;
      for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++){ const X = ix + a, Y = iy + b, Z = iz + c, wx = wr(X, P), wy = wr(Y, P), wz = wr(Z, P);
        const dx = X + h3(wx, wy, wz, 2) - x, dy = Y + h3(wx, wy, wz, 3) - y, dz = Z + h3(wx, wy, wz, 4) - z, q = dx * dx + dy * dy + dz * dz; if (q < m) m = q; }
      return Math.min(1, Math.sqrt(m)); };
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++){ const u = x / N, v = y / N, w = z / N, k = ((z * N + y) * N + x) * 4;
      const pf = (vno(u * 4, v * 4, w * 4, 4) * .55 + vno(u * 8, v * 8, w * 8, 8) * .3 + vno(u * 16, v * 16, w * 16, 16) * .15);
      const w1 = 1 - wor(u * 3, v * 3, w * 3, 3), w2 = 1 - wor(u * 6, v * 6, w * 6, 6), w3 = 1 - wor(u * 12, v * 12, w * 12, 12), wf = w1 * .62 + w2 * .26 + w3 * .12;
      const pw = Math.min(1, Math.max(0, (pf - (wf - 1)) / (2 - wf))), shape = Math.min(1, Math.max(0, (pw * .45 + wf * .75 - .18) * 1.15));
      const det = w2 * .55 + w3 * .3 + (1 - wor(u * 16, v * 16, w * 16, 16)) * .15;
      d[k] = Math.round(shape * 255); d[k + 1] = Math.round(det * 255); d[k + 3] = 255; }
    const t = new THREE.Data3DTexture(d, N, N, N); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
    return (cloudNz = t);
  }
  // forecasts: Open-Meteo first; if it fails (down, or the connection's free daily limit is used up) the same request goes through
  // the weather-forecast function (Open-Meteo from the server, then MET Norway). Same layout either way.
  // Open-Meteo's free allowance is per connection, and every place in a multi-place request counts. After it refuses (429),
  // skip it for an hour and use the backup function; and keep slow-changing answers (town highs, cloud grid) for a while.
  const omBlocked = () => { try { return +localStorage.getItem('sv_om_block') > Date.now(); } catch { return false; } };
  async function omFetch(url, opts){
    let r = null; if (!(/api\.open-meteo\.com/.test(url) && omBlocked())){ try { r = await fetch(url, opts); } catch {} }
    if (r && r.ok) return r;
    if (r && r.status === 429){ try { localStorage.setItem('sv_om_block', String(Date.now() + 3600e3)); } catch {} }
    try { const b = await fetch('https://nkkhbtrrytctpfwjenrz.supabase.co/functions/v1/weather-forecast?q=' + encodeURIComponent(url.split('?')[1] || ''), opts); if (b.ok) return b; } catch {}
    if (r) return r; throw new Error('forecast unavailable');
  }
  // today's high and low for a spot, remembered for a few hours: going back to a place (or passing the same towns again)
  // asks the forecast service for nothing. Every town in a request counts toward the free daily allowance.
  const tempMemo = (() => { const K = 'sv_temps'; let m = null;
    const load = () => { if (m) return m; try { m = JSON.parse(localStorage.getItem(K) || '{}') || {}; } catch { m = {}; } if (m.d !== new Date().toDateString()) m = { d: new Date().toDateString(), v: {} }; return m; };
    const key = (la, lo) => (+la).toFixed(2) + ',' + (+lo).toFixed(2);
    return { get(la, lo){ const e = load().v[key(la, lo)]; return e && Date.now() - e[2] < 3 * 3600e3 ? e : null; },
      put(la, lo, hi, lo2){ const M = load(); M.v[key(la, lo)] = [Math.round(hi * 10) / 10, Math.round(lo2 * 10) / 10, Date.now()]; },
      save(){ const M = load(), ks = Object.keys(M.v); if (ks.length > 1500) ks.sort((a, b) => M.v[a][2] - M.v[b][2]).slice(0, ks.length - 1200).forEach(k => delete M.v[k]); try { localStorage.setItem(K, JSON.stringify(M)); } catch {} } }; })();
  async function omJSON(url, ttl){   // omFetch + a small cache in localStorage (keys "svc:…", oldest dropped first)
    const key = url + '|' + new Date().toDateString(), k = 'svc:' + [...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);   // per day, so yesterday's highs never show
    try { const c = JSON.parse(localStorage.getItem(k) || 'null'); if (c && c.u === key && Date.now() - c.t < ttl) return c.j; } catch {}
    const r = await omFetch(url); if (!r.ok) throw new Error('forecast ' + r.status);
    const j = await r.json();
    try { const ks = Object.keys(localStorage).filter(x => x.startsWith('svc:')); if (ks.length > 40) ks.slice(0, ks.length - 30).forEach(x => localStorage.removeItem(x));
      localStorage.setItem(k, JSON.stringify({ u: key, t: Date.now(), j })); } catch {}
    return j;
  }
  const TOP = 8;            // cloud base height in scene units (heights are stretched so rain is easy to see)
  let THREE = null, st = null;

  function level(r, g, b){
    if (Math.max(r, g, b) - Math.min(r, g, b) < 6) return 0;   // black, grey or white: the picture's text, marks and range lines, never rain (black used to read as the heaviest rain)
    let best = 0, bd = 1e9;
    for (let i = 0; i < LEVELS.length; i++){ const [R, G2, B] = LEVELS[i], d = (r - R) ** 2 + (g - G2) ** 2 + (b - B) ** 2; if (d < bd){ bd = d; best = i; } }
    return bd < 3000 ? best + 1 : 0;
  }
  // RainViewer (used outside Australia): its Universal Blue colours mapped back to dBZ, then to the same 15 rain levels as BoM
  const RV = '15:88ddee 16:6cd1eb 17:51c5e8 18:36bae5 19:1baee2 20:00a3e0 21:009ad5 22:0091ca 23:0088bf 24:007fb4 25:0077aa 26:0070a3 27:00699c 28:006295 29:005b8e 30:005588 31:005180 32:004e78 33:004a70 34:004768 35:ffee00 36:ffe000 37:ffd200 38:ffc500 39:ffb700 40:ffaa00 41:ff9f00 42:ff9500 43:ff8b00 44:ff8100 45:ff4400 46:f23600 47:e62800 48:d91b00 49:cd0d00 50:c10000 51:a80000 52:8f0000 53:760000 54:5d0000 55:ffaaff 58:ff8bff 61:ff6cff 64:ff4eff 65:ffffff'
    .split(' ').map(t => { const [d, h] = t.split(':'); return [+d, parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; });
  const DBZ = [11.8, 18.2, 25.8, 29.3, 32.7, 35.4, 39, 41.8, 43.8, 47.7, 50.2, 53.5, 56.3, 59.8, 63.9];
  function rvLevel(r, g, b){
    let best = 0, bd = 1e9; for (const [d, R, G2, B] of RV){ const e = (r - R) ** 2 + (g - G2) ** 2 + (b - B) ** 2; if (e < bd){ bd = e; best = d; } }
    if (bd > 4000) return 0; let l = 0; while (l < DBZ.length && best >= DBZ[l]) l++; return l;
  }
  async function rvGrid(bom, f){
    const S = 512, c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d', { willReadFrequently: true });
    const [[s, w], [n, e]] = bom.bounds, z = 7, tx = lon => (lon + 180) / 360 * 2 ** z, ty = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
    const x0 = tx(w), x1 = tx(e), y0 = ty(n), y1 = ty(s), jobs = []; x.imageSmoothingEnabled = false;
    for (let X = Math.floor(x0); X <= Math.floor(x1); X++) for (let Y = Math.floor(y0); Y <= Math.floor(y1); Y++) jobs.push((async () => {
      try { const bmp = await createImageBitmap(await (await fetch(`${bom.rv}${f.name}/256/${z}/${wrapX(X, z)}/${Y}/2/0_0.png`)).blob());
        x.drawImage(bmp, (X - x0) / (x1 - x0) * S, (Y - y0) / (y1 - y0) * S, S / (x1 - x0) + 1, S / (y1 - y0) + 1); } catch {}
    })());
    await Promise.all(jobs);
    const d = x.getImageData(0, 0, S, S).data, g = new Uint8Array(G * G), k = S / G;
    const rowY = gy => (ty(n - (n - s) * gy / G) - y0) / (y1 - y0) * S;   // Mercator tiles → even latitude rows, same as the map
    for (let gy = 0; gy < G; gy++){ const ya = Math.floor(rowY(gy)), yb = Math.min(S, Math.max(ya + 1, Math.ceil(rowY(gy + 1)))); for (let gx = 0; gx < G; gx++){ let m = 0;
      for (let yy = ya; yy < yb; yy += 2) for (let xx = 0; xx < k; xx += 2){ const i = (yy * S + gx * k + xx) * 4; if (d[i + 3] < 200) continue; const l = rvLevel(d[i], d[i + 1], d[i + 2]); if (l > m) m = l; }
      g[gy * G + gx] = m; } }
    return g;
  }
  // map tiles wrap round the world: past 180° east (Fiji, Tonga, NZ's Chathams) the next tile is the far west one
  const wrapX = (X, z) => { const n = 2 ** z; return ((X % n) + n) % n; };
  async function frameGrid(url){
    const r = await fetch(url); if (!r.ok) throw new Error('radar ' + r.status); const blob = await r.blob();
    const bmp = await createImageBitmap(blob);
    const c = document.createElement('canvas'); c.width = c.height = 512;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0, 512, 512);
    const d = x.getImageData(0, 0, 512, 512).data, g = new Uint8Array(G * G), k = 512 / G;
    c.width = c.height = 0; try { bmp.close(); } catch {}   // the numbers are copied out: give the picture's memory back now (ten of these per map)
    for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++){
      let m = 0;   // strongest rain inside the cell
      for (let yy = 0; yy < k; yy += 2) for (let xx = 0; xx < k; xx += 2){
        const i = ((gy * k + yy) * 512 + gx * k + xx) * 4; if (d[i + 3] < 128) continue;
        const l = level(d[i], d[i + 1], d[i + 2]); if (l > m) m = l;
      }
      g[gy * G + gx] = m;
    }
    return g;
  }
  // ground: OpenStreetMap tiles stitched under the radar area, darkened so the rain stands out
  // ---- minimal Mapbox Vector Tile reader (OpenFreeMap / OpenMapTiles schema) ----
  let vtURL = null;
  const vtCache = new Map();
  function vtile(z, X, Y){ const k = z + '/' + X + '/' + Y; if (!vtCache.has(k)){ vtCache.set(k, vtile0(z, X, Y)); if (vtCache.size > 400) vtCache.delete(vtCache.keys().next().value); } return vtCache.get(k); }
  async function vtile0(z, X, Y){
    try {
      if (!vtURL) vtURL = fetch('https://tiles.openfreemap.org/planet').then(r => r.json()).then(j => j.tiles[0]);
      const u = (await vtURL).replace('{z}', z).replace('{x}', wrapX(X, z)).replace('{y}', Y), ac = new AbortController(), tm = setTimeout(() => ac.abort(), 12000);
      const buf = new Uint8Array(await (await fetch(u, { signal: ac.signal })).arrayBuffer()); clearTimeout(tm); return readRoads(buf);
    } catch { return null; }
  }
  function readRoads(b){
    let p = 0; const vint = () => { let r = 0, sh = 0, c; do { c = b[p++]; r += (c & 127) * 2 ** sh; sh += 7; } while (c & 128); return r; };
    const skip = t => { if (t === 0) vint(); else if (t === 1) p += 8; else if (t === 2) p += vint(); else if (t === 5) p += 4; };
    const str = (e) => new TextDecoder().decode(b.subarray(p, e));
    const out = []; out.places = [];
    while (p < b.length){ const k = vint(), f = k >> 3, t = k & 7;
      if (f !== 3 || t !== 2){ skip(t); continue; }
      const le = vint() + p; let name = '', ext = 4096; const keys = [], vals = [], feats = [];
      while (p < le){ const k2 = vint(), f2 = k2 >> 3, t2 = k2 & 7;
        if (f2 === 1){ const l = vint(); name = str(p + l); p += l; }
        else if (f2 === 3){ const l = vint(); keys.push(str(p + l)); p += l; }
        else if (f2 === 4){ const ve = vint() + p; let v = null; while (p < ve){ const k3 = vint(); if ((k3 >> 3) === 1){ const l = vint(); v = str(p + l); p += l; } else skip(k3 & 7); } vals.push(v); }
        else if (f2 === 5) ext = vint();
        else if (f2 === 2 && t2 === 2){ const l = vint(); feats.push([p, p + l]); p += l; }
        else skip(t2);
      }
      if (name !== 'transportation' && name !== 'place') continue; const isPlace = name === 'place';
      const save = p;
      for (const [fs, fe] of feats){ p = fs; let tags = [], geo = [];
        while (p < fe){ const k3 = vint(), f3 = k3 >> 3, t3 = k3 & 7;
          if ((f3 === 2 || f3 === 4) && t3 === 2){ const e = vint() + p, a = []; while (p < e) a.push(vint()); if (f3 === 2) tags = a; else geo = a; }
          else skip(t3); }
        let cls = null, nm = null; for (let i = 0; i < tags.length; i += 2){ const kk = keys[tags[i]]; if (kk === 'class') cls = vals[tags[i + 1]]; else if (kk === 'name:en' || (kk === 'name' && !nm)) nm = vals[tags[i + 1]] || nm; }
        if (isPlace){ if (!nm || !/^(city|town|village|hamlet)$/.test(cls) || geo.length < 3) continue;
          const zz = (v) => (v >>> 1) ^ -(v & 1); out.places.push({ name: nm, kind: cls === 'hamlet' ? 'village' : cls, u: zz(geo[1]) / ext, v: zz(geo[2]) / ext }); continue; }
        if (!RD[cls]) continue;
        const lines = []; let cx = 0, cy = 0, i = 0, cur = null;
        while (i < geo.length){ const c = geo[i++], id = c & 7, n = c >> 3;
          for (let j = 0; j < n && id !== 7; j++){ const dx = geo[i++], dy = geo[i++]; cx += (dx >>> 1) ^ -(dx & 1); cy += (dy >>> 1) ^ -(dy & 1);
            if (id === 1){ cur = [[cx / ext, cy / ext]]; lines.push(cur); } else if (cur) cur.push([cx / ext, cy / ext]); } }
        out.push({ cls, lines });
      }
      p = save;
    }
    return out;
  }
  const RD = { motorway: [3.2, '#FFD27A'], trunk: [2.8, '#FFD27A'], primary: [2.2, '#F4E6C8'], secondary: [1.6, '#E8E1D2'], tertiary: [1.2, '#D9D4CA'], minor: [.8, '#CFCAC0'] };
  function drawRoads(x, feats, at, pass, tpx, rw = 1){
    const sc = Math.max(.7, Math.min(1.6, tpx / 256));
    for (const f of feats){ const [w, col] = RD[f.cls];
      x.strokeStyle = pass ? col : 'rgba(0,0,0,.45)'; x.globalAlpha = pass ? .85 : 1; x.lineWidth = (pass ? w : w + 1.6) * sc * rw;
      x.beginPath(); for (const l of f.lines){ l.forEach(([u, v], k) => { const px = at[0] + u * (at[2] - 1), py = at[1] + v * (at[3] - 1); k ? x.lineTo(px, py) : x.moveTo(px, py); }); } x.stroke(); }
    x.globalAlpha = 1;
  }
  // average colour of the inner map vs the same area on the wider map; scale the wider map's colours to match
  function matchTone(inner, outer, ratio = 3){
    const avg = (c, x0, y0, w, h) => { const sm = document.createElement('canvas'); sm.width = sm.height = 32; const q = sm.getContext('2d', { willReadFrequently: true }); q.drawImage(c, x0, y0, w, h, 0, 0, 32, 32);
      const d = q.getImageData(0, 0, 32, 32).data, m = [0, 0, 0]; let n = 0; for (let i = 0; i < d.length; i += 4){ const px = (i / 4) % 32 - 15.5, py = Math.floor(i / 128) - 15.5; if (px * px + py * py > 225) continue; m[0] += d[i]; m[1] += d[i + 1]; m[2] += d[i + 2]; n++; }
      return m.map(v => v / Math.max(1, n)); };
    const S = outer.width, a = avg(inner, 0, 0, inner.width, inner.height), b = avg(outer, S * (ratio - 1) / 2 / ratio, S * (ratio - 1) / 2 / ratio, S / ratio, S / ratio);
    const k = a.map((v, i) => Math.max(.6, Math.min(1.7, (v + 2) / (b[i] + 2)))); if (k.every(v => Math.abs(v - 1) < .03)) return;
    const x = outer.getContext('2d', { willReadFrequently: true }), im = x.getImageData(0, 0, S, S), d = im.data;
    for (let i = 0; i < d.length; i += 4){ d[i] = Math.min(255, d[i] * k[0]); d[i + 1] = Math.min(255, d[i + 1] * k[1]); d[i + 2] = Math.min(255, d[i + 2] * k[2]); }
    x.putImageData(im, 0, 0);
  }
  // Esri's "Map data not yet available" tile: flat light grey with a little text
  function blankTile(im){ try { const c = document.createElement('canvas'); c.width = c.height = 24; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, 24, 24); const d = x.getImageData(0, 0, 24, 24).data;
      let m = 0, m2 = 0, sat = 0; const n = d.length / 4; for (let i = 0; i < d.length; i += 4){ const v = (d[i] + d[i + 1] + d[i + 2]) / 3; m += v; m2 += v * v; sat += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); }
      m /= n; const sd = Math.sqrt(Math.max(0, m2 / n - m * m)); return m > 180 && sd < 22 && sat / n < 10; } catch { return false; } }
  async function groundTexture(b, km, ring, aerial, S = 2048, split = false, rw = 1){
    const roadJobs = [];
    const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d');
    if (aerial !== 'photo'){ x.fillStyle = '#1B2430'; x.fillRect(0, 0, S, S); }
    const [[s, w], [n, e]] = b, z = km >= 2048 ? 6 : km >= 1024 ? 7 : km >= 512 ? 8 : km >= 256 ? 9 : km >= 10 ? 10 : km >= 4 ? 14 : km >= 1.5 ? 15 : km >= .7 ? 16 : km >= .35 ? 17 : 18;
    const tx = lon => (lon + 180) / 360 * 2 ** z, ty = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
    const x0 = tx(w), x1 = tx(e), y0 = ty(n), y1 = ty(s), jobs = [];
    for (let X = Math.floor(x0); X <= Math.floor(x1); X++) for (let Y = Math.floor(y0); Y <= Math.floor(y1); Y++) jobs.push(new Promise(ok => {
      const at = [(X - x0) / (x1 - x0) * S, (Y - y0) / (y1 - y0) * S, S / (x1 - x0) + 1, S / (y1 - y0) + 1];
      const get = src => new Promise(r2 => { const im = new Image(); im.crossOrigin = 'anonymous'; const tm = setTimeout(() => { im.src = ''; r2(null); }, 12000); im.onload = () => { clearTimeout(tm); r2(im); }; im.onerror = () => { clearTimeout(tm); r2(null); }; im.src = src; });
      (async () => {
        // aerial photos everywhere (Esri World Imagery) with major roads on top; the plain map if a photo is missing
        let air = aerial !== false ? await get(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${Y}/${wrapX(X, z)}`) : null; if (air && blankTile(air)) air = null;   // "no imagery here" placeholder (open sea close up): not a photo
        let par = null;
        if (!air && aerial !== false && z > 2){ par = await get(`https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z - 1}/${Y >> 1}/${wrapX(X >> 1, z - 1)}`); if (par && blankTile(par)) par = null; }   // missing photo: the one a zoom level out, before the plain map
        if (air || par){ if (air) x.drawImage(air, ...at); else x.drawImage(par, (X & 1) * 128, (Y & 1) * 128, 128, 128, ...at); if (z >= 7 && aerial !== 'photo') roadJobs.push({ X, Y, at }); }
        else if (aerial !== 'photo'){ const im = await get(`https://tile.openstreetmap.org/${z}/${wrapX(X, z)}/${Y}.png`); if (im) try { x.drawImage(im, ...at); } catch {} }   // a close-up with no photo stays see-through (it showed as white discs over the sea)
        ok();
      })();
    }));
    await Promise.all(jobs);
    // our own road layer, drawn from OpenStreetMap vector data: no numbers, no shields, no labels
    // split: roads go on their own transparent layer, so SkyView can fade them out as you get close (baked in, they turned into wide white "rivers")
    let rc = null; if (split){ rc = document.createElement('canvas'); rc.width = rc.height = S; }
    if (roadJobs.length){ const tiles = await Promise.all(roadJobs.map(j => vtile(z, j.X, j.Y))); const rx = rc ? rc.getContext('2d') : x; rx.lineCap = rx.lineJoin = 'round';
      for (const pass of [0, 1]) roadJobs.forEach((j, i) => { if (tiles[i]) drawRoads(rx, tiles[i], j.at, pass, S / (x1 - x0), rw); }); }
    { // map tiles are Mercator (stretched toward the poles); the radar, the towns and the ground grid are even steps of latitude,
      // so re-space the rows to match, or places sit kilometres off (towns in the sea)
      const c2 = document.createElement('canvas'); c2.width = c2.height = S; const x2 = c2.getContext('2d'), N = 256;
      for (let i = 0; i < N; i++){ const a = (ty(n - (n - s) * i / N) - y0) / (y1 - y0) * S, b2 = (ty(n - (n - s) * (i + 1) / N) - y0) / (y1 - y0) * S;
        x2.drawImage(c, 0, a, S, Math.max(.5, b2 - a), 0, i * S / N, S, S / N + .6); }
      x.clearRect(0, 0, S, S); x.drawImage(c2, 0, 0);
      if (rc){ x2.clearRect(0, 0, S, S); for (let i = 0; i < N; i++){ const a = (ty(n - (n - s) * i / N) - y0) / (y1 - y0) * S, b2 = (ty(n - (n - s) * (i + 1) / N) - y0) / (y1 - y0) * S;
        x2.drawImage(rc, 0, a, S, Math.max(.5, b2 - a), 0, i * S / N, S, S / N + .6); } const rx = rc.getContext('2d'); rx.clearRect(0, 0, S, S); rx.drawImage(c2, 0, 0); }
      c2.width = c2.height = 0; }   // free the spare canvas straight away (iPhones count canvas memory tightly)
    if (aerial === 'photo'){
      // close-up photo: soft round edge so it melts into the ground around it
      const g = x.createRadialGradient(S / 2, S / 2, S * .3, S / 2, S / 2, S * .5); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      x.globalCompositeOperation = 'destination-in'; x.fillStyle = g; x.fillRect(0, 0, S, S); x.globalCompositeOperation = 'source-over';
      return c;
    }
    x.fillStyle = 'rgba(10,16,28,.12)'; x.fillRect(0, 0, S, S);
    if (ring){ x.fillStyle = 'rgba(6,10,20,.45)'; x.beginPath(); x.rect(0, 0, S, S); x.arc(S / 2, S / 2, S * ring, 0, Math.PI * 2); x.fill('evenodd'); }
    if (rc) c.roads = rc;
    return c;
  }

  // hills: open elevation tiles (Terrarium encoding) sampled onto the same grid, in metres
  async function elevGrid(b, km){
    const out = new Float32Array(G * G);
    try {
      const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d', { willReadFrequently: true });
      const [[s, w], [n, e]] = b, z = km >= 512 ? 7 : km >= 256 ? 8 : 9;
      const tx = lon => (lon + 180) / 360 * 2 ** z, ty = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
      const x0 = tx(w), x1 = tx(e), y0 = ty(n), y1 = ty(s), jobs = [];
      x.imageSmoothingEnabled = false;
      for (let X = Math.floor(x0); X <= Math.floor(x1); X++) for (let Y = Math.floor(y0); Y <= Math.floor(y1); Y++) jobs.push(new Promise(ok => {
        const im = new Image(); im.crossOrigin = 'anonymous';
        im.onload = () => { try { x.drawImage(im, (X - x0) / (x1 - x0) * 256, (Y - y0) / (y1 - y0) * 256, 256 / (x1 - x0) + 1, 256 / (y1 - y0) + 1); } catch {} ok(); };
        im.onerror = ok; im.src = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${wrapX(X, z)}/${Y}.png`;
      }));
      await Promise.all(jobs);
      const d = x.getImageData(0, 0, 256, 256).data;
      for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++){
        const sy = Math.min(255, Math.max(0, Math.round((ty(n - (n - s) * (gy + .5) / G) - y0) / (y1 - y0) * 256)));   // same latitude spacing as the map
        const i = (sy * 256 + Math.min(255, Math.round((gx + .5) / G * 256))) * 4; if (!d[i + 3]) continue;
        out[gy * G + gx] = Math.max(0, d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768);
      }
    } catch {}
    return out;
  }
  // OpenStreetMap lookups: the main server rate-limits busy users, so try the mirrors in turn
  const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
  async function overpass(q){
    for (const u of OVERPASS){
      try { const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 25000); const r = await fetch(u + '?data=' + encodeURIComponent(q), { signal: ac.signal }); if (!r.ok){ clearTimeout(tm); continue; } const j = await r.json(); clearTimeout(tm); if (j && j.elements) return j; } catch {}
    }
    return null;
  }
  // towns and cities inside the radar area; kept on the phone for a week once loaded (towns don't move)
  // town names from the same OpenStreetMap vector tiles as the roads (fast and reliable); Overpass only as a fallback
  async function tilePlaces(b, km){
    const [[s, w], [n, e]] = b, z = km >= 512 ? 8 : km >= 256 ? 9 : 10;
    const tx = lon => (lon + 180) / 360 * 2 ** z, ty = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
    const jobs = []; for (let X = Math.floor(tx(w)); X <= Math.floor(tx(e)); X++) for (let Y = Math.floor(ty(n)); Y <= Math.floor(ty(s)); Y++) jobs.push(vtile(z, X, Y).then(t => (t && t.places || []).map(p => {
      const lon = (X + p.u) / 2 ** z * 360 - 180, lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (Y + p.v) / 2 ** z))) * 180 / Math.PI;
      return { name: p.name, lat: +lat.toFixed(4), lon: +lon.toFixed(4), kind: p.kind, pop: p.kind === 'city' ? 60000 : 0 }; })));
    const seen = new Set(); return (await Promise.all(jobs)).flat().filter(p => { const k = p.name + Math.round(p.lat * 20) + Math.round(p.lon * 20); if (seen.has(k)) return false; seen.add(k); return true; });
  }
  async function towns(b, id, km){
    try { const t = await tilePlaces(b, km); if (t.length) return t; } catch {}
    const key = 'wx_r3_towns_' + id;
    try { const c = JSON.parse(localStorage.getItem(key) || 'null'); if (c && c.list.length && Date.now() - c.t < 7 * 864e5) return c.list; } catch {}
    const [[s, w], [n, e]] = b, j = await overpass(`[out:json][timeout:25];node[place~"^(city|town|village)$"](${s},${w},${n},${e});out;`);
    const list = ((j && j.elements) || []).filter(t => t.tags && t.tags.name).map(t => ({ name: t.tags.name, lat: +t.lat.toFixed(4), lon: +t.lon.toFixed(4), kind: t.tags.place, pop: +(t.tags.population || 0) }));
    if (list.length) try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), list })); } catch {}
    return list;
  }
  // hand a closed 3D scene's memory back straight away. Phones (iPhones most of all) close the whole app when old maps pile up
  // waiting for the browser to tidy them, which is what happened on long trips across many maps
  function freeScene(scene){
    try { const keep = new Set(); cache.forEach(d => { for (const cv of [d.tex, d.outerTex]) if (cv){ keep.add(cv); if (cv.roads) keep.add(cv.roads); } });   // a map still in the cache can be reopened: leave its pictures alone
      const seen = new Set();
      const freeTex = t => { if (!t || !t.isTexture || t === cloudNz || seen.has(t)) return; seen.add(t); const im = t.image; t.dispose();
        if (im && im.getContext && !keep.has(im)){ im.width = 0; im.height = 0; } };
      scene.traverse(o => { if (o.geometry) o.geometry.dispose();
        for (const m of (Array.isArray(o.material) ? o.material : o.material ? [o.material] : [])){
          for (const k in m) freeTex(m[k]);
          if (m.uniforms) for (const k in m.uniforms) freeTex(m.uniforms[k] && m.uniforms[k].value);
          m.dispose(); } });
      freeTex(scene.background); scene.clear(); } catch {}
  }
  // a map dropped from the cache gives its big ground pictures back at once, unless the map on screen is still showing them
  function cacheDrop(k){ const d = cache.get(k); cache.delete(k); if (!d) return;
    for (const cv of [d.tex, d.outerTex]) if (cv && !(st && st.ground === d.tex)){ if (cv.roads){ cv.roads.width = 0; cv.roads.height = 0; } cv.width = 0; cv.height = 0; } }
  const cache = new Map();   // key includes v3 so older cached maps without the dimming aren't reused
  function progress(pct, step){
    const bar = document.getElementById('r3Bar'), p = document.getElementById('r3Pct'), st2 = document.getElementById('r3Step');
    if (bar) bar.style.width = Math.round(pct) + '%'; if (p) p.textContent = Math.round(pct) + '%'; if (st2 && step) st2.textContent = step;
  }
  // fetch and prepare everything a radar map needs (radar pictures, aerial photos, hills); kept in a small cache
  async function loadMap(bom, frames, base, key, bump, fail, gotN){
    const threeP = THREE ? Promise.resolve() : import('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js').then(m => { THREE = m; });
    const [ , grids, tex, outerTex, elev] = await Promise.all([
      threeP.then(() => bump(15, '3D engine'), () => fail('3D view couldn’t load. Check your connection.')),
      // each picture gets 3 tries (phones dropping between wifi and mobile data); a few missing ones are filled from the picture next to them
      Promise.all(frames.map(f => { const one = () => bom.rv ? rvGrid(bom, f) : frameGrid(base + f.name + '&v=2');
          const tryIt = n => one().catch(er => n > 0 ? new Promise(r => setTimeout(r, 1200)).then(() => tryIt(n - 1)) : null);
          return tryIt(2).then(g => { const k2 = gotN(); bump(50 / frames.length, k2 === frames.length ? 'radar' : null); return g; }); }))
        .then(gs => { const ok = gs.filter(Boolean).length; if (ok < Math.max(1, Math.ceil(gs.length / 2))) throw 0;
          for (let i = 0; i < gs.length; i++) if (!gs[i]){ let j = 1; while (!gs[i - j] && !gs[i + j]) j++; gs[i] = gs[i - j] || gs[i + j]; } return gs; })
        .catch(() => fail('Radar pictures didn’t load. Try again in a minute.')),
      groundTexture(bom.bounds, bom.km, 0, true, 2048, true).then(t => { bump(14, 'aerial photos'); return t; }),
      (() => { const [[s0, w0], [n0, e0]] = bom.bounds, dl = n0 - s0, dw = e0 - w0; return groundTexture([[s0 - dl, w0 - dw], [n0 + dl, e0 + dw]], bom.km * 4, 0, true, 1024, true, .5); })().then(t => { bump(6); return t; }),
      elevGrid(bom.bounds, bom.km).then(e => { bump(15, 'hills'); return e; }),
    ]);
    // BoM pictures: the radar only sees inside its range circle. Anything outside it is the picture's caption and edge marks,
    // which otherwise show as a straight bar of cloud and rain along the edge
    // RainViewer: its pictures are square, so rain and drizzle used to stop in a straight-edged square; thin it away in a soft, ragged circle instead
    if (bom.rv){ const h = G / 2, hs = (a2, b2) => { const v = Math.sin(a2 * 12.9898 + b2 * 78.233) * 43758.5453; return v - Math.floor(v); };
      for (let y = 0; y < G; y++) for (let x = 0; x < G; x++){ const r = Math.hypot(x + .5 - h, y + .5 - h) / h + (hs(x >> 2, y >> 2) - .5) * .14, t = Math.min(1, Math.max(0, (.97 - r) / .27)), k = t * t * (3 - 2 * t);
        if (k < 1) for (const g of grids) g[y * G + x] = Math.round(g[y * G + x] * k); } }
    if (!bom.rv){ const h = G / 2, r2 = (h * .985) ** 2; for (const g of grids) for (let y = 0; y < G; y++) for (let x = 0; x < G; x++){ const dx = x + .5 - h, dy = y + .5 - h; if (dx * dx + dy * dy > r2 || y < 2 || y >= G - 2) g[y * G + x] = 0; } }
    try { matchTone(tex, outerTex); } catch {}   // the wider map's photos come from a different zoom level: match its colours to the radar area so it reads as one map
    const data = { grids, tex, outerTex, elev, places: null };
    cache.set(key, data); while (cache.size > 1) cacheDrop(cache.keys().next().value);   // phones run short of memory, keep only recent maps
    return data;
  }
  async function open(bom, here, blend){
    setTimeout(() => { try { loadSats(); } catch {} }, 4000);   // get satellite data ready for any globe flight
    const page = document.getElementById('r3Page'); page.classList.add('open');
    const msg = document.getElementById('r3Msg'); document.getElementById('r3Err').textContent = '';
    // blend: the new map is built on top of the one you're looking at and faded in over it, same view, no black gap
    const prev = blend && st ? st : null, prevOrb = prev && prev.orbState ? prev.orbState() : null;
    if (!prev){ msg.style.display = ''; close(true); } else { const p2 = document.getElementById('r3Pop'); if (p2) p2.hidden = true; }
    const frames = bom.frames.slice(-10), base = bom.base + '/functions/v1/weather-radar?img=', key = 'v6' + bom.id + frames[frames.length - 1].name;
    let done = 0, got = 0; const left = new Set(['3D engine', 'radar', 'aerial photos', 'hills']);
    const label = () => left.size ? 'Loading ' + [...left].map(k => k === 'radar' ? `radar pictures ${got}/${frames.length}` : k).join(', ') : 'Almost there…';
    const bump = (w, k) => { done += w; if (k) left.delete(k); progress(Math.min(99, done), label()); };
    progress(0, label());
    let data = cache.get(key);
    if (!data){
      const fail = t => { document.getElementById('r3Err').textContent = t; throw new Error(t); };
      try { data = await loadMap(bom, frames, base, key, bump, fail, () => { got++; return got; }); } catch { return; }
    }
    if (!page.classList.contains('open')) return;
    if (prev && st !== prev) return;   // something else replaced the map meanwhile
    progress(100, 'Ready');
    if (prev){ try { build(bom, here, frames, data.grids, data.tex, data.elev, data.outerTex); } catch (err){ st = prev; r3Report(err); return; }
      const cv = st.el; cv.style.position = 'absolute'; cv.style.inset = '0'; cv.style.opacity = '0'; cv.style.transition = 'opacity .9s ease';
      if (prevOrb) st.setOrb(prevOrb);
      requestAnimationFrame(() => requestAnimationFrame(() => { cv.style.opacity = '1'; }));
      setTimeout(() => { try { prev.liveOff && prev.liveOff(); prev.stop(); } catch {} }, 1000);
    } else build(bom, here, frames, data.grids, data.tex, data.elev, data.outerTex);
    msg.style.display = 'none';
    // towns arrive whenever they're ready, without holding up the view
    if (data.places) st && st.addPlaces(data.places);
    else towns(bom.bounds, bom.id, bom.km).then(pl => { if (pl.length) data.places = pl; if (st) st.addPlaces(pl); });
  }

  // best match of picture B against picture A, in cells: how far the rain moved between them
  function matchShift(A, B){ let best = -1, bx = 0, by = 0;
    for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++){ let sum = 0;
      for (let y = 8; y < G - 8; y += 2) for (let x = 8; x < G - 8; x += 2){ const a = A[y * G + x]; if (a) sum += a * B[(y + dy) * G + x + dx]; }
      if (sum > best){ best = sum; bx = dx; by = dy; } }
    return [bx, by]; }
  const MMH = [0, .2, .5, 1.5, 2.5, 4, 6, 10, 15, 20, 35, 50, 80, 120, 200, 360];   // BoM rain levels in mm/h
  function build(bom, here, frames, grids, groundCanvas, elev, outerCanvas){
    // ---- forecast: carry the latest rain on along its recent track for about the next hour, easing off as it goes
    grids = grids.slice(); frames = frames.slice();
    const nowIdx = frames.length - 1; let mx = 0, my = 0, nm = 0;
    for (let k = Math.max(0, nowIdx - 3); k < nowIdx; k++){ const [a, b] = matchShift(grids[k], grids[k + 1]); mx += a; my += b; nm++; }
    if (nm){ mx /= nm; my /= nm; }
    const dtF = nowIdx ? Math.max(120, (frames[nowIdx].t - frames[0].t) / nowIdx) : 300, nF = Math.max(4, Math.min(12, Math.round(3600 / dtF)));
    { const L = grids[nowIdx]; for (let j = 1; j <= nF; j++){ const sx = Math.round(mx * j), sy = Math.round(my * j), g = new Uint8Array(G * G), dec = Math.floor(j / 4);
        for (let y = 0; y < G; y++){ const yy = y - sy; if (yy < 0 || yy >= G) continue; for (let x = 0; x < G; x++){ const xx = x - sx; if (xx < 0 || xx >= G) continue; const v = L[yy * G + xx]; if (v > dec) g[y * G + x] = v - dec; } }
        grids.push(g); frames.push({ t: frames[nowIdx].t + j * dtF, future: true }); } }
    // clock times are shown in the viewed place's own time zone once it's known (radar times, storm arrivals)
    let placeTZ = null; const guessOff = (() => { const g = Math.round(here.lon / 15) * 3600, mine = -new Date().getTimezoneOffset() * 60; return Math.abs(mine - g) <= 5400 ? mine : g; })();   // until the real time zone arrives: your own clock if the place is near your time zone (gets daylight saving right), else a guess from longitude
    const hm = d => { try { return placeTZ ? d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: placeTZ }) : new Date(d.getTime() + guessOff * 1000).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }); } catch { return d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }); } };
    const cellKm = 2 * bom.km / G, motion = { mx, my, dtF, kmh: Math.hypot(mx, my) * cellKm / (dtF / 3600) };
    const host = document.getElementById('r3View');
    const W = host.clientWidth, H = host.clientHeight;
    let stopped = false; const onTV = document.documentElement.classList.contains('sv-tv'); const renderer = new THREE.WebGLRenderer({ antialias: !onTV, powerPreference: 'high-performance' });   // TV chips are slow: no anti-aliasing (the picture is far away anyway)
    // if the phone takes the 3D view's memory back (the picture freezes), rebuild this map where you were
    renderer.domElement.addEventListener('webglcontextlost', ev => { ev.preventDefault(); if (stopped) return; r3Report('3D view was dropped by the phone, rebuilding'); const me = st; setTimeout(() => { if (st && st === me && !stopped) open(bom, { lat: fc.lat ?? here.lat, lon: fc.lon ?? here.lon, name: fc.name || here.name }); }, 400); });
    // cap the pixels drawn: a big desktop window at full Retina sharpness is 4-8x a phone's work
    // graphics mode (sv_gfx): auto = adapt to the device; battery = fewer pixels, 30 fps; high = full sharpness, no downgrades
    // TV (sv-tv on <html>, set by the Android TV app or ?tv=1): its own light profile unless you pick High: about 0.5 MP, 30 fps, fewer raymarch steps, adapts down further when it struggles
    const gfx = (() => { let g = 'auto'; try { g = localStorage.getItem('sv_gfx') || 'auto'; } catch {} return onTV && g !== 'high' ? 'tv' : g; })();
    const prMax = gfx === 'tv' ? Math.min(devicePixelRatio, 1, Math.sqrt(5.2e5 / Math.max(1, W * H))) : gfx === 'battery' ? Math.min(devicePixelRatio, 1, Math.sqrt(1.2e6 / Math.max(1, W * H))) : gfx === 'high' ? Math.min(devicePixelRatio, 2) : Math.min(devicePixelRatio, 2, Math.sqrt(2.6e6 / Math.max(1, W * H)));
    renderer.setPixelRatio(prMax); renderer.setSize(W, H); host.appendChild(renderer.domElement);
    const scene = new THREE.Scene(); scene.fog = new THREE.Fog('#46597A', 60, 170);
    // sky: a dome around the camera, shaded by how high you look; its horizon is exactly the fog colour so land melts into sky with no seam (wide desktop windows see the horizon)
    const skyU = { top: { value: new THREE.Color('#0A1428') }, mid: { value: new THREE.Color('#23314E') }, hor: { value: new THREE.Color('#46597A') } };
    const skyDome = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), new THREE.ShaderMaterial({ uniforms: skyU, side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform vec3 top, mid, hor; varying vec3 vD; void main(){ float h = normalize(vD).y; vec3 c = mix(hor, mid, smoothstep(0.0, 0.25, h)); c = mix(c, top, smoothstep(0.25, 0.95, h)); gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}' }));
    skyDome.renderOrder = -100; skyDome.frustumCulled = false; scene.add(skyDome); scene.background = new THREE.Color('#46597A');
    const paintSky = (top, mid, hor) => { skyU.top.value.set(top); skyU.mid.value.set(mid); skyU.hor.value.set(hor); };
    paintSky('#0A1428', '#23314E', '#46597A');
    const cam = new THREE.PerspectiveCamera(60, W / H, .03, 400);
    const half = G / 2, km = 2 * bom.km / G;     // scene units are grid cells; km per cell (BoM's size is the radius, so the picture is twice that across)

    // ground
    const gt = new THREE.CanvasTexture(groundCanvas); gt.colorSpace = THREE.SRGBColorSpace; gt.anisotropy = 4;
    // heights: metres -> scene units (1 unit = 1 cell), stretched x3 so hills read; capped below the clouds
    // Heights, the same rule everywhere in the world:
    //  - measured from the area's own low ground (its 5th-percentile land height), so a high plateau (Tibet, the Andes, the
    //    Alps' valleys) shows its real relief instead of being lifted wholesale and squashed flat against the ceiling;
    //  - exaggerated a little more on coarse maps (a 512 km radar has 8 km cells; real-scale hills would vanish there);
    //  - no hard ceiling: the tallest peaks ease off softly instead of being cut flat (Everest still stands highest).
    const EX = 2.6, kmCellH = 2 * bom.km / G, EXv = EX * Math.sqrt(Math.max(1, kmCellH / 2)), hBase = (() => {
      const land = []; for (let i = 0; i < elev.length; i += 3) if (elev[i] > 0) land.push(elev[i]); if (land.length < 50) return 0;
      land.sort((a, b) => a - b); return Math.max(0, land[Math.floor(land.length * .05)] - 100); })();
    const KNEE = TOP - 1.5, toU = m => { const u = Math.max(0, m - hBase) / 1000 * (G / (2 * bom.km)) * EXv; return u <= KNEE ? u : KNEE + (u - KNEE) / (1 + (u - KNEE) / 7); };
    // the radar area is a circle: hills settle down to the flat outer map just inside the ring
    const ringFall = (gx, gy) => { const r = Math.hypot(gx - (G - 1) / 2, gy - (G - 1) / 2) / (G / 2); return r < .9 ? 1 : r > 1 ? 0 : 1 - (r - .9) / .1 * ((r - .9) / .1) * (3 - 2 * (r - .9) / .1); };
    // heights smoothed a little (one soft 3×3 blur: enough to round knife-edge ridges, not so much that narrow ranges like the Hollywood Hills flatten out): on a 1–2 km grid raw heights make knife-edge ridges and spiky peaks
    const elevS = (() => { let a = Float32Array.from(elev); for (let pass = 0; pass < (bom.km >= 256 ? 0 : 1); pass++){   // big radar ranges (4+ km cells) are coarse already: no smoothing there
      const b = new Float32Array(G * G);
      for (let y = 0; y < G; y++) for (let x = 0; x < G; x++){ let sum = 0, wt = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++){ const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= G || yy >= G) continue; const w = (dx ? 1 : 2) * (dy ? 1 : 2); sum += a[yy * G + xx] * w; wt += w; }
        b[y * G + x] = elev[y * G + x] <= 0 ? 0 : sum / wt; } a = b; } return a; })();   // the sea stays flat at sea level
    const hAtCell = (gx, gy) => { gx = Math.max(0, Math.min(G - 1, gx)); gy = Math.max(0, Math.min(G - 1, gy)); return toU(elevS[gy * G + gx]) * ringFall(gx, gy); };
    const hAt = (x, z) => { const fx = x + half - .5, fz = z + half - .5, ix = Math.floor(fx), iz = Math.floor(fz), ax = fx - ix, az = fz - iz;
      return (hAtCell(ix, iz) * (1 - ax) + hAtCell(ix + 1, iz) * ax) * (1 - az) + (hAtCell(ix, iz + 1) * (1 - ax) + hAtCell(ix + 1, iz + 1) * ax) * az; };
    const hMesh = (x, z) => {   // height of the ground mesh itself (same triangles), so photo patches sit exactly on it
      const sp = G / (G - 1), u = (x + half) / sp, v = (z + half) / sp, ix = Math.floor(u), iy = Math.floor(v), fu = u - ix, fv = v - iy;
      const ha = hAtCell(ix, iy), hb = hAtCell(ix, iy + 1), hc = hAtCell(ix + 1, iy + 1), hd = hAtCell(ix + 1, iy);
      return fu + fv <= 1 ? ha + fu * (hd - ha) + fv * (hb - ha) : hc + (1 - fu) * (hb - hc) + (1 - fv) * (hd - hc); };
    const gg = new THREE.PlaneGeometry(G, G, G - 1, G - 1), gp = gg.attributes.position;
    for (let i = 0; i < gp.count; i++) gp.setZ(i, hAtCell(i % G, Math.floor(i / G)));
    gg.computeVertexNormals();
    { const nm = gg.attributes.normal; for (let i = 0; i < nm.count; i++){ const f = ringFall(i % G, Math.floor(i / G)); if (f < 1){ nm.setXYZ(i, nm.getX(i) * f, nm.getY(i) * f, nm.getZ(i) * f + (1 - f)); } } nm.needsUpdate = true; }   // the edge slopes down to the wider map: light it flat, so low sun doesn't draw a dark or bright ring
    const ambL = new THREE.AmbientLight(0xffffff, 1.6); scene.add(ambL); const sunL = new THREE.DirectionalLight(0xffffff, 1.8); sunL.position.set(-40, 60, -20); scene.add(sunL);
    const am = document.createElement('canvas'); am.width = am.height = 512; { const ax = am.getContext('2d'), gr = ax.createRadialGradient(256, 256, 226, 256, 256, 256); gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#000'); ax.fillStyle = gr; ax.fillRect(0, 0, 512, 512); }
    const ground = new THREE.Mesh(gg, new THREE.MeshLambertMaterial({ map: gt, alphaMap: new THREE.CanvasTexture(am), transparent: true, alphaTest: .02 }));   // square corners cut away, and a soft edge so it melts into the wider map (no circle outline)
    ground.rotation.x = -Math.PI / 2; ground.renderOrder = -.5; scene.add(ground);
    // roads: a separate layer on the same terrain, faded out as you get low (at close range they're far too wide to look right)
    let roadsL = null;
    if (groundCanvas.roads){ const rt = new THREE.CanvasTexture(groundCanvas.roads); rt.colorSpace = THREE.SRGBColorSpace; rt.anisotropy = 4;
      roadsL = new THREE.Mesh(gg, new THREE.MeshLambertMaterial({ map: rt, alphaMap: ground.material.alphaMap, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }));
      roadsL.rotation.x = -Math.PI / 2; roadsL.renderOrder = 1; scene.add(roadsL); }
    const ot = new THREE.CanvasTexture(outerCanvas); ot.colorSpace = THREE.SRGBColorSpace;
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(G * 3, G * 3), new THREE.MeshLambertMaterial({ map: ot }));
    outer.rotation.x = -Math.PI / 2; outer.position.y = -.15; scene.add(outer);
    let wideMap = null;   // the widest map, once loaded (frost tints it too)
    // the wider maps' roads: their own layers too, so Settings › Roads hides them as well
    const roadsFar = [];
    function roadsOn(base, cv, ro){ if (!cv) return; const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(base.geometry, new THREE.MeshLambertMaterial({ map: t, transparent: true, depthWrite: false, opacity: .8, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }));
      m.rotation.copy(base.rotation); m.position.copy(base.position); m.position.y += .01; m.renderOrder = ro; m.visible = !(window.r3Layers && window.r3Layers.roads === false); scene.add(m); roadsFar.push(m); }
    roadsOn(outer, outerCanvas.roads, -.95);
    const far = new THREE.Mesh(new THREE.PlaneGeometry(G * 40, G * 40), new THREE.MeshBasicMaterial({ color: 0x2A3850 }));
    far.rotation.x = -Math.PI / 2; far.position.y = -1.2; scene.add(far);
    // a much wider map again (nine times across), loaded after the view opens, so zooming right out never shows the map's edge;
    // its own edge melts into the haze
    (async () => { try { const [[s0, w0], [n0, e0]] = bom.bounds, dl = n0 - s0, dw = e0 - w0;
      const c3 = await groundTexture([[s0 - dl * 4, w0 - dw * 4], [n0 + dl * 4, e0 + dw * 4]], bom.km * 12, 0, true, 1024, true, .5); if (stopped) return;
      try { matchTone(outerCanvas, c3, 3); } catch {}
      const S3 = c3.width, x3 = c3.getContext('2d'), gr = x3.createRadialGradient(S3 / 2, S3 / 2, S3 * .3, S3 / 2, S3 / 2, S3 * .5); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      x3.globalCompositeOperation = 'destination-in'; x3.fillStyle = gr; x3.fillRect(0, 0, S3, S3); x3.globalCompositeOperation = 'source-over';
      if (c3.roads){ const xr = c3.roads.getContext('2d'); xr.globalCompositeOperation = 'destination-in'; xr.fillStyle = gr; xr.fillRect(0, 0, S3, S3); xr.globalCompositeOperation = 'source-over'; }
      const t3 = new THREE.CanvasTexture(c3); t3.colorSpace = THREE.SRGBColorSpace;
      const wide = new THREE.Mesh(new THREE.PlaneGeometry(G * 9, G * 9), new THREE.MeshLambertMaterial({ map: t3, transparent: true, depthWrite: false }));
      wide.rotation.x = -Math.PI / 2; wide.position.y = -.5; wide.renderOrder = -1; scene.add(wide); wideMap = wide; roadsOn(wide, c3.roads, -.9); } catch {} })();

    // ===== wide radar (the Radar height): observed rain from RainViewer over a much wider area, so you can see what's coming.
    // Drawn on the flat wider maps around the 3D radar circle (inside the circle the 3D rain shows). Loaded the first time you climb.
    const wideR = { mesh: null, list: null, tex: [], cur: -1, busy: false, failed: false };
    async function wideRadarLoad(){
      if (wideR.busy || wideR.list || wideR.failed) return; wideR.busy = true;
      try {
        const j = await (await fetch('https://api.rainviewer.com/public/weather-maps.json')).json(); if (stopped) return;
        const host = j.host, list = ((j.radar && j.radar.past) || []).slice(-8); if (!host || !list.length) throw 0;
        const [[s0, w0], [n0, e0]] = bom.bounds, dl = n0 - s0, dw = e0 - w0, s = s0 - dl * 4, w = w0 - dw * 4, n = n0 + dl * 4, e = e0 + dw * 4;
        const midC = Math.cos((s + n) / 2 * Math.PI / 180), spanKm = (e - w) * 111.32 * midC, z = Math.max(2, Math.min(7, Math.round(Math.log2(4 * 40075 * midC / spanKm))));
        const tx = lon => (lon + 180) / 360 * 2 ** z, ty = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
        const x0 = tx(w), x1 = tx(e), y0 = ty(n), y1 = ty(s), S = 1024, hole = S / 2 / 9;
        const mask = (x2) => { const g = x2.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); g.addColorStop(0, 'rgba(0,0,0,1)');
          g.addColorStop(.86, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x2.globalCompositeOperation = 'destination-in'; x2.fillStyle = g; x2.fillRect(0, 0, S, S); x2.globalCompositeOperation = 'source-over'; };
        const one = async path => { const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), jobs = [];
          for (let X = Math.floor(x0); X <= Math.floor(x1); X++) for (let Y = Math.floor(y0); Y <= Math.floor(y1); Y++) jobs.push(new Promise(ok => { const im = new Image(); im.crossOrigin = 'anonymous';
            const tm = setTimeout(() => { im.src = ''; ok(); }, 12000); im.onload = () => { clearTimeout(tm); try { x.drawImage(im, (X - x0) / (x1 - x0) * S, (Y - y0) / (y1 - y0) * S, S / (x1 - x0) + 1, S / (y1 - y0) + 1); } catch {} ok(); }; im.onerror = () => { clearTimeout(tm); ok(); };
            im.src = `${host}${path}/256/${z}/${wrapX(X, z)}/${Y}/2/1_1.png?sv=1`;   /* own cache entry: a copy cached without CORS headers would block the canvas */ }));
          await Promise.all(jobs);
          const c2 = document.createElement('canvas'); c2.width = c2.height = S; const x2 = c2.getContext('2d'), N = 256;   // even steps of latitude, like the maps
          for (let i = 0; i < N; i++){ const a = (ty(n - (n - s) * i / N) - y0) / (y1 - y0) * S, b2 = (ty(n - (n - s) * (i + 1) / N) - y0) / (y1 - y0) * S; x2.drawImage(c, 0, a, S, Math.max(.5, b2 - a), 0, i * S / N, S, S / N + .6); }
          c.width = c.height = 0; mask(x2);
          // radar colours → cloud: light rain thin white cloud, heavy rain thick dark-grey cloud (the hue says how heavy)
          const im = x2.getImageData(0, 0, S, S), d = im.data;
          for (let i = 0; i < d.length; i += 4){ const a0 = d[i + 3]; if (!a0) continue; const r = d[i] / 255, g2 = d[i + 1] / 255, b = d[i + 2] / 255, mx = Math.max(r, g2, b), mn = Math.min(r, g2, b), dl = mx - mn;
            let h = 0; if (dl > .01){ h = mx === r ? ((g2 - b) / dl) % 6 : mx === g2 ? (b - r) / dl + 2 : (r - g2) / dl + 4; h *= 60; if (h < 0) h += 360; }
            const k = h >= 170 && h < 255 ? .3 + (1 - mx) * .25 : h >= 75 && h < 170 ? .5 : h >= 40 && h < 75 ? .68 : h >= 15 && h < 40 ? .82 : h >= 255 && h < 345 ? 1 : .9;
            const c3 = Math.round(244 - 120 * k * k); d[i] = c3; d[i + 1] = c3 + 3; d[i + 2] = Math.min(255, c3 + 9); d[i + 3] = Math.round(Math.min(1, .35 + .65 * k) * a0); }
          x2.putImageData(im, 0, 0);
          const sm = document.createElement('canvas'); sm.width = sm.height = S / 4; const xs = sm.getContext('2d'); xs.imageSmoothingQuality = 'high'; xs.drawImage(c2, 0, 0, S / 4, S / 4);   // soften: down and back up
          x2.clearRect(0, 0, S, S); x2.imageSmoothingQuality = 'high'; x2.drawImage(sm, 0, 0, S, S); sm.width = sm.height = 0;
          const t = new THREE.CanvasTexture(c2); t.colorSpace = THREE.SRGBColorSpace; return t; };
        const texs = []; for (const f of list){ texs.push(await one(f.path)); if (stopped) return; }
        wideR.tex = texs; wideR.list = list;
        wideR.mesh = new THREE.Mesh(new THREE.PlaneGeometry(G * 9, G * 9), new THREE.MeshBasicMaterial({ map: texs[texs.length - 1], transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
        wideR.mesh.rotation.x = -Math.PI / 2; wideR.mesh.position.y = TOP * .9; wideR.mesh.renderOrder = 4; wideR.mesh.visible = false; scene.add(wideR.mesh);
        wideR.shadow = new THREE.Mesh(wideR.mesh.geometry, new THREE.MeshBasicMaterial({ map: texs[texs.length - 1], color: 0x000000, transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
        wideR.shadow.rotation.x = -Math.PI / 2; wideR.shadow.position.set(1.6, .45, 1.6); wideR.shadow.renderOrder = 3; wideR.shadow.visible = false; scene.add(wideR.shadow);
        const cr = document.getElementById('r3Credit'); if (cr && !/Wide radar/.test(cr.textContent)) cr.textContent += ' · Wide view rain clouds: from RainViewer radar (observed)';
      } catch { wideR.failed = true; } finally { wideR.busy = false; }
    }
    window.r3Scene = () => ({ scene, cam });   // for testing
    window.r3WideState = () => ({ camY: cam.position.y, orb: { R: orb.R, Y: orb.Y, tR: orb.tR, tY: orb.tY, f: orb.follow }, mode, loaded: !!wideR.list, busy: wideR.busy, failed: wideR.failed, cur: wideR.cur, vis: !!(wideR.mesh && wideR.mesh.visible) });   // for checking
    // ===== wide satellite clouds: all cloud, raining or not (the radar only sees rain). Latest infrared picture from the
    // geostationary satellite over this part of the world (NASA GIBS), shown at the Radar height under the rain clouds.
    const wideS = { mesh: null, shadow: null, busy: false, done: false };
    async function wideSatLoad(){
      if (wideS.busy || wideS.done) return; wideS.busy = true; wideS.done = true;
      try {
        const [[s0, w0], [n0, e0]] = bom.bounds, dl = n0 - s0, dw = e0 - w0, s = s0 - dl * 4, w = w0 - dw * 4, n = n0 + dl * 4, e = e0 + dw * 4, sat = SAT((w + e) / 2); if (!sat) return;
        const S = 1024, r = await fetch(`https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=${sat[0]}&CRS=EPSG:4326&BBOX=${[s, w, n, e].map(v => v.toFixed(3))}&WIDTH=${S}&HEIGHT=${S}&FORMAT=image/png&STYLES=`);
        if (!r.ok || stopped) return; const bmp = await createImageBitmap(await r.blob()); if (stopped) return;
        const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
        const im = x.getImageData(0, 0, S, S), d = im.data, vals = [];
        for (let i = 0; i < d.length; i += 16) if (d[i + 3] > 128 && Math.abs(d[i] - d[i + 1]) + Math.abs(d[i] - d[i + 2]) < 7) vals.push(d[i]);
        if (vals.length < 1000) return; vals.sort((a, b2) => a - b2);
        const base = vals[Math.floor(vals.length * .15)], lo = Math.max(85, Math.min(130, base + 16)), hi = lo + 55;   // clear ground from the scene itself, as for the 3D clouds
        for (let i = 0; i < d.length; i += 4){ if (d[i + 3] <= 128){ d[i + 3] = 0; continue; } const col = Math.abs(d[i] - d[i + 1]) + Math.abs(d[i] - d[i + 2]) >= 7;
          const a = col ? 1 : Math.max(0, Math.min(1, (d[i] - lo) / (hi - lo))); const sh = Math.round(250 - 40 * a); d[i] = sh; d[i + 1] = sh + 2; d[i + 2] = Math.min(255, sh + 6); d[i + 3] = Math.round(Math.pow(a, .8) * 235); }
        x.putImageData(im, 0, 0);
        const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); g.addColorStop(0, '#000'); g.addColorStop(.86, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)');
        x.globalCompositeOperation = 'destination-in'; x.fillStyle = g; x.fillRect(0, 0, S, S); x.globalCompositeOperation = 'source-over';
        const sm = document.createElement('canvas'); sm.width = sm.height = S / 2; sm.getContext('2d').drawImage(c, 0, 0, S / 2, S / 2); x.clearRect(0, 0, S, S); x.drawImage(sm, 0, 0, S, S); sm.width = sm.height = 0;   // soften
        const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
        wideS.mesh = new THREE.Mesh(new THREE.PlaneGeometry(G * 9, G * 9), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
        wideS.mesh.rotation.x = -Math.PI / 2; wideS.mesh.position.y = TOP * .8; wideS.mesh.renderOrder = 3.5; wideS.mesh.visible = false; scene.add(wideS.mesh);
        wideS.shadow = new THREE.Mesh(wideS.mesh.geometry, new THREE.MeshBasicMaterial({ map: t, color: 0x000000, transparent: true, depthWrite: false, depthTest: false, opacity: 0 }));
        wideS.shadow.rotation.x = -Math.PI / 2; wideS.shadow.position.set(1.4, .44, 1.4); wideS.shadow.renderOrder = 2.9; wideS.shadow.visible = false; scene.add(wideS.shadow);
        const cr = document.getElementById('r3Credit'); if (cr && !/Wide view clouds/.test(cr.textContent)) cr.textContent += ` · Wide view clouds: ${sat[1]} infrared, latest (NASA GIBS)`;
      } catch {} finally { wideS.busy = false; }
    }
    function tickWideRadar(){
      const camH = cam.position.y, want = Math.max(0, Math.min(1, (camH - 55) / 40));   // the wide clouds take over before the 3D clouds' round edge comes into view
      if (camH > 35){ wideRadarLoad(); wideSatLoad(); }
      if (wideS.mesh){ const on = want > .01 && !(window.r3Layers && window.r3Layers.clouds === false); wideS.mesh.visible = wideS.shadow.visible = on; wideS.mesh.material.opacity = want * .9; wideS.shadow.material.opacity = want * .22; }
      // the camera sees further the higher it goes (and keeps depth precision close up)
      { const f2 = Math.max(400, camH * 3.5); if (Math.abs(cam.far - f2) > 20){ cam.far = f2; cam.updateProjectionMatrix(); } }
      { const hg = camH - hAt(cam.position.x, cam.position.z), n2 = hg > 30 ? hg * .25 : Math.max(.0015, Math.min(.03, hg * .25));   // high up nothing is near: a far-off near-plane keeps depth sharp, so the map layers don't flicker through each other in stripes
        if (Math.abs(cam.near - n2) > n2 * .3){ cam.near = n2; cam.updateProjectionMatrix(); } }   // right down close: a nearer near-plane so the ground isn't clipped away
      { const skyOn = camH < 110; if (realSky.visible !== skyOn){ realSky.visible = skyOn; stars.visible = skyOn; } }   // above Max you look down: stars and constellations would sit on the land
      const m = wideR.mesh; if (!m) return; const on = want > .01 && !(window.r3Layers && window.r3Layers.rain === false); m.visible = on; m.material.opacity = want * .95; if (wideR.shadow){ wideR.shadow.visible = on; wideR.shadow.material.opacity = want * .35; } if (!on) return;
      let i = wideR.list.length - 1; for (let k = 0; k < wideR.list.length; k++) if (wideR.list[k].time <= tlT + 300) i = k;   // the newest picture at or before the timeline's moment
      if (tlT && tlT < wideR.list[0].time - 600) i = 0;
      if (i !== wideR.cur){ wideR.cur = i; m.material.map = wideR.tex[i]; m.material.needsUpdate = true; if (wideR.shadow){ wideR.shadow.material.map = wideR.tex[i]; wideR.shadow.material.needsUpdate = true; } }
    }

    let ringMesh = null; const edgeTexts = [];   // turned to read the right way up from whichever side of the ring you're looking
    // radar coverage: the ring is where this radar's picture ends; beyond it the rain shown is unknown
    { const pts2 = []; for (let i = 0; i <= 256; i++){ const a3 = i / 256 * Math.PI * 2, x = Math.cos(a3) * (half - .5), z = Math.sin(a3) * (half - .5); pts2.push(new THREE.Vector3(x, hAt(x, z) + .25, z)); }
      const ring = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts2, true), 256, .14, 6, true), new THREE.MeshBasicMaterial({ color: 0x7FD4FF, transparent: true, opacity: .9 })); scene.add(ring); ringMesh = ring;
      // "EDGE OF RADAR" written along the inside of the ring, curving with it, a few times round
      const c = document.createElement('canvas'), x = c.getContext('2d'), txt = 'EDGE OF RADAR'; c.width = 1024; c.height = 96;
      x.font = '700 58px -apple-system,system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.lineWidth = 10; x.strokeStyle = 'rgba(8,24,40,.55)'; x.letterSpacing = '10px'; x.strokeText(txt, 512, 50); x.fillStyle = '#BFE9FF'; x.fillText(txt, 512, 50);
      const rt = new THREE.CanvasTexture(c); rt.colorSpace = THREE.SRGBColorSpace; rt.anisotropy = 8;
      const R1 = half - .55, span = 23 / R1, rmat = new THREE.MeshBasicMaterial({ map: rt, transparent: true, depthWrite: false, side: THREE.DoubleSide });
      for (const mid of [0, 1, 2, 3, 4, 5].map(i => i * Math.PI / 3 + .3)){
        const pos3 = [], uv3 = [], idx = [], N2 = 24;
        for (let i = 0; i <= N2; i++){ const a3 = mid - span / 2 + span * i / N2;   // reads left-to-right when looking out from inside the circle
          const x3 = Math.cos(a3) * R1, z3 = Math.sin(a3) * R1, y3 = hAt(x3, z3) + .3; for (const v of [0, 1]){ pos3.push(x3, y3 + v * 2.3, z3); uv3.push(i / N2, v); } }   // stands up like a fence along the ring
        for (let i = 0; i < N2; i++){ const q = i * 2; idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); }
        const g3 = new THREE.BufferGeometry(); g3.setAttribute('position', new THREE.Float32BufferAttribute(pos3, 3)); g3.setAttribute('uv', new THREE.Float32BufferAttribute(uv3, 2)); g3.setIndex(idx);
        const t3 = rt.clone(); t3.wrapS = THREE.RepeatWrapping; t3.needsUpdate = true; const mm = rmat.clone(); mm.map = t3;
        const m3 = new THREE.Mesh(g3, mm); m3.renderOrder = 3; m3.userData.mid = mid; scene.add(m3); edgeTexts.push(m3); } }

    // where you are
    const [[s, w], [n, e]] = bom.bounds;
    const px = (here.lon - w) / (e - w) * G - half, pz = (n - here.lat) / (n - s) * G - half;
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(.06, .06, TOP + 2, 8), new THREE.MeshBasicMaterial({ color: 0xFF2E78, transparent: true, opacity: .7 }));
    const ph = hAt(px, pz); pin.scale.y = (TOP + 2 - ph) / (TOP + 2); pin.position.set(px, ph + (TOP + 2 - ph) / 2, pz); scene.add(pin);
    const dot = new THREE.Mesh(new THREE.SphereGeometry(.32, 16, 12), new THREE.MeshBasicMaterial({ color: 0xFF2E78 })); dot.position.set(px, TOP + 2.2, pz); scene.add(dot);

    // towns (added once OpenStreetMap answers): a scatter of low houses sized to the town, plus name labels that take turns
    const labels = [], glows = []; let lightsK = 1, ambDay = 1;   // town lights: on at dusk and night, off in daylight (set from the sun in tickSky)
    window.r3RedrawLabels = () => labels.forEach(l => { if (l.sp.material.map) drawLabel(l); });   // after the Temps switch changes
    // name tag: town name, plus today's high and low once the forecast arrives
    function drawLabel(l){
      const f = l.big ? 40 : l.small ? 28 : 32, H = f + 22, c = document.createElement('canvas'), x = c.getContext('2d'), fnt = `700 ${f}px -apple-system,system-ui,sans-serif`, sm = `600 ${Math.round(f * .8)}px -apple-system,system-ui,sans-serif`;
      x.font = fnt; const nw = x.measureText(l.name).width; let hw = 0, lw = 0;
      const noT = window.r3Layers && window.r3Layers.temps === false;   // Temps off: names only
      const hi = l.hi != null && !noT ? Math.round(l.hi) + '°' : '', lo = l.lo != null && !noT ? Math.round(l.lo) + '°' : '';
      if (hi){ x.font = sm; hw = x.measureText(hi).width; lw = x.measureText(lo).width; }
      const tw = Math.ceil(nw + (hi ? 18 + hw + 10 + lw : 0)) + 28; c.width = tw; c.height = H;
      x.fillStyle = l.home ? 'rgba(10,16,28,.78)' : 'rgba(10,16,28,.6)'; x.beginPath(); x.roundRect(l.home ? 3 : 0, l.home ? 3 : 0, l.home ? tw - 6 : tw, l.home ? H - 6 : H, (H - (l.home ? 6 : 0)) / 2); x.fill();
      if (l.home){ x.lineWidth = 5; x.strokeStyle = '#FF2E78'; x.stroke(); }   // the town you picked has a pink edge
      x.textBaseline = 'middle';
      x.font = fnt; x.fillStyle = '#fff'; x.fillText(l.name, 14, H / 2 + 1);
      if (hi){ x.font = sm; x.fillStyle = '#FFB36B'; x.fillText(hi, 14 + nw + 18, H / 2 + 1); x.fillStyle = '#8FCBFF'; x.fillText(lo, 14 + nw + 18 + hw + 10, H / 2 + 1); }
      const old = l.sp.material.map, tex2 = new THREE.CanvasTexture(c); tex2.colorSpace = THREE.SRGBColorSpace; l.sp.material.map = tex2; l.sp.material.needsUpdate = true; if (old) old.dispose();
      const hh = l.big ? .042 : l.small ? .031 : .036; l.sp.scale.set(hh * tw / H, hh, 1);
    }
    async function addTemps(only){
      const ls = (only || labels.filter(l => !l.small)).filter(l => l.hi == null && !l.req).filter(l => { const m = tempMemo.get(l.lat, l.lon); if (!m) return true; l.hi = m[0]; l.lo = m[1]; if (st && l.sp.material.map) drawLabel(l); return false; });   // remembered ones need no request
      if (!ls.length) return; ls.forEach(l => { l.req = true; });
      for (let i = 0; i < ls.length; i += 50){ const part = ls.slice(i, i + 50);
        try {
          let j = await omJSON(`https://api.open-meteo.com/v1/forecast?latitude=${part.map(l => l.lat.toFixed(3)).join(',')}&longitude=${part.map(l => l.lon.toFixed(3)).join(',')}&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`, 2 * 3600e3);
          if (!Array.isArray(j)) j = [j];
          j.forEach((d, k) => { const l = part[k]; if (l && d.daily){ l.hi = d.daily.temperature_2m_max[0]; l.lo = d.daily.temperature_2m_min[0]; if (l.hi != null && l.lo != null) tempMemo.put(l.lat, l.lon, l.hi, l.lo); if (st && l.sp.material.map) drawLabel(l); } }); tempMemo.save();
        } catch { part.forEach(l => { l.req = false; }); }
      }
    }
    function addPlaces(places){
      const near = places.map(t => ({ t, x: (t.lon - w) / (e - w) * G - half, z: (n - t.lat) / (n - s) * G - half })).filter(o => Math.abs(o.x) < half && Math.abs(o.z) < half);
      let homeTown = null, hd = 1e9; near.forEach(o => { const d = Math.hypot(o.x - px, o.z - pz); if (d < hd && o.t.kind !== 'village'){ hd = d; homeTown = o; } });
      if (homeTown && hd < 3) townName = homeTown.t.name;
      near.forEach(({ t, x: tx, z: tz }) => {
        const city = t.kind === 'city', town = t.kind === 'town', big = city && t.pop > 50000;
        {
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ depthWrite: false, depthTest: false, transparent: true, sizeAttenuation: false, opacity: 0 }));
          sp.center.set(.5, 0); sp.renderOrder = 5; sp.position.set(tx, hAt(tx, tz) + .5, tz); scene.add(sp);
          const lab = { sp, home: homeTown && homeTown.t === t, home0: homeTown && homeTown.t === t, big: city, small: t.kind === 'village', x: tx, z: tz, lat: t.lat, lon: t.lon, name: t.name };
          const f = city ? 40 : lab.small ? 28 : 32, hh = city ? .042 : lab.small ? .031 : .036; sp.scale.set(hh * (t.name.length * f * .58 + 28 + f * 2.6) / (f + 22), hh, 1);   // size guess until the tag is first drawn
          if (lab.home) drawLabel(lab); labels.push(lab);
        }
      });
      // the place you chose always has its tag, even a small one the map leaves out
      // never call it "My location": use the nearest town's name (and its marker) instead
      if (here.name === 'My location'){ let bt = null, bd = 2.5; for (const l of labels){ const d = Math.hypot(l.x - px, l.z - pz); if (d < bd){ bd = d; bt = l; } } if (bt) here.name = bt.name; }
      if (here.name){ let hl = labels.find(l => l.name === here.name && Math.hypot(l.x - px, l.z - pz) < 2.5);
        if (!hl){ const sp = new THREE.Sprite(new THREE.SpriteMaterial({ depthWrite: false, depthTest: false, transparent: true, sizeAttenuation: false, opacity: 0 }));
          sp.center.set(.5, 0); sp.renderOrder = 5; sp.position.set(px, hAt(px, pz) + .5, pz); scene.add(sp);
          hl = { sp, big: false, small: false, x: px, z: pz, lat: here.lat, lon: here.lon, name: here.name }; labels.push(hl); }
        labels.forEach(l => { l.home = l.home0 = l === hl; }); drawLabel(hl); addTemps([hl]); }
      const glow = document.createElement('canvas'); glow.width = glow.height = 64; { const x = glow.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
        gr.addColorStop(0, 'rgba(255,214,140,.8)'); gr.addColorStop(.3, 'rgba(255,190,110,.3)'); gr.addColorStop(1, 'rgba(255,170,90,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); }
      const gTex = new THREE.CanvasTexture(glow);
      near.filter(o => o.t.kind !== 'village').forEach(({ t, x: tx, z: tz }) => {
        const r = t.kind === 'city' ? 3.2 : t.kind === 'town' ? 1.1 + Math.min(.8, t.pop / 12000) : .45;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(r * 2, r * 2), new THREE.MeshBasicMaterial({ map: gTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: t.kind === 'village' ? .25 : .45 }));
        m.rotation.x = -Math.PI / 2; m.position.set(tx, hAt(tx, tz) + .08, tz); m.renderOrder = 1; m.userData.op = m.material.opacity; glows.push(m); scene.add(m);
      });
    }
    let townName = 'Your town';
    // only a few names at once: your own town stays, the nearest others take turns fading in and out
    let lblT = 1, lblClock = 0; const tmpV = new THREE.Vector3(), frus = new THREE.Frustum(), pm = new THREE.Matrix4();
    // up to 6 names at once, never overlapping; each stays about 3 s then fades so the next can take its turn
    const lblOn = new Map();   // label -> time it fades out
    function tickLabels(dt){
      if (!labels.length) return;
      lblT += dt; lblClock += dt;
      if (lblT > .2){ lblT = 0;
        pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); frus.setFromProjectionMatrix(pm);
        const W2 = el.clientWidth, H2 = el.clientHeight;
        const box = l => { tmpV.copy(l.sp.position).project(cam); const cx = (tmpV.x + 1) / 2 * W2, cy = (1 - tmpV.y) / 2 * H2, hp = l.sp.scale.y * H2 * .5 + 6, wp = hp * l.sp.scale.x / l.sp.scale.y + 8; return [cx - wp / 2, cy - hp, cx + wp / 2, cy]; };
        const hit = (p2, q) => p2[0] < q[2] && p2[2] > q[0] && p2[1] < q[3] && p2[3] > q[1];
        const ok = l => frus.containsPoint(l.sp.position) && (l.home || l.sp.position.distanceTo(cam.position) < (l.small ? 14 : l.big ? 160 : 90));
        // drop names whose turn is over or that left the view; your town stays
        for (const [l, until] of lblOn){ if (!l.home && until === Infinity) lblOn.set(l, lblClock + 3); else if (!ok(l) || (!l.home && lblClock > until)) lblOn.delete(l); }
        labels.forEach(l => { if (l.home && ok(l) && !lblOn.has(l)) lblOn.set(l, Infinity); });
        // anything now overlapping (camera moved): the later one gives way
        const big = (p2, q) => { const ix = Math.min(p2[2], q[2]) - Math.max(p2[0], q[0]), iy = Math.min(p2[3], q[3]) - Math.max(p2[1], q[1]); return ix > 0 && iy > 0 && ix * iy > .35 * Math.min((p2[2] - p2[0]) * (p2[3] - p2[1]), (q[2] - q[0]) * (q[3] - q[1])); };
        const kept = [], homes = []; for (const [l] of lblOn) if (l.home){ const bx = box(l); kept.push(bx); homes.push(bx); }
        for (const [l] of lblOn){ if (l.home) continue; const bx = box(l); if (homes.some(q => hit(bx, q)) || kept.some(q => big(bx, q))) lblOn.delete(l); else kept.push(bx); }   // nothing ever sits on your town's tag   // only give way when they really pile up
        // still-fading names count as taken space so nothing lands on top of them
        labels.forEach(l => { if (!lblOn.has(l) && l.sp.material.opacity > .08 && frus.containsPoint(l.sp.position)) kept.push(box(l)); });
        if (lblOn.size < 6){
          const cand = labels.filter(l => !lblOn.has(l) && l.sp.material.opacity < .05 && ok(l)).sort((a3, b3) => (a3.seen || 0) - (b3.seen || 0) || (b3.big - a3.big));
          const need = [];
          for (const l of cand){ if (lblOn.size >= 6) break; const bx = box(l); if (kept.some(q => hit(bx, q))) continue;
            if (!l.sp.material.map) drawLabel(l); kept.push(box(l)); lblOn.set(l, lblClock + 3 + lblOn.size * .45); l.seen = lblClock; if (l.hi == null && !l.req) need.push(l);
            if (lblOn.size >= 6 || cand.length > 6) break; }   // one new name per tick, so they come in one after another
          if (need.length) addTemps(need);
        }
      }
      if (lblT === 0){ const miss = [...lblOn.keys()].filter(l => l.hi == null && !l.req); if (miss.length) addTemps(miss); }
      labels.forEach(l => { const want2 = lblOn.has(l) && !l.gone ? 1 : 0, m = l.sp.material; if (want2 && !m.map) drawLabel(l); m.opacity += (want2 - m.opacity) * Math.min(1, dt * 3.5); l.sp.visible = m.opacity > .02 && (l.home || l.home0 || !(window.r3Layers && window.r3Layers.labels === false)); });   // Towns off: only the town you're circling keeps its name
    }

    // ---- the rain field: each radar picture becomes a soft texture; between pictures the rain is slid along
    // the way the storm was moving (estimated by matching one picture to the next) and blended, so it moves smoothly
    const texs = grids.map(g => { const d = new Uint8Array(G * G); for (let i = 0; i < G * G; i++) d[i] = Math.min(255, g[i] * 17);
      const t = new THREE.DataTexture(d, G, G, THREE.RedFormat, THREE.UnsignedByteType); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; });
    const shifts = grids.map((A, k) => {   // best match of picture k+1 against k, in cells (forecast steps are known)
      const B = grids[k + 1]; if (!B) return [0, 0];
      if (k >= nowIdx){ const j = k - nowIdx; return [Math.round(mx * (j + 1)) - Math.round(mx * j), Math.round(my * (j + 1)) - Math.round(my * j)]; }
      return matchShift(A, B);
    });
    // where rain can appear at any moment: every rainy cell, widened by how far storms move
    const reach = 2 + Math.max(...shifts.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y))));
    const any = new Uint8Array(G * G); grids.forEach(g => g.forEach((v, i) => { if (v) any[i] = 1; }));
    const zone = []; for (let y = 0; y < G; y++) for (let x = 0; x < G; x++){
      let hit = 0; for (let dy = -reach; dy <= reach && !hit; dy += 2) for (let dx = -reach; dx <= reach && !hit; dx += 2){ const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < G && xx >= 0 && xx < G && any[yy * G + xx]) hit = 1; }
      if (hit) zone.push(y * G + x);
    }
    const fieldU = { texA: { value: texs[0] }, texB: { value: texs[0] }, mixF: { value: 0 }, shA: { value: new THREE.Vector2() }, shB: { value: new THREE.Vector2() }, halfG: { value: half }, gsz: { value: G } };
    const FIELD = `uniform sampler2D texA; uniform sampler2D texB; uniform float mixF; uniform vec2 shA; uniform vec2 shB; uniform float halfG; uniform float gsz;
      float rainAt(vec2 xz){ vec2 uv = (xz + halfG) / gsz; float a = texture2D(texA, uv - shA).r, b = texture2D(texB, uv + shB).r; return mix(a, b, mixF); }`;

    // clouds: soft puffs (two per cell) that swell, darken and drift with the rain under them
    // one puff = a lumpy cauliflower cluster with ragged, wispy edges and a flatter base (not a ball)
    const puff = document.createElement('canvas'); puff.width = puff.height = 256; { const x = puff.getContext('2d');
      const blob = (cx, cy, r, a) => { const gr = x.createRadialGradient(cx, cy, 0, cx, cy, r); gr.addColorStop(0, `rgba(255,255,255,${a})`); gr.addColorStop(.6, `rgba(255,255,255,${a * .55})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(cx - r, cy - r, r * 2, r * 2); };
      for (let i = 0; i < 70; i++){ const t = Math.random(), ang = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * 82, cx = 128 + Math.cos(ang) * rr * 1.15, cy = 140 + Math.sin(ang) * rr * .62 - (1 - rr / 82) * 26;
        blob(cx, Math.min(cy, 170), 10 + Math.random() * 30 * (1 - rr / 120), .09 + t * .1); }   // big rounded tops in the middle, smaller lumps out to the sides, all sitting on a level base
      const id = x.getImageData(0, 0, 256, 256), d = id.data, hsh = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
      const vnz = (a, b) => { const ia = Math.floor(a), ib = Math.floor(b), fa = a - ia, fb = b - ib, ua = fa * fa * (3 - 2 * fa), ub = fb * fb * (3 - 2 * fb);
        return (hsh(ia, ib) * (1 - ua) + hsh(ia + 1, ib) * ua) * (1 - ub) + (hsh(ia, ib + 1) * (1 - ua) + hsh(ia + 1, ib + 1) * ua) * ub; };
      for (let y = 0; y < 256; y++) for (let x2 = 0; x2 < 256; x2++){ const k = (y * 256 + x2) * 4; let n = 0, amp = .5, f = 1 / 18; for (let o = 0; o < 4; o++){ n += amp * vnz(x2 * f, y * f); amp *= .5; f *= 2.2; }
        const base = 1 - Math.min(1, Math.max(0, (y - 168) / 14));   // the flat-ish underside
        d[k + 3] = Math.min(255, Math.max(0, d[k + 3] * (.45 + n * 1.1) * base - 6)); }   // ragged, wispy edges and holes
      x.putImageData(id, 0, 0); }
    const puffT = new THREE.CanvasTexture(puff);
    // plus a sparse layer over the whole radar circle for the cloud deck (overcast with no rain)
    // the cloud deck covers the whole map (not just the radar circle): a layered noise pattern decides where cloud forms,
    // so partial cover comes out as natural clumps and gaps, and it thins away into the haze at the edges
    const nh = (x, y) => { const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return v - Math.floor(v); };
    const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
      const a = nh(xi, yi), b = nh(xi + 1, yi), c = nh(xi, yi + 1), d = nh(xi + 1, yi + 1); return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy; };
    const seedX = Math.random() * 100, seedY = Math.random() * 100;
    const cover = (x, z) => { let v = 0, amp = .55, f = 1 / 22; for (let o = 0; o < 4; o++){ v += amp * vn(x * f + seedX, z * f + seedY); amp *= .5; f *= 2.1; } return Math.min(1, Math.max(0, (v - .2) / .75)); };
    const deckPts = [], R = half * 1.4;
    for (let z = -R; z <= R; z += 1.4) for (let x = -R; x <= R; x += 1.4){ const r = Math.hypot(x, z); if (r > R) continue; 
      deckPts.push([x + (Math.random() - .5) * 1.4, z + (Math.random() - .5) * 1.4]); }
    // past the radar, out to the edge of the wider map: shown only when there's a satellite picture to say where the cloud is (sparser, bigger puffs)
    const R1 = G * 1.45, farFrom = deckPts.length;
    for (let z = -R1; z <= R1; z += 3.2) for (let x = -R1; x <= R1; x += 3.2){ const r = Math.hypot(x, z); if (r <= R || r > R1) continue; deckPts.push([x + (Math.random() - .5) * 2.6, z + (Math.random() - .5) * 2.6]); }
    const cN = zone.length * 2 + deckPts.length, cPos = new Float32Array(cN * 3), cRnd = new Float32Array(cN), cDk = new Float32Array(cN), cCov = new Float32Array(cN);
    zone.forEach((i, k) => { for (let j = 0; j < 2; j++){ const n2 = k * 2 + j; cPos.set([i % G - half + Math.random(), TOP + Math.random() * .8, Math.floor(i / G) - half + Math.random()], n2 * 3); cRnd[n2] = Math.random(); } });
    deckPts.forEach(([x, z], k) => { const n2 = zone.length * 2 + k, cv = cover(x, z); cPos.set([x, TOP + .2 + (1 - cv) * 1.3 + Math.random() * .6, z], n2 * 3); cRnd[n2] = Math.random(); cDk[n2] = k >= farFrom ? 2 : 1; cCov[n2] = cv; });
    const cY0 = new Float32Array(cN); for (let k = 0; k < cN; k++) cY0[k] = cPos[k * 3 + 1];   // the default heights, for when there's no satellite picture
    const cGeo = new THREE.BufferGeometry(); cGeo.setAttribute('position', new THREE.BufferAttribute(cPos, 3)); cGeo.setAttribute('rnd', new THREE.BufferAttribute(cRnd, 1)); cGeo.setAttribute('dk', new THREE.BufferAttribute(cDk, 1)); cGeo.setAttribute('cov', new THREE.BufferAttribute(cCov, 1)); const cLoc = new Float32Array(cN).fill(1), locAttr = new THREE.BufferAttribute(cLoc, 1); cGeo.setAttribute('loc', locAttr);
    const litU = { value: 1 }, windU = { value: new THREE.Vector2() }, visU = { value: 1 }, visGo = { to: 1, rate: 1, wait: 0 };
    const deckU = { value: 0 }, satU = { value: 0 }, fadeRU = { value: new THREE.Vector2(half * .85, half * 1.35) }, deckGo = { to: 0 };   // 0..1 from the reported cloud cover: overcast fills the sky even where the radar shows no rain   // clouds and rain fade in and out gently around flights
    const cloudMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
      uniforms: { vis: visU, lit: litU, deck: deckU, sat: satU, fadeR: fadeRU, ...fieldU, puff: { value: puffT }, scale: { value: 1 }, flP: { value: new THREE.Vector3(0, -99, 0) }, flA: { value: 0 }, fogC: { value: new THREE.Color('#46597A') }, fogN: { value: 60 }, fogF: { value: 170 } },
      vertexShader: FIELD + `attribute float rnd; attribute float dk; attribute float cov; attribute float loc; uniform float sat; uniform vec2 fadeR; uniform float scale; uniform vec3 flP; uniform float flA; uniform float deck; varying float vI; varying float vD; varying float vR; varying float vF; varying float vC;
        void main(){ float I = rainAt(position.xz); vI = I; vR = dk > .5 ? (rnd - .5) * .06 : rnd;   // deck puffs stay level (flat bases), rain puffs turn freely
          float dl = deck * loc;   // loc: how cloudy the forecast is at this spot (nearby towns), deck: fades it in
          float th = dl * mix(.55, .95, sat);   // the cloudier it is, the more of the pattern fills in (with satellite pictures, it follows them closely)
          float D = dl * smoothstep(th + .06, th - .06, cov) * (1.0 - smoothstep(fadeR.x, fadeR.y, length(position.xz) + (cov - .5) * 14.0 + (rnd - .5) * 4.0));   // a ragged edge, never a circle
          float C = dk > .5 ? D * .3 : I; vC = C;   // deck puffs follow the cloud cover; rain puffs follow the radar (full overcast stays a touch see-through)
          vec3 p = position; p.y += I * 1.6 + rnd * .4;
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; vD = -mv.z;
          vec3 dd = position - flP; vF = flA * exp(-dot(dd.xz, dd.xz) / 40.0);
          gl_PointSize = C < .03 ? 0.0 : min(900.0, (dk > .5 ? (3.0 + rnd * 1.4 + (1.0 - cov) * 1.8) * (dk > 1.5 ? 1.9 : 1.0) : 2.2 + C * 3.4 + rnd * 1.2) * scale / max(.5, vD)); }`,
      fragmentShader: `uniform float vis; uniform float lit; uniform float deck; uniform sampler2D puff; uniform vec3 fogC; uniform float fogN; uniform float fogF; varying float vI; varying float vD; varying float vR; varying float vF; varying float vC;
        void main(){ vec2 uv = gl_PointCoord; float c = cos(vR * 6.28), s2 = sin(vR * 6.28); uv = mat2(c, -s2, s2, c) * (uv - .5) + .5;
          float a = texture2D(puff, uv).a * smoothstep(.03, .18, vC); if (a < .01) discard;
          vec3 col = mix(vec3(.93,.95,.98), vec3(.30,.33,.40), smoothstep(.1, .75, vI)); col = mix(col, vec3(.70,.73,.79), deck * deck * .5 * (1.0 - smoothstep(.1, .75, vI))); col *= (.74 + .26 * (1.0 - gl_PointCoord.y));   // lit from above, shaded flat bases; overcast reads grey
          col *= vec3(1.0, .99, .97) * (.3 + .7 * lit); col = mix(col, vec3(.9,.93,1.0) * 2.4, clamp(vF * 1.2, 0.0, 1.0));
          float f = clamp((vD - fogN) / (fogF - fogN), 0.0, 1.0); gl_FragColor = vec4(mix(col, fogC, f), a * 1.25 * (1.0 - f) * vis); }` });
    const clouds = new THREE.Points(cGeo, cloudMat); clouds.frustumCulled = false; clouds.renderOrder = 2; scene.add(clouds);

    // ---- real 3D cloud: light is traced through a block of sky, so clouds have solid sunlit tops, flat grey bases,
    // soft wispy edges and shade themselves. The forecast/satellite cover decides where (and how high) cloud forms;
    // a tiling 3D noise gives it its billowing shape; rain cells grow tall, dark storm cloud.
    const volOn = false;   // 3D ray-marched cloud: switched off (the puff clouds look better)
    const VS = 128, VE = G * 1.45, vD = new Uint8Array(VS * VS * 4), vAcc = new Float32Array(VS * VS * 3);
    const volT = new THREE.DataTexture(vD, VS, VS, THREE.RGBAFormat); volT.magFilter = volT.minFilter = THREE.LinearFilter; volT.needsUpdate = true;
    const volU = { vol: { value: volT }, nz: { value: null }, VE: { value: VE }, yR: { value: new THREE.Vector2(TOP - 1, TOP + 8) }, steps: { value: onTV ? 20 : /Mobi|iPhone|iPad|Android/.test(navigator.userAgent) ? 30 : 44 },
      sun: { value: new THREE.Vector3(0, 1, 0) }, t: { value: 0 }, deck: deckU, sat: satU, fadeR: fadeRU, lit: litU, vis: visU, wind: windU,
      fogC: cloudMat.uniforms.fogC, fogN: cloudMat.uniforms.fogN, fogF: cloudMat.uniforms.fogF, flP: cloudMat.uniforms.flP, flA: cloudMat.uniforms.flA, ...fieldU };
    let volMesh = null;
    function buildVol(){
      if (!volMesh) return; vAcc.fill(0); let lo = 1e9, hi = -1e9; const sc = VS / (2 * VE);
      for (let k = zone.length * 2; k < cN; k++){ const am = cLoc[k]; const x = cPos[k * 3], y = cPos[k * 3 + 1] - cRnd[k] * .6, z = cPos[k * 3 + 2];
        const fx = (x + VE) * sc - .5, fz = (z + VE) * sc - .5, ix = Math.round(fx), iz = Math.round(fz);
        for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++){ const X = ix + dx, Z = iz + dz; if (X < 0 || Z < 0 || X >= VS || Z >= VS) continue;
          const w = Math.exp(-((X - fx) ** 2 + (Z - fz) ** 2) / 1.6), i = (Z * VS + X) * 3; vAcc[i] += w * am; vAcc[i + 1] += w * y; vAcc[i + 2] += w; } }
      for (let i = 0; i < VS * VS; i++){ const w = vAcc[i * 3 + 2], am = w > .05 ? vAcc[i * 3] / w : 0, b = w > .05 ? vAcc[i * 3 + 1] / w : TOP + 1;
        vD[i * 4] = Math.round(Math.min(1, am) * 255); vD[i * 4 + 1] = Math.round(Math.min(1, Math.max(0, b / 64)) * 255); vD[i * 4 + 3] = 255;
        if (am > .03){ lo = Math.min(lo, b); hi = Math.max(hi, b); } }
      volT.needsUpdate = true; if (lo > hi){ lo = TOP; hi = TOP + 1; }
      const y0 = Math.max(.5, lo - 2.5), y1 = hi + 6.5 + (zone.length ? 7.5 : 0); volU.yR.value.set(y0, y1); volMesh.position.y = (y0 + y1) / 2; volMesh.scale.y = y1 - y0;
    }
    if (volOn){
      volU.nz.value = cloudNoise3();
      volMesh = new THREE.Mesh(new THREE.BoxGeometry(2 * VE, 1, 2 * VE), new THREE.ShaderMaterial({ uniforms: volU, transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.FrontSide,
        vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
        fragmentShader: FIELD + `
          precision highp sampler3D;
          uniform sampler2D vol; uniform sampler3D nz; uniform float VE; uniform vec2 yR; uniform float steps; uniform vec3 sun; uniform float t; uniform float deck; uniform float sat; uniform vec2 fadeR;
          uniform float lit; uniform float vis; uniform vec2 wind; uniform vec3 fogC; uniform float fogN; uniform float fogF; uniform vec3 flP; uniform float flA;
          varying vec3 vW; float gH; float gI;
          float dens(vec3 p){
            vec4 m = texture2D(vol, (p.xz + VE) / (2.0 * VE));
            float I = (abs(p.x) < halfG && abs(p.z) < halfG) ? rainAt(p.xz) : 0.0; gI = I;
            float amt = m.r * deck * (1.0 - smoothstep(fadeR.x, fadeR.y, length(p.xz)));
            float st = smoothstep(.05, .55, I), tw = smoothstep(.45, .9, I); amt = max(amt, st * .8);   // rain under it: more cloud; heavy rain: a towering storm
            if (amt < .025) { gH = -1.0; return 0.0; }
            float base = m.g * 64.0 - st * 1.2, hk = smoothstep(16.0, 26.0, base) * (1.0 - st);   // hk: high, icy cloud (above ~5 km) is a thin, see-through veil, not a heap
            float th = mix(mix(2.2, 5.5, amt) + tw * 7.0, 1.3, hk), h = (p.y - base) / th; gH = h;
            if (h < 0.0 || h > 1.0) return 0.0;
            float prof = smoothstep(0.0, .07, h) * smoothstep(1.0, .4, h);   // flat base, rounded billowing top
            vec3 q = vec3(p.x * .05 * (1.0 - hk * .45), p.y * .085, p.z * .05 * (1.0 - hk * .2)) + vec3(wind.x, 0.0, wind.y) * t * .01;
            float n = texture(nz, q).r, c = clamp(amt * mix(.9, 1.08, sat), 0.0, 1.0);
            float s = clamp((n * prof - (1.0 - c)) / max(c, .06), 0.0, 1.0); if (s <= 0.0) return 0.0;
            float dn = texture(nz, q * 2.4 + vec3(.31, .17, .73)).g, er = (1.0 - dn) * .3 * (1.0 - h * .5);   // the edges eaten into wisps
            return clamp((s - er) / (1.0 - er), 0.0, 1.0) * (1.0 - hk * .8);
          }
          float hg(float c, float g){ float g2 = g * g; return (1.0 - g2) / pow(1.0 + g2 - 2.0 * g * c, 1.5); }
          void main(){
            vec3 ro = cameraPosition, rd = normalize(vW - ro), iv = 1.0 / rd;
            vec3 a0 = (vec3(-VE, yR.x, -VE) - ro) * iv, a1 = (vec3(VE, yR.y, VE) - ro) * iv, tn = min(a0, a1), tx = max(a0, a1);
            float ta = max(max(tn.x, tn.y), max(tn.z, 0.0)), tb = min(min(tx.x, tx.y), tx.z);
            if (tb <= ta) discard; tb = min(tb, ta + fogF);
            float qs = min(1.45, 40.0 / steps), jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));   // smooth dither, no grain
            float cs = dot(rd, sun), ph = mix(hg(cs, .6), hg(cs, -.25), .35) * .55 + .25;
            vec3 sunC = vec3(1.0, .95, .86) * (.2 + 1.5 * lit * smoothstep(-.05, .15, sun.y)), skyC = mix(vec3(.16, .19, .27), vec3(.5, .58, .72), lit);
            float T = 1.0, fh = -1.0, tt = ta + clamp(ta * .008, .22, 1.5) * qs * jit; vec3 L = vec3(0.0);
            for (int i = 0; i < 160; i++){
              if (tt > tb || T < .02) break;
              float dt0 = clamp(tt * .008, .22, 1.5) * qs;   // finer steps up close, longer ones far away
              vec3 p = ro + rd * tt; float d = dens(p) * smoothstep(1.0, 7.0, tt);   // thin out right in front of the camera, so cloud never smears across the screen
              if (d > .002){
                if (fh < 0.0) fh = tt; float h = gH, I = gI, sig = d * 3.2;
                float ld = 0.0; for (int j = 1; j <= 3; j++) ld += dens(p + sun * (float(j) * 1.1));
                float Tl = exp(-ld * 1.1 * 2.4), pw = 1.0 - exp(-d * 6.0), dark = smoothstep(.15, .85, I);
                vec3 S = sunC * Tl * ph * (.6 + .8 * pw) + skyC * (.45 + .55 * clamp(h, 0.0, 1.0));   // sunlit tops, sky-lit sides, grey bases
                S *= mix(1.0, .32, dark); S += vec3(.9, .93, 1.0) * 3.0 * flA * exp(-dot(p.xz - flP.xz, p.xz - flP.xz) / 40.0);
                float a = exp(-sig * dt0); L += T * (1.0 - a) * S; T *= a; tt += dt0;
              } else tt += gH < 0.0 ? dt0 * 2.5 : dt0 * 1.4;   // clear sky: hurry on
            }
            if (T > .996) discard;
            float f = fh < 0.0 ? 0.0 : clamp((fh - fogN) / (fogF - fogN), 0.0, 1.0), al = (1.0 - T) * vis;
            vec3 cc = (1.0 - exp(-L * 1.35)) * 1.02;   // soft roll-off so bright tops keep their shape instead of going flat white
            gl_FragColor = vec4(mix(cc, fogC * (1.0 - T), f) * vis, al);
          }` }));
      volMesh.frustumCulled = false; volMesh.renderOrder = 2; window.r3Vol = { u: volU, cam }; scene.add(volMesh); clouds.visible = false; buildVol();
    }

    // rain: streaks spread over the zone; each one shows when the field under it is wet enough
    const per = Math.max(2, Math.min(16, Math.floor(80000 / Math.max(1, zone.length))));
    const N = zone.length * per, pos = new Float32Array(N * 6), seed = new Float32Array(N * 6);
    zone.forEach((i, k) => { for (let j = 0; j < per; j++){ const d = k * per + j, x = i % G - half + Math.random(), z = Math.floor(i / G) - half + Math.random(), ph = Math.random(), r = Math.random();
      for (let t = 0; t < 2; t++){ pos.set([x, t, z], (d * 2 + t) * 3); seed.set([ph, t, r], (d * 2 + t) * 3); } } });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
      uniforms: { ...fieldU, vis: visU, lit: litU, wind: windU, t: { value: 0 }, top: { value: TOP }, fogC: { value: new THREE.Color('#46597A') }, fogN: { value: 60 }, fogF: { value: 170 } },
      vertexShader: FIELD + `attribute vec3 seed; uniform float t; uniform float top; uniform vec2 wind; varying float vV; varying float vI; varying float vD;
        void main(){ float I = rainAt(position.xz); vI = I; vV = step(seed.z, I * 1.7 - .04);
          float sp = 10.0 + seed.z * 6.0; float y = top - mod(seed.x * top + t * sp, top); vec3 p = vec3(position.x, y + seed.y * (.35 + I * .45), position.z); p.xz += wind * (top - p.y);
          vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; vD = -mv.z; }`,
      fragmentShader: `uniform float vis; uniform float lit; varying float vV; varying float vI; varying float vD; uniform vec3 fogC; uniform float fogN; uniform float fogF;
        void main(){ if (vV < .5) discard; vec3 c = mix(vec3(.78,.86,1.0), vec3(.45,.62,1.0), vI) * (.45 + .55 * lit); float f = clamp((vD - fogN) / (fogF - fogN), 0.0, 1.0);
          gl_FragColor = vec4(mix(c, fogC, f), .7 * (1.0 - f) * smoothstep(.04, .6, vD) * vis); }` });
    const rain = new THREE.LineSegments(geo, mat); rain.frustumCulled = false; scene.add(rain);
    // share the field uniforms between clouds and rain
    ['texA','texB','mixF','shA','shB'].forEach(k => mat.uniforms[k] = cloudMat.uniforms[k]);

    // thunderstorm-strength cells (about 20 mm/h or heavier) in each picture: where flashes can happen
    const strong = grids.map(g => { const a4 = []; g.forEach((l, i) => { if (l >= 9) a4.push(i); }); return a4; });
    let flNext = 1, flT = -1; const flPos = new THREE.Vector3(), rmQ = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
    function tickLightning(dt){
      const U = cloudMat.uniforms, list = strong[Math.min(Math.round(ft), strong.length - 1)];
      if (flT >= 0){ flT += dt; const t2 = flT;
        if (rmQ && rmQ.matches){ U.flA.value = t2 < .25 ? t2 / .25 * .4 : Math.max(0, .4 - (t2 - .25) * .8); if (t2 > .75){ flT = -1; U.flA.value = 0; flNext = Math.max(flNext, 3); } return; }   // reduced motion: one soft glow, no strobe, never more than one every 3 s
        U.flA.value = t2 < .08 ? 1 : t2 < .16 ? .25 : t2 < .26 ? .9 : Math.max(0, .9 - (t2 - .26) * 5); if (t2 > .5){ flT = -1; U.flA.value = 0; } return; }
      if (realL){ tickRealL(dt); return; }   // real detected strikes replace the made-up storm flashes
      flNext -= dt; if (flNext > 0 || !list || !list.length) return;
      const i = list[Math.floor(Math.random() * list.length)]; flPos.set(i % G - half + Math.random(), TOP + 1, Math.floor(i / G) - half + Math.random());
      U.flP.value.copy(flPos); flT = 0; thunder(flPos); flNext = .8 + Math.random() * (list.length > 40 ? 2 : 5);
    }
    const cents = grids.map(g => { let x = 0, z = 0, w = 0; g.forEach((l, i) => { if (l){ const q2 = l * l; x += (i % G - half + .5) * q2; z += (Math.floor(i / G) - half + .5) * q2; w += q2; } }); return w ? new THREE.Vector3(x / w, 0, z / w) : null; });
    const centAt = ft => { const k = Math.floor(ft), f = ft - k, a = cents[k], b = cents[Math.min(k + 1, cents.length - 1)] || a; return a && b ? a.clone().lerp(b, f) : (a || b); };
    let lastLabel = '';
    let tlT = 0;   // the moment the timeline is showing (seconds), for the wide radar
    function show(ft){
      const k = Math.min(Math.floor(ft), frames.length - 1), f = ft - k, k2 = Math.min(k + 1, frames.length - 1), [sx, sy] = shifts[k];
      const U = cloudMat.uniforms; U.texA.value = texs[k]; U.texB.value = texs[k2]; U.mixF.value = k2 === k ? 0 : f;
      U.shA.value.set(sx * f / G, sy * f / G); U.shB.value.set(sx * (1 - f) / G, sy * (1 - f) / G); if (k2 === k) U.shB.value.set(0, 0);
      tlT = frames[k].t + (frames[k2].t - frames[k].t) * f; const tt = new Date(tlT * 1000), ago = Math.round((Date.now() - tt) / 60000);
      const label = `${hm(tt)} · ${ago < 8 ? 'latest' : ago + ' min ago'}`;
      if (!lastLabel){ const tf = t => hm(new Date(t * 1000));
        const np = (nowIdx / (frames.length - 1) * 100).toFixed(1);
        document.getElementById('r3Time').innerHTML = `<span class="r3tl"><button class="r3tl-pp" id="r3TlPP" type="button"></button><span>${tf(frames[0].t)}</span><i id="r3TlI" role="slider" tabindex="0" aria-label="Radar time: drag to choose a moment" aria-valuemin="0" aria-valuemax="${frames.length - 1}"><b id="r3TlBar"></b><u style="left:${np}%"></u><s style="left:${np}%"></s></i><span>${tf(frames[frames.length - 1].t)}</span><em id="r3TlTag"></em></span>`; lastLabel = ''; if (window.r3TlPaint) window.r3TlPaint(); }
      const bar = document.getElementById('r3TlBar'); if (bar){ bar.style.width = (ft / Math.max(1, frames.length - 1) * 100).toFixed(1) + '%'; bar.classList.toggle('fc', ft > nowIdx + .02); }
      const tag = document.getElementById('r3TlTag'); if (tag){ const tx = ft > nowIdx + .02 ? 'Forecast' : ft > nowIdx - .3 ? 'Now' : 'Past'; if (tag.textContent !== tx){ tag.textContent = tx; tag.className = tx.toLowerCase(); } }
      document.getElementById('r3Slider').value = ft;
      if (label !== lastLabel){ lastLabel = label; const ti = document.getElementById('r3TlI'); if (ti){ ti.setAttribute('aria-valuenow', ft.toFixed(1)); ti.setAttribute('aria-valuetext', `${label}${ft > nowIdx + .02 ? ', forecast' : ''}`); } }
    }

    // camera: automatic drone moves (default) or free flying. Touching the view switches to free flying.
    const fc = { x: px, z: pz, lat: here.lat, lon: here.lon, name: null }, fc3 = new THREE.Vector3(px, 1.5, pz);
    let cx = 0, cz = 0, wsum = 0; grids[grids.length - 1].forEach((l, i) => { if (l){ const wgt = l * l; cx += (i % G - half) * wgt; cz += (Math.floor(i / G) - half) * wgt; wsum += wgt; } });
    const dir = wsum ? new THREE.Vector3(cx / wsum - px, 0, cz / wsum - pz) : new THREE.Vector3(0, 0, -1);
    if (dir.length() < 1) dir.set(0, 0, -1); dir.normalize();
    const sv = { on: false, yaw: 0, pitch: .15, x: 0, z: 0 };
    const live = { on: false, hd: 0, pitch: 0 };   // phone-pointing state (declared early: the orbit camera reads it)
    const orb = { follow: true, x: 0, z: 0, R: 30, Y: 14, tR: 30, tY: 14, spin: .12 };   // what auto-orbit circles: the pinned town, or wherever you let go
    let orbA = null; const orbFromCam = () => { if (cam) orbA = Math.atan2(cam.position.z - fc.z, cam.position.x - fc.x); };
    function placeFocus(x, z, k = 1){   // pin, dot and orbit centre at a point; k = how far the beam reaches down (0 = tucked into the dot)
      fc.x = x; fc.z = z; fc3.set(x, hAt(x, z) + 1.5, z);
      const g1 = hAt(x, z), L = (TOP + 2 - g1) * Math.max(.001, k); pin.scale.y = L / (TOP + 2); pin.position.set(x, TOP + 2 - L / 2, z); dot.position.x = x; dot.position.z = z;
    }
    // choosing a place flies there: an eased glide that rises a little on long trips, so the ground has time to load on the way
    let flight = null;
    let pinBall = null; const flight0 = { lat: 0, lon: 0 };
    function setFocus(o){ if (flight && Math.hypot(flight.x1 - o.x, flight.z1 - o.z) < .05) return;   // already flying there
      setTimeout(() => { try { updateEta(); } catch {} }, 0); sv.on = false; flight0.lat = fc.lat; flight0.lon = fc.lon; if (!orb.follow){ orb.follow = true; orb.Y = cam ? cam.position.y : 14; orb.R = cam ? Math.max(4, Math.hypot(cam.position.x - fc.x, cam.position.z - fc.z)) : 30; } if (mode !== 'orbit') setMode('orbit');
      fc.lat = o.lat; fc.lon = o.lon; fc.name = o.name || null;
      labels.forEach(l => { const was = l.home; l.home = o.name ? l.name === o.name : l.home0; if (was !== l.home && l.sp.material.map) drawLabel(l); });
      const c = rainC(); dir.set(c.x - o.x, 0, c.z - o.z); if (dir.length() < 1) dir.set(0, 0, -1); dir.normalize();
      const d = Math.hypot(o.x - fc.x, o.z - fc.z);
      if (d < .05 || !cam || rideOn()){ placeFocus(o.x, o.z); if (!rideOn()) orbFromCam(); return; }   // riding: the plane, balloon or spaceship flies you there instead
      const km0 = kmBetween({ lat: flight0.lat, lon: flight0.lon }, o); if (!pinBall){ pinBall = kmBall(); scene.add(pinBall); } pinBall.setText(kmTxt(km0)); pinBall.material.opacity = 1; pinBall.visible = true;
      flight = { arc: 0, km: km0, hold: 1.1, x0: fc.x, z0: fc.z, x1: o.x, z1: o.z, t: 0, dur: Math.max(3, Math.min(7, 2.2 + d / 8)), lift: Math.min(14, d * .35), d0: dist };
      glide = null;
    }
    function tickFlight(dt){
      if (pinBall && !flight && pinBall.visible){ pinBall.material.opacity -= dt * 2; if (pinBall.material.opacity <= 0) pinBall.visible = false; }
      if (!flight) return; const f = flight, R = .6; if (f.hold > 0){ f.hold -= dt; const gl = hAt(fc.x, fc.z); pinBall.position.set(fc.x, Math.min(dot.position.y, gl + Math.max(.05, (cam.position.y - gl) * .7)), fc.z); return; } f.t += dt;   // beam pulls up into the dot, the dot travels, then the beam shoots down onto the town
      const u = Math.min(1, Math.max(0, (f.t - R) / f.dur)), e = u < .5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
      const k = f.t < R ? 1 - f.t / R : f.t < R + f.dur ? 0 : Math.min(1, (f.t - R - f.dur) / R), kk = k * k * (3 - 2 * k);
      const ox = fc.x, oz = fc.z; placeFocus(f.x0 + (f.x1 - f.x0) * e, f.z0 + (f.z1 - f.z0) * e, kk); flight.arc = Math.sin(Math.PI * e) * f.lift;
      { const gl = hAt(fc.x, fc.z); pinBall.position.set(fc.x, Math.min(dot.position.y, gl + Math.max(.05, (cam.position.y - gl) * .7)), fc.z); } pinBall.setText(u >= 1 ? '✓' : kmTxt(f.km * (1 - e)));
      if (mode === 'map'){ tgt.x += fc.x - ox; tgt.z += fc.z - oz; dist = f.d0 + flight.arc * 1.6; }
      else if (mode === 'orbit') orbA = Math.atan2(cam.position.z - fc.z, cam.position.x - fc.x);   // keep facing along the way
      if (f.t >= R * 2 + f.dur){ flight = null; placeFocus(f.x1, f.z1, 1); orbFromCam(); }
    }
    const rainC = () => centAt(ft) || cents.find(Boolean) || fc3;   // no rain anywhere: aim at the town you're on
    const kmU = km, mU = 1 / (1000 * kmU);       // scene units per metre across the ground
    const nearTown = p => Math.hypot(p.x - fc.x, p.z - fc.z) < 2.2;
    const minH = p => nearTown(p) || mode === 'map' || orb.R < 4 ? .006 : .3;
    const LIM = half * 1.5, CLIM = half * 4, clampPos = p => { p.x = Math.max(-CLIM, Math.min(CLIM, p.x)); p.z = Math.max(-CLIM, Math.min(CLIM, p.z)); p.y = Math.max(hAt(p.x, p.z) + minH(p), Math.min(560, p.y)); };   // the camera may climb to the Radar height
    const closeUp = { started: false, done: new Set(), list: [] };   // list: the photo patches on the ground, oldest first (only a few kept: phones run out of memory)
    const latOf = z => n - (z + half) / G * (n - s), lonOf = x => w + (x + half) / G * (e - w);
    function loadCloseUpAt(x, z){
      // nearest town name if there is one close by
      let nm = null, bd = 1.2; labels.forEach(l => { const d = Math.hypot(l.x - x, l.z - z); if (d < bd){ bd = d; nm = l.name; } });
      loadCloseUp({ lat: latOf(z), lon: lonOf(x), name: nm || 'This area', grid: true });
    }
    let closeT = 0;
    async function loadCloseUp(spot){
      const at = spot || { lat: fc.lat, lon: fc.lon }, nm = (spot && spot.name) || fc.name || townName;
      const tier = (spot && spot.tier) || 0, gq = [[.04, .05], [.015, .018], [.006, .008], [.003, .004]][tier];
      const key = spot && spot.grid ? (tier + ':' + Math.round(at.lat / gq[0]) + ',' + Math.round(at.lon / gq[1])) : at.lat.toFixed(3) + ',' + at.lon.toFixed(3);
      (closeUp.want || (closeUp.want = new Set())).add(key);
      if (closeUp.done.has(key) || closeUp.busy > 2) return; closeUp.done.add(key); closeUp.started = true; closeUp.busy = (closeUp.busy || 0) + 1;
      const quiet = !!(spot && spot.grid), note = quiet ? { style: {} } : document.getElementById('r3Note');   // sharper photos as you zoom load quietly (no message in the middle of the view)
      note.textContent = tier ? 'Loading sharper photos…' : spot && spot.grid ? 'Loading close-up photos…' : `Loading ${nm} close-up…`; note.style.display = '';
      const R = tier === 3 ? 350 : tier === 2 ? 750 : tier === 1 ? 1700 : spot && spot.grid ? 4000 : 2600, dLat = R / 111320, dLon = R / (111320 * Math.cos(at.lat * Math.PI / 180));
      const b2 = [[at.lat - dLat, at.lon - dLon], [at.lat + dLat, at.lon + dLon]];
      const toX = lon => (lon - w) / (e - w) * G - half, toZ = lat => (n - lat) / (n - s) * G - half;
      try {
      const photo = await groundTexture(b2, tier === 3 ? .25 : tier === 2 ? .5 : tier === 1 ? 1 : spot && spot.grid ? 5 : 3, 0, 'photo', tier ? 1536 : spot && spot.grid ? 1024 : 2048);
      if (!st || stopped){ photo.width = 0; photo.height = 0; return; }   // the map closed while this loaded: give the photo's memory straight back
      const x0 = toX(b2[0][1]), x1 = toX(b2[1][1]), z0 = toZ(b2[1][0]), z1 = toZ(b2[0][0]);
      const pg = new THREE.PlaneGeometry(x1 - x0, z1 - z0, 32, 32), pp = pg.attributes.position;
      for (let i = 0; i < pp.count; i++){ const lx = pp.getX(i) + (x0 + x1) / 2, lz = -pp.getY(i) + (z0 + z1) / 2; pp.setZ(i, hMesh(lx, lz) + .0015); }
      pg.computeVertexNormals();
      const ptex = new THREE.CanvasTexture(photo); ptex.colorSpace = THREE.SRGBColorSpace; ptex.anisotropy = 8;
      const patch = new THREE.Mesh(pg, new THREE.MeshLambertMaterial({ map: ptex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 - tier, polygonOffsetUnits: -tier * 2 }));
      patch.rotation.x = -Math.PI / 2; patch.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2); patch.renderOrder = 1 + tier * .1; scene.add(patch);
      closeUp.list.push({ patch, key });
      // keep a handful of close-ups. Drop the oldest one that isn't needed for the current view first: dropping one still in view made it reload at once,
      // round and round (constant downloading and memory use while zoomed in). A dropped photo's memory is given back straight away
      while (closeUp.list.length > 5){ const want = closeUp.want || new Set(); let i = closeUp.list.findIndex(o => !want.has(o.key)); if (i < 0){ if (closeUp.list.length <= 9) break; i = 0; }
        const o = closeUp.list.splice(i, 1)[0], im = o.patch.material.map.image; scene.remove(o.patch); o.patch.geometry.dispose(); o.patch.material.map.dispose(); o.patch.material.dispose(); if (im && im.getContext){ im.width = 0; im.height = 0; } closeUp.done.delete(o.key); }
      note.textContent = tier ? 'Sharper photos loaded' : spot && spot.grid ? 'Close-up photos loaded' : `${nm}: close-up photos loaded`;
      } catch (err) { note.textContent = `${nm} close-up didn’t load. Zoom out and back in to try again.`; closeUp.done.delete(key); }
      finally { closeUp.busy--; }
      setTimeout(() => { note.style.display = 'none'; }, 3500);
    }
    const ShapeTri = pts3 => THREE.ShapeUtils.triangulateShape(pts3, []);
    // ===== ride along: a plane, a hot-air balloon or a spaceship carries the camera around the place you're looking at, and flies you to the next place you pick (drag still turns the view, pinch still zooms)
    const rideOn = () => { const k = window.r3Ride; return !!k && k !== 'orbit' && orb.follow && !live.on && !flight && mode === 'orbit'; };
    const rideMeshes = {}; let rideK = null, rideT = 0, rideAt = 0, rideA0 = 0, camAng = 0, rideHd = null, rideBank = 0, ridePitch = 0, ufo = null, transit = null, lastP = null, lastFc = null, burnT = 0;
    const trails = [0, 1].map(() => ({ pts: [], geo: null, line: null })); let trailT = 0;
    function rideMesh(k){
      if (rideMeshes[k]) return rideMeshes[k];
      const g = rideModel(k); g.visible = false; scene.add(g); rideMeshes[k] = g;
      if (k !== 'balloon' && !trails[0].line) trails.forEach(tr => { tr.geo = new THREE.BufferGeometry(); tr.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(140 * 3), 3)); tr.geo.setDrawRange(0, 0);
        tr.line = new THREE.Line(tr.geo, new THREE.LineBasicMaterial({ color: 0xFFFFFF, transparent: true, opacity: .4, depthWrite: false })); tr.line.frustumCulled = false; tr.line.visible = false; scene.add(tr.line); });
      return g;
    }
    const angTo = (c, t, f) => c + Math.atan2(Math.sin(t - c), Math.cos(t - c)) * f;
    function rideHide(){ Object.values(rideMeshes).forEach(m => { m.visible = false; }); trails.forEach(tr => { if (tr.line) tr.line.visible = false; tr.pts.length = 0; }); rideK = null; transit = null; lastP = null; }
    function windDir(){ let wx2 = 0, wz2 = 0, wk = 10; try { wx2 = wv.x; wz2 = wv.y; wk = wKmh; } catch {}   // wind arrives a moment after the map opens
      return { d: wx2 * wx2 + wz2 * wz2 > .01 ? new THREE.Vector3(wx2, 0, wz2).normalize() : new THREE.Vector3(1, 0, 0), kmh: wk }; }
    // where each ride is at time tt when it's looking around the focus town
    function pattern(k, tt, now){
      if (k === 'plane'){ const path = t2 => { const a = t2 * .045, r = 7 + 2.2 * Math.sin(t2 * .09); return new THREE.Vector3(fc.x + Math.cos(a) * r, 0, fc.z + Math.sin(a) * r); };
        const P = path(tt), P2 = path(tt + .5); P.y = Math.max(hAt(P.x, P.z), hAt(P2.x, P2.z)) + 1.9 + .3 * Math.sin(tt * .23); return { P, F: P2.sub(P).setY(0).normalize() }; }
      if (k === 'balloon'){ const w2 = windDir(), spd = .05 + Math.min(40, w2.kmh) / 220, s = (tt * spd) % 36, P = new THREE.Vector3(fc.x, 0, fc.z).addScaledVector(w2.d, -3 + s);   // drifts with the real wind, across the town
        P.y = hAt(P.x, P.z) + 1.15 + .14 * Math.sin(tt * .4); return { P, F: w2.d.clone() }; }
      if (!ufo){ const near = labels.filter(l => { const d = Math.hypot(l.x - fc.x, l.z - fc.z); return d > .8 && d < 28; }).sort((a, b) => Math.hypot(a.x - fc.x, a.z - fc.z) - Math.hypot(b.x - fc.x, b.z - fc.z)).slice(0, 4);
        const stops = [{ x: fc.x, z: fc.z }, ...near.map(l => ({ x: l.x, z: l.z }))]; while (stops.length < 3){ const a = stops.length * 2.1; stops.push({ x: fc.x + Math.cos(a) * 6, z: fc.z + Math.sin(a) * 6 }); }
        ufo = { stops, i: 0, ph: 'hover', t: 0, beam: 0 }; }
      const a = ufo.stops[ufo.i], b = ufo.stops[(ufo.i + 1) % ufo.stops.length];
      if (ufo.ph === 'hover') return { P: new THREE.Vector3(a.x, hAt(a.x, a.z) + .9 + .05 * Math.sin(now * 2.2), a.z), F: new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize(), hover: true };
      const T = 2.4 + Math.hypot(b.x - a.x, b.z - a.z) * .1, u = Math.min(1, ufo.t / T), e = u * u * (3 - 2 * u), P = new THREE.Vector3(a.x + (b.x - a.x) * e, 0, a.z + (b.z - a.z) * e);
      P.y = Math.max(hAt(P.x, P.z) + .9, (hAt(a.x, a.z) + hAt(b.x, b.z)) / 2 + .9 + 1.1 * Math.sin(Math.PI * u)); return { P, F: new THREE.Vector3(b.x - a.x, 0, b.z - a.z).normalize(), u };
    }
    function rideCam(){
      const now = performance.now() / 1000, dt = rideAt ? Math.min(.1, now - rideAt) : 0, k = window.r3Ride; rideAt = now;
      if (k !== rideK){ rideHide(); rideK = k; rideT = Math.random() * 40; rideA0 = orbA; rideHd = null; ufo = null; camAng = orbA; lastFc = { x: fc.x, z: fc.z }; }
      const m = rideMesh(k); m.visible = true; const yaw = orbA - rideA0, dist = Math.max(.28, Math.min(9, orb.R * .07));
      // a new place was picked on this map: fly there
      if (lastFc && Math.hypot(fc.x - lastFc.x, fc.z - lastFc.z) > .4 && lastP){ transit = { from: lastP.clone(), t: 0, T: 2.6 + Math.min(9, Math.hypot(fc.x - lastP.x, fc.z - lastP.z) * .09) }; ufo = null; }
      lastFc = { x: fc.x, z: fc.z };
      if (!transit) rideT += dt;
      let { P, F, hover, u } = pattern(k, rideT, now), beam = 0;
      if (transit){ transit.t += dt; const v = Math.min(1, transit.t / transit.T), e = v < .5 ? 2 * v * v : 1 - (-2 * v + 2) ** 2 / 2, to = P.clone(), D = to.clone().sub(transit.from);
        P = transit.from.clone().lerp(to, e); P.y += Math.sin(Math.PI * v) * (1.2 + Math.hypot(D.x, D.z) * .06); const Dh = D.setY(0); if (Dh.lengthSq() > 1e-4) F = Dh.normalize(); hover = false; u = v;
        if (v >= 1) transit = null; }
      else if (k === 'ufo'){ ufo.t += dt; if (ufo.ph === 'hover' && ufo.t > 5.5){ ufo.ph = 'go'; ufo.t = 0; } else if (ufo.ph === 'go' && u >= 1){ ufo.i = (ufo.i + 1) % ufo.stops.length; ufo.ph = 'hover'; ufo.t = 0; } }
      // attitude: planes bank into turns and pitch with the climb; the balloon sways and turns slowly; the saucer spins and leans into its flight
      const hd = Math.atan2(F.x, F.z), vy = lastP && dt > 0 ? (P.y - lastP.y) / dt : 0, sp = lastP && dt > 0 ? Math.hypot(P.x - lastP.x, P.z - lastP.z) / dt : 1;
      if (rideHd != null && dt > 0){ const dh = Math.atan2(Math.sin(hd - rideHd), Math.cos(hd - rideHd)) / dt; rideBank += (Math.max(-.75, Math.min(.75, -dh * 5)) - rideBank) * Math.min(1, dt * 2.2); }
      ridePitch += (Math.max(-.35, Math.min(.35, -Math.atan2(vy, Math.max(.2, sp)))) - ridePitch) * Math.min(1, dt * 2); rideHd = hd;
      m.position.copy(P);
      if (k === 'plane'){ m.rotation.set(0, 0, 0); m.lookAt(P.clone().add(F)); m.rotateX(ridePitch); m.rotateZ(rideBank); camAng = angTo(camAng, Math.atan2(-F.z, -F.x), Math.min(1, dt * 1.8)); }
      else if (k === 'balloon'){ m.rotation.set(Math.sin(now * .5) * .03 + (transit ? .12 : 0), now * .06, Math.sin(now * .7) * .035); camAng = transit ? angTo(camAng, Math.atan2(-F.z, -F.x), Math.min(1, dt * 1.2)) : camAng + dt * .07; }
      else { m.rotation.set(0, now * (hover ? .7 : 2.2), 0); if (!hover){ const lean = .32 * Math.sin(Math.PI * Math.min(1, u || 0)); m.rotateOnWorldAxis(new THREE.Vector3(F.z, 0, -F.x), lean); }
        ufo.beam += ((hover && !transit ? 1 : 0) - ufo.beam) * Math.min(1, dt * 1.6); beam = ufo.beam;
        camAng = hover && !transit ? camAng + dt * .2 : angTo(camAng, Math.atan2(-F.z, -F.x), Math.min(1, dt * 1.4)); }
      m.userData.tick(now, { beam, beamH: (P.y - hAt(P.x, P.z)) / Math.max(.001, m.scale.y), burn: k === 'balloon' && transit ? true : undefined });
      // contrails from the engines (plane) or the hull (spaceship)
      if (trails[0].line){ const show = k !== 'balloon'; trailT += dt;
        const src = k === 'plane' ? m.userData.U.eng.map(v => m.localToWorld(v.clone())) : [m.localToWorld(new THREE.Vector3(0, -.05, 0))];
        trails.forEach((tr, i) => { tr.line.visible = show && !!src[i]; if (!tr.line.visible) return; tr.line.material.color.set(k === 'plane' ? 0xFFFFFF : 0x7FFFE6);
          if (trailT > .1){ tr.pts.unshift(src[i]); if (tr.pts.length > 140) tr.pts.pop(); }
          const ta = tr.geo.attributes.position; tr.pts.forEach((q, j) => ta.setXYZ(j, q.x, q.y, q.z)); ta.needsUpdate = true; tr.geo.setDrawRange(0, tr.pts.length); });
        if (trailT > .1) trailT = 0; }
      lastP = P.clone();
      const up = k === 'balloon' ? .2 : .26, ca = camAng + yaw, cp = new THREE.Vector3(P.x + Math.cos(ca) * dist, P.y + dist * up, P.z + Math.sin(ca) * dist);
      return [cp, new THREE.Vector3(P.x + F.x * dist * .2, P.y - (k === 'balloon' ? .1 : 0) * dist + (k === 'balloon' ? .25 : 0), P.z + F.z * dist * .2)];
    }
    // aircraft look like what they are: the type code from the transponder picks the shape, the airline (from the callsign) picks the tail colours
    const PCAT = t => { t = (t || '').toUpperCase();
      if (/^(B74|A38|A34|IL96|A124|C5M?$)/.test(t)) return 'quad';
      if (/^(B77|B78|B76|A33|A35|A30|A310$|MD11|DC10|C17$|A400|K35|KC)/.test(t)) return 'wide';
      if (/^(E1[79]|E2|E7|E9|E19|E29|E75|E170|E190|E195)/.test(t)) return 'ejet';   // Embraer jets: engines under the wings
      if (/^(CRJ|F100|F70|BA46|B46|RJ|E135|E145|E35L)/.test(t)) return 'regjet';
      if (/^(DH8|AT4|AT7|AT5|SF34|SW3|SW4|B190|JS3|D328|F50|E120|SB20|C27J|C130|DHC6|BE20|BE30|B350|PC12|C208|PC6|DHC2|GA8|AN2)/.test(t)) return /^(PC12|C208|PC6|DHC2|GA8|AN2)$/.test(t) ? 'single' : /^(BE20|BE30|B350|SW3|SW4|B190|JS3)/.test(t) ? 'twinprop' : 'turboprop';
      if (/^(R22|R44|R66|EC|AS3|AS5|AS6|B06|B407|B412|B429|AW|A109|A139|A169|BK17|S76|S92|H1|H2|MD5|MD9|UH|NH90|EH10|BO10|GAZL|CH)/.test(t)) return 'heli';
      if (/^(C25|C5|C6|C7|CL3|CL6|GLF|GL5|GL6|GL7|GLEX|LJ|E5|E3|PC24|FA|F2TH|F900|HA4|H25|PRM|SF50|EA50|C680|C700|BE40)/.test(t)) return 'bizjet';
      if (/^(BE58|BE55|BE76|PA3|PA44|PA23|C310|C340|C402|C404|C414|C421|P68|DA42|DA62|BN2|TB20?$)/.test(t)) return 'twinprop';
      if (/^(C1|C2|PA2|PA1|PA4|SR2|DA4|DA2|BE3|BE2|M20|RV|TB|AA5|G115|CT|J3|CUB|P28|P32|TAMP|GLID|ULAC|A5|S22)/.test(t)) return 'light';
      return t ? 'narrow' : 'narrow'; };
    const LIV = { QFA: [0xFFFFFF, 0xE40000], QLK: [0xFFFFFF, 0xE40000], QJE: [0xFFFFFF, 0xE40000], JST: [0xFFFFFF, 0xFF6A13], VOZ: [0xFFFFFF, 0xCC0033], VA: [0xFFFFFF, 0xCC0033],
      RXA: [0xFFFFFF, 0xD6001C], ANZ: [0x1A1A1A, 0x1A1A1A], SIA: [0xFFFFFF, 0x1D2F6F], UAE: [0xFFFFFF, 0xD71A21], CPA: [0xFFFFFF, 0x006564], QTR: [0xFFFFFF, 0x5C0632],
      ETD: [0xEFE6D2, 0xB08C4B], CES: [0xFFFFFF, 0x1A4E8A], CSN: [0xFFFFFF, 0x4A90C8], AXM: [0xFFFFFF, 0xE4002B], MAS: [0xFFFFFF, 0x0A2463], GIA: [0xFFFFFF, 0x0E5C8D],
      UAL: [0xFFFFFF, 0x002244], DAL: [0xFFFFFF, 0x1B365D], AAL: [0xC8CDD2, 0x0078D2], FDX: [0xFFFFFF, 0x4D148C], UPS: [0x4A2C1A, 0x4A2C1A], TGW: [0xFFFFFF, 0xFFD400],
      AIC: [0xFFFFFF, 0xC8102E], THA: [0xFFFFFF, 0x5B2C83], JAL: [0xFFFFFF, 0xD7001A], ANA: [0xFFFFFF, 0x13448F], KAL: [0xC4E1F2, 0x1D5AA8], PAL: [0xFFFFFF, 0x0038A8],
      FJI: [0xFFFFFF, 0x0F5C7A], NZM: [0xFFFFFF, 0x1A1A1A], RFDS: [0xFFFFFF, 0xC8102E], FD: [0xFFFFFF, 0xC8102E], POL: [0x1E3A8A, 0xFFFFFF], RSCU: [0xFFFFFF, 0xC8102E],
      ASY: [0x9AA08A, 0x9AA08A], RAAF: [0x9AA08A, 0x9AA08A] };
    const livery = (cs, cat) => { const k = (cs || '').toUpperCase(); const hit = LIV[k.slice(0, 4)] || LIV[k.slice(0, 3)] || LIV[k.slice(0, 2)];
      if (hit) return hit; if (cat === 'heli') return [0xF2C230, 0x2A2F38]; if (cat === 'light' || cat === 'single') return [0xFFFFFF, 0x2F6FB5]; return [0xF4F6F8, 0x8A97A8]; };
    const PMODEL = {}, pMats = new Map();
    const pmat = c => { if (!pMats.has(c)) pMats.set(c, new THREE.MeshLambertMaterial({ color: c })); return pMats.get(c); };
    const ensureLight = (() => { let done = false; return () => { if (done) return; done = true; const hl = new THREE.HemisphereLight(0xffffff, 0x445566, 1.6); hl.userData.planes = true; scene.add(hl); }; })();
    function pModel(cat){
      if (PMODEL[cat]) return PMODEL[cat]; const parts = [];   // [geometry, 'body' | 'tail' | 'dark' | 'glass' | 'rotor' | 'prop']
      const lathe = (pts, nseg = 14) => { const g = new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), nseg); g.rotateX(Math.PI / 2); return g; };
      const fus = (L, R, nose = .12, tail = .22) => lathe([[0, -L / 2], [R * .35, -L / 2 + .02], [R * .8, -L / 2 + L * tail * .6], [R, -L / 2 + L * tail], [R, L / 2 - L * nose], [R * .8, L / 2 - L * nose * .45], [R * .4, L / 2 - .01], [0, L / 2]], 22);
      const wing = (span, root, tip, sweep, z, y = 0, th = .02) => { const sh = new THREE.Shape([new THREE.Vector2(0, root / 2 + z), new THREE.Vector2(span / 2, z - sweep + tip / 2), new THREE.Vector2(span / 2, z - sweep - tip / 2), new THREE.Vector2(0, z - root / 2), new THREE.Vector2(-span / 2, z - sweep - tip / 2), new THREE.Vector2(-span / 2, z - sweep + tip / 2)]);
        const g = new THREE.ExtrudeGeometry(sh, { depth: th, bevelEnabled: false }); g.rotateX(Math.PI / 2); g.translate(0, y + th / 2, 0); return g; };
      const fin = (h, root, z, y, sweep = .08) => { const sh = new THREE.Shape([new THREE.Vector2(z + root / 2, y), new THREE.Vector2(z - sweep + root * .2, y + h), new THREE.Vector2(z - sweep - root * .25, y + h), new THREE.Vector2(z - root / 2, y)]);
        const g = new THREE.ExtrudeGeometry(sh, { depth: .015, bevelEnabled: false }); g.rotateY(-Math.PI / 2); g.translate(.0075, 0, 0); return g; };
      const cyl = (r, l, x, y, z, seg = 10) => { const g = new THREE.CylinderGeometry(r, r * .9, l, seg); g.rotateX(Math.PI / 2); g.translate(x, y, z); return g; };
      const disc = (r, x, y, z) => { const g = new THREE.CircleGeometry(r, 16); g.translate(x, y, z); return g; };
      if (cat === 'ejet') return (PMODEL[cat] = pModel('narrow'));
      if (cat === 'quad' || cat === 'wide' || cat === 'narrow'){
        const big = cat !== 'narrow', L = big ? 1.25 : 1, R = big ? .075 : .055;
        parts.push([fus(L, R), 'fus'], [wing(big ? 1.3 : 1.05, .3, .07, big ? .28 : .22, .02, -R * .5), 'body'], [wing(big ? .48 : .38, .14, .05, .1, -L / 2 + .1, R * .1, .012), 'body'], [fin(big ? .24 : .2, .2, -L / 2 + .1, R * .6), 'tail']);
        const eng = cat === 'quad' ? [.22, .4] : [big ? .26 : .19]; eng.forEach(x => [1, -1].forEach(sd => { const er = big ? .04 : .03, el = big ? .14 : .11, ey = -R * .5 - .045, ez = .1 - x * .45; parts.push([cyl(er, el, x * sd, ey, ez), 'nac'], [disc(er * .82, x * sd, ey, ez + el / 2 + .001), 'dark']); }));
        if (cat === 'quad') parts.push([lathe([[0, .18], [R * .7, .26], [R * .8, .4], [R * .4, .5], [0, .52]]).translate(0, R * .55, 0), 'body']);   // the 747's hump
      } else if (cat === 'regjet' || cat === 'bizjet'){
        const L = cat === 'regjet' ? .85 : .55, R = cat === 'regjet' ? .045 : .035;
        parts.push([fus(L, R, .14), 'fus'], [wing(cat === 'regjet' ? .85 : .6, .22, .06, .14, .03, -R * .5), 'body'], [fin(.16, .16, -L / 2 + .09, R * .6, .1), 'tail'],
          [wing(cat === 'regjet' ? .3 : .24, .09, .04, .05, -L / 2 + .04, R * .6 + .14, .01), 'tail']);   // T-tail
        [1, -1].forEach(sd => parts.push([cyl(.026, .12, (R + .03) * sd, R * .4, -L / 2 + .17), 'nac'], [disc(.021, (R + .03) * sd, R * .4, -L / 2 + .231), 'dark']));   // engines on the back
      } else if (cat === 'turboprop' || cat === 'twinprop'){
        const high = cat === 'turboprop', L = high ? .8 : .5, R = high ? .045 : .032;
        parts.push([fus(L, R, .16), 'fus'], [wing(high ? .95 : .62, .13, .07, .02, .06, high ? R * .95 : -R * .5, .016), 'body'], [fin(.15, .15, -L / 2 + .08, R * .6, .06), 'tail'],
          [wing(high ? .3 : .22, .08, .05, .02, -L / 2 + .05, high ? R * .6 + .13 : R * .3, .01), high ? 'tail' : 'body']);
        [1, -1].forEach(sd => { const x = (high ? .2 : .15) * sd, y = high ? R * .7 : -R * .3; parts.push([cyl(.026, .17, x, y, .1), 'dark'], [disc(.075, x, y, .19), 'prop']); });
      } else if (cat === 'single' || cat === 'light'){
        const L = cat === 'single' ? .5 : .38, R = cat === 'single' ? .035 : .028, high = true;
        parts.push([fus(L, R, .22, .3), 'fus'], [wing(cat === 'single' ? .62 : .5, .09, .07, 0, .05, high ? R * .95 : -R * .5, .012), 'body'], [fin(.1, .09, -L / 2 + .05, R * .6, .04), 'tail'],
          [wing(.18, .06, .04, .01, -L / 2 + .03, R * .3, .008), 'body'], [disc(.055, 0, 0, L / 2 + .01), 'prop'], [cyl(.012, .02, 0, 0, L / 2), 'dark']);
      } else {   // helicopter
        parts.push([lathe([[0, -.12], [.07, -.08], [.08, .02], [.06, .1], [0, .14]], 20).scale(1, 1.1, 1), 'fus'], [lathe([[.025, -.4], [.018, -.1], [0, -.09]], 8).translate(0, .03, 0), 'body'],
          [fin(.08, .07, -.38, .02, .02), 'tail'], [new THREE.BoxGeometry(.006, .045, .09).translate(.03, .05, -.4), 'dark'],
          [new THREE.SphereGeometry(.05, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).translate(0, .015, .06), 'glass'],
          [new THREE.CylinderGeometry(.01, .01, .05, 6).translate(0, .09, 0), 'dark'], [new THREE.BoxGeometry(.9, .004, .035).translate(0, .115, 0), 'rotor'], [new THREE.BoxGeometry(.035, .004, .9).translate(0, .115, 0), 'rotor'],
          [new THREE.BoxGeometry(.005, .2, .05).translate(-.012, .1, -.42).rotateZ(0), 'dark']);
      }
      return (PMODEL[cat] = parts);
    }
    // the fuselage paint: windows, cockpit, cheatline in the airline colour, a pale belly (drawn once per airline and shape)
    const fusTex = new Map();
    function fusMat(bodyC, tailC, cat){
      const key = bodyC + '|' + tailC + '|' + cat; if (fusTex.has(key)) return fusTex.get(key);
      const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d'), W = 512, H = 256, hex = v => '#' + v.toString(16).padStart(6, '0');
      const Y = v => (1 - v) * H;   // v: 0 at the tail, 1 at the nose
      x.fillStyle = hex(bodyC); x.fillRect(0, 0, W, H);
      const airliner = /^(quad|wide|narrow|ejet|regjet)$/.test(cat), win = '#1B2636';
      if (airliner || cat === 'turboprop'){ x.fillStyle = bodyC === 0xFFFFFF || bodyC > 0xE0E0E0 ? '#C9D0D8' : 'rgba(255,255,255,.25)'; x.fillRect(0, 0, W * .14, H); x.fillRect(W * .86, 0, W * .14, H);   // belly
        x.fillStyle = hex(tailC); for (const u of [.255, .715]) x.fillRect(W * u, Y(.95), W * .03, Y(.08) - Y(.95));   // cheatline in the airline colour
        x.fillStyle = win; const step = cat === 'turboprop' ? .045 : cat === 'quad' || cat === 'wide' ? .016 : .021, v0 = cat === 'turboprop' ? .3 : .2, v1 = .8;
        for (const u of [.31, .66]) for (let v = v0; v < v1; v += step){ if (Math.abs(v - .52) < .02 && airliner) continue; x.fillRect(W * u, Y(v) - 4, W * .028, 7); }   // passenger windows (gap at the wing exit)
        if (cat === 'quad') for (const u of [.4, .57]) for (let v = .72; v < .86; v += .02) x.fillRect(W * u, Y(v) - 3, W * .02, 5);   // upper deck
        for (const u of [.31, .66]) for (const v of [.22, .79]) x.fillRect(W * (u - .004), Y(v) - 9, W * .035, 16);   // doors
      } else if (cat === 'bizjet'){ x.fillStyle = hex(tailC); for (const u of [.26, .7]) x.fillRect(W * u, Y(.92), W * .025, Y(.1) - Y(.92));
        x.fillStyle = win; for (const u of [.31, .66]) for (let v = .38; v < .7; v += .065){ x.beginPath(); x.ellipse(W * (u + .014), Y(v), W * .016, 7, 0, 0, 7); x.fill(); }
      } else if (cat === 'heli'){ x.fillStyle = win; x.fillRect(W * .22, Y(.98), W * .56, Y(.6) - Y(.98)); x.fillStyle = hex(tailC); x.fillRect(0, Y(.35), W, 12);
      } else { x.fillStyle = hex(tailC); for (const u of [.27, .7]) x.fillRect(W * u, Y(.85), W * .03, Y(.05) - Y(.85)); x.fillStyle = win; for (const u of [.32, .64]) x.fillRect(W * u, Y(.82), W * .06, Y(.62) - Y(.82)); }
      // cockpit windscreen
      if (cat !== 'heli'){ x.fillStyle = win; const v = cat === 'light' || cat === 'single' ? .8 : .92, h2 = cat === 'light' || cat === 'single' ? 30 : 12;
        x.fillRect(W * .37, Y(v) - h2 / 2, W * .26, h2); for (const u of [.32, .64]) x.fillRect(W * u, Y(v) - h2 / 2 + 2, W * .045, h2 - 4); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      const m = new THREE.MeshLambertMaterial({ map: t }); fusTex.set(key, m); return m;
    }
    const PSIZE = { quad: 1.45, wide: 1.3, narrow: 1, ejet: .84, regjet: .8, bizjet: .62, turboprop: .82, twinprop: .55, single: .5, light: .42, heli: .55 };
    function buildPlaneMesh(p){
      ensureLight(); const cat = PCAT(p.type), [bodyC, tailC] = livery(p.cs, cat), g = new THREE.Group(); g.userData.spin = [];
      const glassM = pmat(0x8FD3FF), darkM = pmat(0x2A3038), propM = new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: .35, side: THREE.DoubleSide, depthWrite: false });
      const nacM = pmat(0xC9CED6), fM = fusMat(bodyC, tailC, cat);
      for (const [geo, k] of pModel(cat)){ const m = new THREE.Mesh(geo, k === 'fus' ? fM : k === 'body' ? pmat(bodyC) : k === 'tail' ? pmat(tailC) : k === 'glass' ? glassM : k === 'prop' ? propM : k === 'nac' ? nacM : darkM);
        if (k === 'rotor'){ m.material = propM; g.userData.spin.push(m); } g.add(m); }
      g.userData.cat = cat; g.userData.size = PSIZE[cat] || 1; return g;
    }
    // ===== live flights: real aircraft around the map from public ADS-B receivers (through our weather-flights proxy), every 10 seconds,
    // moved smoothly between reports. Tap one for its details. The ✈ button in the bottom row turns them on and off.
    const planes = new Map(); let planesAt = 0, planesBusy = false, planesSrc = '';
    const toXZ = (lat, lon) => [(lon - w) / (e - w) * G - half, (n - lat) / (n - s) * G - half];
    const cellKmP = 2 * bom.km / G, mPerUnit = 2000 / TOP;
    function makePlane(p){ const g = buildPlaneMesh(p); scene.add(g); return { ...p, g, x: p.rx, z: p.rz, y: p.ry, seen: performance.now() }; }
    function dropPlane(id, o){ scene.remove(o.g); planes.delete(id); }
    async function getPlanes(){
      if (planesBusy || window.r3Planes === false || document.hidden) return; planesBusy = true;
      try { const [[s0, w0], [n0, e0]] = bom.bounds, nm = Math.min(250, Math.round(bom.km * 1.45 / 1.852));
        const r = await fetch(`https://nkkhbtrrytctpfwjenrz.supabase.co/functions/v1/weather-flights?lat=${((s0 + n0) / 2).toFixed(3)}&lon=${((w0 + e0) / 2).toFixed(3)}&nm=${nm}`); if (!r.ok) throw 0;
        const j = await r.json(); if (!st) return; planesSrc = j.src || ''; const now = performance.now(), seen = new Set();
        for (const [hex, cs, lat, lon, alt, gs, trk, type, reg, gnd] of j.ac || []){
          if (gnd || alt == null || alt < 300) continue; const [x, z] = toXZ(lat, lon); if (Math.abs(x) > G * 1.45 || Math.abs(z) > G * 1.45) continue;
          const p = { hex, cs, type, reg, alt, gs: gs || 0, trk: trk ?? 0, rx: x, rz: z, ry: alt * .3048 / mPerUnit, t: now, lat, lon }; seen.add(hex);
          const o = planes.get(hex); if (o){ (o.trail = o.trail || []).push([o.x, o.z, o.y]); if (o.trail.length > 360) o.trail.shift(); Object.assign(o, p, { seen: now }); } else planes.set(hex, makePlane(p));
          const o2 = planes.get(hex); if (o2.type !== o2.builtType || o2.cs !== o2.builtCs){ if (o2.builtType != null){ scene.remove(o2.g); o2.g = buildPlaneMesh(o2); scene.add(o2.g); } o2.builtType = o2.type; o2.builtCs = o2.cs; } }
        for (const [id, o] of planes) if (now - o.seen > 45000){ if (selP === o) clearSel(); dropPlane(id, o); }
        if (followHex && !selP){ const o = planes.get(followHex); if (o){ planeCard(o); followHex = o.hex; hideTempLabel(); } }   // the flight you searched for has arrived: open its card and ride along with it
        if (selP){ selDraw(); const c = document.getElementById('r3Info'); if (c && !c.hidden && c._plane === selP) planeCard(selP, true); }
      } catch {} finally { planesBusy = false; }
    }
    function tickPlanes(dt){
      const on = window.r3Planes !== false; amb.A.plane = 0;
      if (!on){ if (planes.size) for (const [id, o] of planes) dropPlane(id, o); return; }
      if (amb.ctx && planes.size){ let best = 1e9, bo = null; for (const o of planes.values()){ const km = Math.hypot((o.x - cam.position.x) * cellKmP, (o.z - cam.position.z) * cellKmP, (o.y - cam.position.y) * mPerUnit / 1000); if (km < best){ best = km; bo = o; } }
        amb.A.planeKm = Math.round(best * 10) / 10; amb.A.planeN = planes.size;
        const R = Math.max(18, (cam.position.y - hAt(cam.position.x, cam.position.z)) * mPerUnit / 1000 * 1.5 + 10);   // hear further when you're watching from higher up
        if (bo && best < R){ const rt = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), d = bo.g.position.clone().sub(cam.position).normalize();
          amb.A.plane = (1 - best / R) ** 1.5; amb.A.planePan = Math.max(-.9, Math.min(.9, d.dot(rt))); amb.A.planeF = Math.max(.5, Math.min(1.4, 1 - (bo.gs || 0) / 2000 + .2)); } }   // the nearest plane within about 15 km: louder as it gets close, heard from its side
      if ((planesAt -= dt) <= 0){ planesAt = 10; getPlanes(); }
      const now = performance.now();
      if (selP){ const c = document.getElementById('r3Info'); if (!c || c.hidden || c._plane !== selP) clearSel(); }
      for (const o of planes.values()){
        const v = o.gs * 1.852 / 3600 / cellKmP, a = o.trk * Math.PI / 180, dx = Math.sin(a), dz = -Math.cos(a), age = (now - o.t) / 1000;
        const tx = o.rx + dx * v * age, tz = o.rz + dz * v * age;   // where the last report says it is by now
        o.x += dx * v * dt + (tx - o.x) * Math.min(1, dt * .8); o.z += dz * v * dt + (tz - o.z) * Math.min(1, dt * .8);
        o.y += (Math.max(o.ry, hAt(o.x, o.z) + .3) - o.y) * Math.min(1, dt * .8);
        const sc = Math.max(.15, Math.min(4, cam.position.distanceTo(o.g.position) * .05)) * o.g.userData.size;
        o.g.position.set(o.x, o.y, o.z); o.g.rotation.set(0, Math.atan2(dx, dz), 0); o.g.scale.setScalar(sc);
        o.g.userData.spin.forEach((m, i) => { m.rotation.y += dt * (i ? 31 : 29); });
      }
    }
    function planeAt(x, y){ if (!planes.size) return null; const r = renderer.domElement.getBoundingClientRect(); let best = null, bd = 34;
      for (const o of planes.values()){ const v = o.g.position.clone().project(cam); if (v.z > 1) continue; const d = Math.hypot((v.x + 1) / 2 * r.width - (x - r.left), (1 - v.y) / 2 * r.height - (y - r.top)); if (d < bd){ bd = d; best = o; } }
      return best; }
    // the plane you tapped: its card, the path it has flown while you've been watching, and its route from where it left to where it's going
    let selP = null, selLines = [], followHex = null, followName = null;
    const kmGC = (a1, o1, a2, o2) => { const r = Math.PI / 180, x = Math.sin((a2 - a1) * r / 2) ** 2 + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin((o2 - o1) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); };
    function clearSel(){ selLines.forEach(l => { scene.remove(l); l.geometry.dispose(); l.material.dispose(); }); selLines = []; selP = null; followHex = null; }
    function selDraw(){
      selLines.forEach(l => { scene.remove(l); l.geometry.dispose(); l.material.dispose(); }); selLines = []; const o = selP; if (!o) return;
      const line = (pts, col, op, dash) => { const g = new THREE.BufferGeometry().setFromPoints(pts), m = dash ? new THREE.LineDashedMaterial({ color: col, transparent: true, opacity: op, dashSize: .8, gapSize: .6, depthWrite: false }) : new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: op, depthWrite: false });
        const l = new THREE.Line(g, m); if (dash) l.computeLineDistances(); l.frustumCulled = false; l.renderOrder = 4; scene.add(l); selLines.push(l); };
      if (o.trail && o.trail.length > 1) line([...o.trail.map(q => new THREE.Vector3(q[0], q[2], q[1])), o.g.position.clone()], 0x6FE0FF, .9);   // where it has flown while you've watched
      const r = o.route; if (r && r.airports && r.airports.length >= 2){
        const gc = (a, b, n2 = 40) => { const out = []; for (let i = 0; i <= n2; i++){ const t = i / n2, la = a.lat + (b.lat - a.lat) * t, lo = a.lon + (b.lon - a.lon) * t, [x, z] = toXZ(la, lo); out.push(new THREE.Vector3(x, .4, z)); } return out; };
        const from = r.airports[0], to = r.airports[r.airports.length - 1], here = { lat: o.lat, lon: o.lon };
        line(gc(from, here), 0xFFFFFF, .35, true); line(gc(here, to), 0xFFD166, .85, true);   // dashed: the way it came (faint) and the way it's going (gold)
      }
    }
    async function planeRoute(o){
      if (o.route !== undefined || o.routeLoading || !o.cs) return; o.routeLoading = true;
      try { const r = await fetch(`https://nkkhbtrrytctpfwjenrz.supabase.co/functions/v1/weather-flights?route=${encodeURIComponent(o.cs)}&lat=${(o.lat || 0).toFixed(3)}&lon=${(o.lon || 0).toFixed(3)}`); const j = await r.json(); o.route = j.route || null; } catch { o.route = null; } o.routeLoading = false;
      if (selP === o){ selDraw(); planeCard(o, true); }
    }
    function hideTempLabel(){ if (!followName) return; const l = labels.find(q => q.name === followName && !q.home0); if (l){ l.sp.visible = false; l.gone = true; } }
    // a real photo of this exact plane (Planespotters, by its transponder code or registration);
    // failing that, a photo of the same type of plane (Wikipedia)
    const TYPE_WIKI = { A318: 'Airbus_A318', A319: 'Airbus_A319', A320: 'Airbus_A320_family', A321: 'Airbus_A321', A19N: 'Airbus_A319neo', A20N: 'Airbus_A320neo_family', A21N: 'Airbus_A321neo',
      A332: 'Airbus_A330', A333: 'Airbus_A330', A338: 'Airbus_A330neo', A339: 'Airbus_A330neo', A359: 'Airbus_A350', A35K: 'Airbus_A350', A388: 'Airbus_A380', A343: 'Airbus_A340', A346: 'Airbus_A340',
      B712: 'Boeing_717', B733: 'Boeing_737_Classic', B734: 'Boeing_737_Classic', B737: 'Boeing_737_Next_Generation', B738: 'Boeing_737_Next_Generation', B739: 'Boeing_737_Next_Generation', B37M: 'Boeing_737_MAX', B38M: 'Boeing_737_MAX', B39M: 'Boeing_737_MAX',
      B744: 'Boeing_747-400', B748: 'Boeing_747-8', B752: 'Boeing_757', B753: 'Boeing_757', B762: 'Boeing_767', B763: 'Boeing_767', B764: 'Boeing_767', B772: 'Boeing_777', B77L: 'Boeing_777', B77W: 'Boeing_777', B773: 'Boeing_777', B778: 'Boeing_777X', B779: 'Boeing_777X',
      B788: 'Boeing_787_Dreamliner', B789: 'Boeing_787_Dreamliner', B78X: 'Boeing_787_Dreamliner', E170: 'Embraer_E-Jet_family', E75L: 'Embraer_E-Jet_family', E75S: 'Embraer_E-Jet_family', E190: 'Embraer_E-Jet_family', E195: 'Embraer_E-Jet_family', E290: 'Embraer_E-Jet_E2_family', E295: 'Embraer_E-Jet_E2_family',
      CRJ2: 'Bombardier_CRJ100/200', CRJ7: 'Bombardier_CRJ700_series', CRJ9: 'Bombardier_CRJ700_series', DH8A: 'De_Havilland_Canada_Dash_8', DH8C: 'De_Havilland_Canada_Dash_8', DH8D: 'De_Havilland_Canada_Dash_8', AT72: 'ATR_72', AT76: 'ATR_72', AT75: 'ATR_72', AT45: 'ATR_42', AT46: 'ATR_42',
      SF34: 'Saab_340', SB20: 'Saab_2000', F100: 'Fokker_100', F70: 'Fokker_70', BCS1: 'Airbus_A220', BCS3: 'Airbus_A220', B190: 'Beechcraft_1900', B350: 'Beechcraft_King_Air', BE20: 'Beechcraft_King_Air', BE9L: 'Beechcraft_King_Air', PC12: 'Pilatus_PC-12', PC24: 'Pilatus_PC-24',
      C172: 'Cessna_172', C182: 'Cessna_182_Skylane', C208: 'Cessna_208_Caravan', C206: 'Cessna_206', C210: 'Cessna_210_Centurion', C152: 'Cessna_152', PA28: 'Piper_PA-28_Cherokee', PA31: 'Piper_PA-31_Navajo', PA44: 'Piper_PA-44_Seminole', SR22: 'Cirrus_SR22', SR20: 'Cirrus_SR20', DA40: 'Diamond_DA40_Diamond_Star', DA42: 'Diamond_DA42_Twin_Star', BE36: 'Beechcraft_Bonanza', BE58: 'Beechcraft_Baron',
      GLF6: 'Gulfstream_G650', GLF5: 'Gulfstream_G550', GLEX: 'Bombardier_Global_Express', CL60: 'Bombardier_Challenger_600_series', C68A: 'Cessna_Citation_Latitude', C560: 'Cessna_Citation_V', C56X: 'Cessna_Citation_Excel', E55P: 'Embraer_Phenom_300', E50P: 'Embraer_Phenom_100', LJ45: 'Learjet_45', FA7X: 'Dassault_Falcon_7X',
      EC35: 'Eurocopter_EC135', EC45: 'Eurocopter_EC145', AS50: 'Eurocopter_AS350_Écureuil', B06: 'Bell_206', R44: 'Robinson_R44', R22: 'Robinson_R22', AW39: 'AgustaWestland_AW139', S76: 'Sikorsky_S-76', B412: 'Bell_412', C130: 'Lockheed_C-130_Hercules', C30J: 'Lockheed_Martin_C-130J_Super_Hercules', C17: 'Boeing_C-17_Globemaster_III', P8: 'Boeing_P-8_Poseidon' };
    const photoCache = new Map();
    function planePhoto(o){
      const k = o.hex; if (photoCache.has(k)) return photoCache.get(k);
      photoCache.set(k, 'loading');
      (async () => { let got = null;
        const ps = async u => { try { const j = await (await fetch(u)).json(), p0 = j && j.photos && j.photos[0]; if (p0 && p0.thumbnail_large) return { src: p0.thumbnail_large.src, link: p0.link, by: p0.photographer, exact: true }; } catch {} return null; };
        got = await ps(`https://api.planespotters.net/pub/photos/hex/${encodeURIComponent(k)}`);
        if (!got && o.reg) got = await ps(`https://api.planespotters.net/pub/photos/reg/${encodeURIComponent(o.reg)}`);
        if (!got && o.type && TYPE_WIKI[o.type.toUpperCase()]) try { const t = TYPE_WIKI[o.type.toUpperCase()], j = await (await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(t)}`)).json();
          const im = j.originalimage || j.thumbnail; if (im && im.source) got = { src: (j.thumbnail || im).source, link: j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page, by: 'Wikipedia', exact: false, title: j.title }; } catch {}
        photoCache.set(k, got); const c = document.getElementById('r3Info'); if (c && !c.hidden && c._plane && c._plane.hex === k) planeCard(c._plane, true); })();
      return 'loading';
    }
    function planeCard(o, again){
      hidePop(); let c = document.getElementById('r3Info');
      if (!c){ c = document.createElement('div'); c.id = 'r3Info'; c.className = 'r3-info'; document.getElementById('r3Page').appendChild(c);
        c.addEventListener('click', ev => { const a = ev.target.closest('[data-a]'); if (!a) return; if (a.dataset.a === 'x') c.hidden = true;
          if (a.dataset.a === 'share' && c._l) svShare(c._l);
          if (a.dataset.a === 'copy' && c._l){ const t = `${c._l.lat.toFixed(5)}, ${c._l.lon.toFixed(5)}`; try { navigator.clipboard.writeText(t).then(() => { const o = a.textContent; a.textContent = 'Copied ' + t; setTimeout(() => { a.textContent = o; }, 1600); }, () => {}); } catch {} }
          if (a.dataset.a === 'fav' && window.r3FavToggle && c._l){ const on = window.r3FavToggle({ name: c._l.name, sub: c._l.sub || '', lat: c._l.lat, lon: c._l.lon, pin: !!c._l.pin }); a.classList.toggle('on', on); a.textContent = on ? '★' : '☆'; a.setAttribute('aria-label', on ? 'Remove from favourites' : 'Save to favourites'); if (on) cardNameIt(c); }
          if (a.dataset.a === 'wx' && window.r3OpenWeather && c._l) window.r3OpenWeather({ name: c._l.name, lat: c._l.lat, lon: c._l.lon }); }); }
      if (!again){ clearSel(); selP = o; selDraw(); planeRoute(o); }
      c._l = null; c._plane = o; c.hidden = false; const ft = Math.round(o.alt / 100) * 100, m = Math.round(o.alt * .3048 / 10) * 10;
      const cmp = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(o.trk / 45) % 8];
      let route = '';
      if (o.route && o.route.airports && o.route.airports.length >= 2){
        const A = o.route.airports, from = A[0], to = A[A.length - 1], nm = a => esc(a.city || a.name || a.iata), code = a => esc(a.iata || a.icao || '');
        const flown = kmGC(from.lat, from.lon, o.lat, o.lon), left = kmGC(o.lat, o.lon, to.lat, to.lon), tot = flown + left, pct = tot ? Math.round(flown / tot * 100) : 0;
        const eta = o.gs > 60 ? new Date(Date.now() + left / (o.gs * 1.852) * 3600e3).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }) : null;
        route = `<div class="r3-route"><div><b>${code(from)}</b><small>${nm(from)}</small></div><div class="r3-rbar"><i style="width:${pct}%"></i><span style="left:${pct}%">✈</span></div><div><b>${code(to)}</b><small>${nm(to)}</small></div></div>
          <div class="r3-rline">${Math.round(flown).toLocaleString('en-AU')} km flown · ${Math.round(left).toLocaleString('en-AU')} km to go${eta ? ` · lands about ${eta} your time` : ''}</div>`;
      } else route = `<div class="r3-rline">${o.routeLoading ? 'Looking up its route…' : 'Route not known for this flight'}</div>`;
      const ph = planePhoto(o), phH = ph === 'loading' ? '<div class="r3-pph r3-pph-l"></div>' : ph ? `<a class="r3-pph" href="${esc(ph.link || '#')}" target="_blank" rel="noopener"><img src="${esc(ph.src)}" alt="" loading="lazy"><span>${ph.exact ? `This plane · 📷 ${esc(ph.by || 'Planespotters')} / Planespotters.net` : `A plane like it (${esc(ph.title || o.type)}) · Wikipedia`}</span></a>` : '';
      c.innerHTML = `<button class="x" data-a="x" aria-label="Close">×</button><h4>✈️ ${esc(o.cs || o.reg || o.hex.toUpperCase())}</h4>${phH}${route}
        <div class="r3-info-grid">
          <div><small>Altitude</small><b>${ft.toLocaleString('en-AU')} ft</b><span>${m.toLocaleString('en-AU')} m</span></div>
          <div><small>Speed</small><b>${Math.round(o.gs * 1.852)} km/h</b><span>${o.gs} knots</span></div>
          <div><small>Heading</small><b>${cmp}</b><span>${o.trk}°</span></div>
          <div><small>Aircraft</small><b>${esc(o.type || '–')}</b></div><div><small>Registration</small><b>${esc(o.reg || '–')}</b></div><div><small>Code</small><b>${esc(o.hex.toUpperCase())}</b></div>
        </div><div class="r3-info-load" style="padding:2px 0 8px;font-size:12px">Blue line: where it's flown while you've watched · gold dashes: where it's heading. Live from ${esc(planesSrc || 'ADS-B')}; routes from the adsb.lol route list</div>
        <div class="r3-pop-b"><button data-a="x">Close</button></div>`;
    }
    const MODES = {
      orbit:  t => { if (rideOn()) return rideCam(); const a = orbA, up = flight ? flight.arc : 0;
        if (followHex && selP && selP.hex === followHex && orb.follow){ const P = selP.g.position, d = Math.max(2.5, orb.R * .35); placeFocus(P.x, P.z, 0);   // riding along with the flight you found
          return [new THREE.Vector3(P.x + Math.cos(a) * d, P.y + d * .32, P.z + Math.sin(a) * d), P.clone()]; }
        if (orb.follow){ orb.x = fc.x; orb.z = fc.z; const gl = hAt(fc.x, fc.z), cp = new THREE.Vector3(fc.x + Math.cos(a) * orb.R, Math.max(gl + .01, orb.Y + up), fc.z + Math.sin(a) * orb.R);
          if (live.on && live.tilt){ const cpch = Math.cos(live.pitch); return [cp, cp.clone().add(new THREE.Vector3(Math.sin(live.hd) * cpch, Math.sin(live.pitch), -Math.cos(live.hd) * cpch).multiplyScalar(30))]; }   // look where the phone points, up or down
          return [cp, new THREE.Vector3(fc.x, gl + Math.min(1.5, orb.R * .05), fc.z)]; }
        const g = hAt(orb.x, orb.z); return [new THREE.Vector3(orb.x + Math.cos(a) * orb.R, g + orb.Y, orb.z + Math.sin(a) * orb.R), new THREE.Vector3(orb.x, g, orb.z)]; },
      through:t => { const c = rainC(), u = ((t * 5) % 140) - 70, p = new THREE.Vector3(c.x - dir.z * u, 0, c.z + dir.x * u); p.y = Math.max(3.6, hAt(p.x, p.z) + 1.5); return [p, p.clone().add(new THREE.Vector3(-dir.z * 12, -.6, dir.x * 12))]; },
      rise:   t => { const u = (t % 22) / 22, e = u * u * (3 - 2 * u); return [new THREE.Vector3(fc.x - dir.x * (6 + 44 * e), 1.6 + 40 * e, fc.z - dir.z * (6 + 44 * e)), fc3]; },
      top:    t => { const a = t * .06, c = rainC(), mx = (fc.x + c.x) / 2, mz = (fc.z + c.z) / 2; return [new THREE.Vector3(mx + Math.sin(a) * 6, 95, mz + Math.cos(a) * 6), new THREE.Vector3(mx, 0, mz)]; },
      chase:  t => { const c = rainC(), a = t * .18; return [new THREE.Vector3(c.x + Math.cos(a) * 22, 11, c.z + Math.sin(a) * 22), new THREE.Vector3(c.x, 3, c.z)]; },
      town:   t => { loadCloseUp(); const a = t * .07, r = .32, g0 = hAt(fc.x, fc.z); return [new THREE.Vector3(fc.x + Math.cos(a) * r, g0 + .07, fc.z + Math.sin(a) * r), new THREE.Vector3(fc.x, g0, fc.z)]; },
      stand:  t => { loadCloseUp(); if (sv.on){ const g = hAt(sv.x, sv.z), p = new THREE.Vector3(sv.x, g + .012, sv.z), cp = Math.cos(sv.pitch);
          return [p, new THREE.Vector3(p.x + Math.cos(sv.yaw) * cp * 20, p.y + Math.sin(sv.pitch) * 20, p.z + Math.sin(sv.yaw) * cp * 20)]; }
        const c = rainC(), base = Math.atan2(c.z - fc.z, c.x - fc.x), a = base + Math.sin(t * .12) * 1.1, g0 = hAt(fc.x + .03, fc.z + .03);
        const p = new THREE.Vector3(fc.x + .03, g0 + .012, fc.z + .03); return [p, new THREE.Vector3(p.x + Math.cos(a) * 20, g0 + 3.2 + Math.sin(t * .2) * 1.2, p.z + Math.sin(a) * 20)]; },
      low:    t => { const a = t * .05, r = 40; const p = new THREE.Vector3(fc.x + Math.cos(a) * r, 0, fc.z + Math.sin(a) * r); p.y = hAt(p.x, p.z) + 1.4; const l = new THREE.Vector3(fc.x + Math.cos(a + .6) * r, 0, fc.z + Math.sin(a + .6) * r); l.y = hAt(l.x, l.z) + 1.6; return [p, l]; },
    };
    let mode = 'orbit', mT = 0;
    const look = new THREE.Vector3(), want = new THREE.Vector3();
    { orbA = Math.atan2(dir.z, dir.x) + Math.PI; const [p0, l0] = MODES.orbit(0); cam.position.copy(p0); look.copy(l0); cam.lookAt(look); }
    const chips = document.getElementById('r3Modes');
    // map mode (any touch): one finger drags the map, pinch zooms, two fingers twist to turn and slide up/down to tilt
    const tgt = new THREE.Vector3(); let dist = 30, heading = 0, tiltA = .6;
    function toMap(){
      const d = look.clone().sub(cam.position); dist = Math.max(.05, d.length());
      tgt.copy(look); tgt.y = hAt(tgt.x, tgt.z); heading = Math.atan2(-d.x, -d.z) + Math.PI; tiltA = Math.max(.12, Math.min(1.45, Math.asin(Math.min(1, -d.y / dist))));
    }
    function standGrab(){   // take over the current Stand view so touch continues from exactly what's on screen
      if (sv.on) return; const d = new THREE.Vector3().subVectors(look, cam.position);
      sv.yaw = Math.atan2(d.z, d.x); sv.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)); sv.x = cam.position.x; sv.z = cam.position.z; sv.on = true;
    }
    function standWalk(step){ const nx = sv.x + Math.cos(sv.yaw) * step, nz = sv.z + Math.sin(sv.yaw) * step;
      if (Math.hypot(nx - fc.x, nz - fc.z) < 1.2){ sv.x = nx; sv.z = nz; } }
    function setMode(m){
      if (m === 'stand') sv.on = false;
      const hint = document.querySelector('#r3Page .r3-hint'); if (hint) hint.textContent = m === 'stand' ? 'Drag to look around · pinch to walk · tap a town name to stand there' : 'Drag to spin · tap a town to fly there · tap a storm to track it · tap the compass to face your way';
      if (m === 'map' && mode !== 'map') toMap();
      if (m === 'orbit' && mode !== 'orbit') orbFromCam();
      mode = m; mT = 0;
      chips.style.display = 'none';
    }
    chips.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.m === 'home'){ setFocus({ x: px, z: pz, lat: here.lat, lon: here.lon }); setMode('orbit'); return; } setMode(b.dataset.m); };
    setMode('orbit');
    const el = renderer.domElement; el.style.touchAction = 'none';
    const pts = new Map(); let downAt = null, prev2 = null;
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); let pinHold = 0, pinMk = null;
    // ---- saved favourites (towns, coordinates and pins) shown as pins on the map; tap one for its card ----
    const favPins = []; let favSig = '', favT = 0;
    function paintFavPin(p){ const nm = String(p.f.name).slice(0, 40), c2 = p.c2 || (p.c2 = document.createElement('canvas')), x2 = c2.getContext('2d'), F1 = '700 26px -apple-system,system-ui,sans-serif';
      const tt = p.hi != null ? [`${Math.round(p.hi)}°`, `${Math.round(p.lo)}°`] : null; x2.font = F1; const fullW = 44 + Math.ceil(x2.measureText(nm).width) + (tt ? Math.ceil(x2.measureText(tt[0] + ' ' + tt[1]).width) + 12 : 0) + 34; p.fullW = fullW; const bare = p.isTown || p.crowd;
      const w1 = bare ? 0 : Math.ceil(x2.measureText(nm).width), wt = tt && !bare ? Math.ceil(x2.measureText(tt[0] + ' ' + tt[1]).width) + 12 : 0;
      const tw = bare ? 0 : w1 + wt + 28; c2.width = 44 + (tw ? tw + 6 : 0); c2.height = 64; x2.clearRect(0, 0, c2.width, 64);
      x2.fillStyle = '#FFC83D'; x2.strokeStyle = '#fff'; x2.lineWidth = 4; x2.beginPath(); x2.moveTo(22, 62); x2.bezierCurveTo(19, 46, 4, 36, 4, 22); x2.arc(22, 22, 18, Math.PI, 0); x2.bezierCurveTo(40, 36, 25, 46, 22, 62); x2.closePath(); x2.fill(); x2.stroke();
      x2.fillStyle = '#7A4B00'; x2.font = '700 20px -apple-system,system-ui,sans-serif'; x2.textAlign = 'center'; x2.textBaseline = 'middle'; x2.fillText('★', 22, 22);
      if (tw){ x2.textAlign = 'left'; x2.fillStyle = 'rgba(10,16,28,.78)'; x2.beginPath(); x2.roundRect(48, 4, tw, 38, 19); x2.fill(); x2.font = F1; x2.fillStyle = '#fff'; x2.fillText(nm, 62, 24);
        if (tt){ let xx = 62 + w1 + 12; x2.fillStyle = '#FFB347'; x2.fillText(tt[0], xx, 24); xx += x2.measureText(tt[0] + ' ').width; x2.fillStyle = '#7CC4FF'; x2.fillText(tt[1], xx, 24); } }   // today's high and low, like the town tags
      if (!p.sp){ const t2 = new THREE.CanvasTexture(c2); t2.colorSpace = THREE.SRGBColorSpace; p.sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t2, depthTest: false, transparent: true, sizeAttenuation: false })); p.sp.renderOrder = 7; scene.add(p.sp); }
      else { p.sp.material.map.dispose(); p.sp.material.map = new THREE.CanvasTexture(c2); p.sp.material.map.colorSpace = THREE.SRGBColorSpace; p.sp.material.needsUpdate = true; }
      const hgt = .042; p.sp.scale.set(hgt * c2.width / 64, hgt, 1); p.sp.center.set(22 / c2.width, 0); p.sp.position.set(p.x, (p.far ? 0 : hMesh(p.x, p.z)) + .002, p.z); }
    function syncFavPins(dt){ { const on = !(window.r3Layers && window.r3Layers.pins === false); favPins.forEach(p => { p.sp.visible = on && (!p.far || cam.position.y > 55); }); }   // Settings › Pins; far-off pins only from high up (the Radar view), so they don't crowd the horizon
      if ((favT -= dt) > 0) return; favT = .6;
      favPins.forEach(p => { const t = labels.some(l => !l.gone && Math.hypot(l.x - p.x, l.z - p.z) < .25) || Math.hypot(fc.x - p.x, fc.z - p.z) < .1; if (t !== p.isTown){ p.isTown = t; paintFavPin(p); if (!t && p.hi == null) favSig = ''; } });   // a town tag (or the spot you're centred on) already names it: just the pin, no second tag
      // name tags that would sit on top of a town label or a nearer pin's tag step aside: the pin stays, its tag hides until there's room
      { const Wp = el.clientWidth, Hp = el.clientHeight, kpx = Hp * 1.07, hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3], kept = [];
        labels.forEach(l => { if (!l.sp.visible || l.sp.material.opacity < .3) return; const v = l.sp.position.clone().project(cam); if (v.z > 1) return; const x = (v.x + 1) / 2 * Wp, y = (1 - v.y) / 2 * Hp, w0 = l.sp.scale.x * kpx, h0 = l.sp.scale.y * kpx, cx = l.sp.center.x, cy = l.sp.center.y; kept.push([x - cx * w0, y - (1 - cy) * h0, x + (1 - cx) * w0, y + cy * h0]); });
        favPins.filter(p => !p.isTown && p.sp.visible).map(p => [p.sp.position.distanceTo(cam.position), p]).sort((a, b) => a[0] - b[0]).forEach(([, p]) => { const v = p.sp.position.clone().project(cam); if (v.z > 1) return;
          const x = (v.x + 1) / 2 * Wp, y = (1 - v.y) / 2 * Hp, h0 = .042 * kpx, bx = [x - 22 / 64 * h0, y - h0, x + ((p.fullW || 200) - 22) / 64 * h0, y - h0 * .3], crowd = kept.some(q => hit(bx, q)); if (!crowd) kept.push(bx);
          if (crowd !== !!p.crowd){ p.crowd = crowd; paintFavPin(p); } }); }
      const L = window.r3Favs ? window.r3Favs() : [], sig = JSON.stringify(L.map(f => [f.name, f.lat, f.lon])); if (sig === favSig) return; favSig = sig;
      const was = new Map(favPins.map(p => [p.f.lat.toFixed(4) + ',' + p.f.lon.toFixed(4), p]));
      favPins.forEach(p => { scene.remove(p.sp); p.sp.material.map.dispose(); p.sp.material.dispose(); }); favPins.length = 0;
      L.forEach(f => { const x = (f.lon - w) / (e - w) * G - half, z = (n - f.lat) / (n - s) * G - half; if (!isFinite(x) || Math.abs(x) > G * 4.4 || Math.abs(z) > G * 4.4) return;   // out to the edge of the widest map
        const old = was.get(f.lat.toFixed(4) + ',' + f.lon.toFixed(4)), p = { f, x, z, far: Math.abs(x) > G * 1.4 || Math.abs(z) > G * 1.4, isTown: labels.some(l => !l.gone && Math.hypot(l.x - x, l.z - z) < .25) || Math.hypot(fc.x - x, fc.z - z) < .1, hi: old ? old.hi : null, lo: old ? old.lo : null }; paintFavPin(p); favPins.push(p); });
      favPins.forEach(p => { if (p.hi == null){ const m = tempMemo.get(p.f.lat, p.f.lon); if (m){ p.hi = m[0]; p.lo = m[1]; if (!p.isTown) paintFavPin(p); } } });
      const need = favPins.filter(p => !p.isTown && p.hi == null); if (!need.length) return;
      omJSON(`https://api.open-meteo.com/v1/forecast?latitude=${need.map(p => p.f.lat.toFixed(3)).join(',')}&longitude=${need.map(p => p.f.lon.toFixed(3)).join(',')}&daily=temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=1`, 2 * 3600e3)
        .then(j => { if (!st) return; if (!Array.isArray(j)) j = [j]; j.forEach((d, k) => { const p = need[k]; if (p && d.daily && d.daily.temperature_2m_max[0] != null){ tempMemo.put(p.f.lat, p.f.lon, d.daily.temperature_2m_max[0], d.daily.temperature_2m_min[0]); if (favPins.includes(p)){ p.hi = d.daily.temperature_2m_max[0]; p.lo = d.daily.temperature_2m_min[0]; paintFavPin(p); } } }); tempMemo.save(); }).catch(() => {}); }
    function favPinAt(x, y){ if (!favPins.length || (window.r3Layers && window.r3Layers.pins === false)) return null; const r = el.getBoundingClientRect(); ndc.set((x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1); ray.setFromCamera(ndc, cam);
      const hit = ray.intersectObjects(favPins.filter(p => p.sp.visible).map(p => p.sp))[0]; if (hit) return favPins.find(p => p.sp === hit.object) || null;   // the pin (or its name tag) under your finger
      let best = null, bd = 26; for (const p of favPins){ if (!p.sp.visible) continue; const v = p.sp.position.clone().project(cam); if (v.z > 1) continue; const d = Math.hypot((v.x + 1) / 2 * r.width - (x - r.left), (1 - v.y) / 2 * r.height - (y - r.top) - 12); if (d < bd){ bd = d; best = p; } } return best; }
    function tapAt(x, y){
      { const pl = planeAt(x, y); if (pl){ planeCard(pl); return true; } }   // a plane under your finger: its details
      { const fp = favPinAt(x, y); if (fp){ hidePop();   // one of your saved places: go there; tap it again once you're there for its weather card
          if (Math.hypot(fc.x - fp.x, fc.z - fp.z) < .3 || !window.r3GoTo) townInfo({ name: fp.f.name, sub: fp.f.sub || '', lat: fp.f.lat, lon: fp.f.lon, x: fp.x, z: fp.z, pin: !!fp.f.pin }); else { hideInfo(); window.r3GoTo({ name: fp.f.name, sub: fp.f.sub || '', lat: fp.f.lat, lon: fp.f.lon }); }
          return true; } }
      const r = el.getBoundingClientRect(); ndc.set((x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1); ray.setFromCamera(ndc, cam);
      const vis = labels.filter(l => l.sp.visible && l.sp.material.opacity > .3).map(l => l.sp);
      const hit = ray.intersectObjects(vis)[0];
      if (!hit){
        // no tag under the finger: is there a town close to where you tapped? (any town, even one whose tag isn't showing)
        let best = null, bd = 70; const sx = x - r.left, sy = y - r.top;
        for (const l of labels){ const v = new THREE.Vector3(l.x, hAt(l.x, l.z) + .2, l.z).project(cam); if (v.z > 1) continue;
          const d = Math.hypot((v.x + 1) / 2 * r.width - sx, (1 - v.y) / 2 * r.height - sy); if (d < bd){ bd = d; best = l; } }
        if (best){ if (isFocus(best)) townInfo(best); else { hideInfo(); townPop(best, x, y); } return true; }
        hidePop(); const gh = ray.intersectObject(ground)[0]; return gh ? stormAt(gh.point) : false; }
      hidePop();
      const l = labels.find(q => q.sp === hit.object); if (isFocus(l)){ townInfo(l); return true; } hideInfo(); setFocus(l); recentre(l);
      const note = document.getElementById('r3Note'); note.textContent = `Centred on ${l.name}`; note.style.display = ''; clearTimeout(tapAt.t); tapAt.t = setTimeout(() => { note.style.display = 'none'; }, 2200);
      return true;
    }
    // a small card for the town nearest your tap: fly there, or open its full forecast
    // a town you fly to that sits out towards the edge: move the radar to one that centres it (glides there first, then swaps maps)
    function recentre(l){ if (!l || l.lat == null || !window.r3RadarFor || Math.hypot(l.x, l.z) <= half * .4) return; const me = st;
      setTimeout(() => { if (st === me && window.Rain3D) window.Rain3D.hopTo({ name: l.name, lat: l.lat, lon: l.lon }, window.r3RadarFor(l.lat, l.lon), true); }, 50); }
    function hidePop(){ const p2 = document.getElementById('r3Pop'); if (p2) p2.hidden = true; }
    function townPop(l, x, y){
      let p2 = document.getElementById('r3Pop'); if (!p2){ p2 = document.createElement('div'); p2.id = 'r3Pop'; p2.className = 'r3-pop'; document.getElementById('r3Page').appendChild(p2); }
      const t = () => l.hi != null ? `<span class="t"><em>${Math.round(l.hi)}°</em> <i>${Math.round(l.lo)}°</i></span>` : '';
      const paint = () => { p2.innerHTML = `<button class="x" data-a="x" aria-label="Close">×</button><b>${esc(l.name)}</b>${t()}<div class="r3-pop-b"><button data-a="fly">Fly here</button><button data-a="wx">Full forecast</button></div>`; };
      paint(); if (l.hi == null && !l.req) addTemps([l]).then(() => { if (!p2.hidden) paint(); });
      const W2 = innerWidth; p2.style.left = Math.max(12, Math.min(W2 - 232, x - 110)) + 'px'; p2.style.top = (y - 175 > 120 ? y - 175 : Math.min(innerHeight - 330, y + 40)) + 'px';   // sits just above your finger, clear of the town
      p2.hidden = false;
      if (!l.sp.material.map) drawLabel(l);
      p2.onclick = e => { const a = e.target.closest('[data-a]'); if (!a) return; hidePop();
        if (a.dataset.a === 'fly'){ setFocus(l); recentre(l); }
        if (a.dataset.a === 'wx' && window.r3OpenWeather) window.r3OpenWeather({ name: l.name, lat: l.lat, lon: l.lon }); };
    }
    // tap the town you're orbiting again: a card with what the weather is doing there right now
    const WMO = (c, night) => c === 0 ? [night ? '🌙' : '☀️', 'Clear'] : c <= 2 ? (night ? [c === 1 ? '🌙' : '☁️', c === 1 ? 'Mostly clear' : 'Partly cloudy'] : ['🌤️', 'Partly cloudy']) : c === 3 ? ['☁️', 'Overcast'] : c <= 48 ? ['🌫️', 'Fog'] : c <= 57 ? [night ? '🌧️' : '🌦️', 'Drizzle'] : c <= 67 ? ['🌧️', 'Rain'] : c <= 77 ? ['🌨️', 'Snow'] : c <= 82 ? ['🌧️', 'Showers'] : c <= 86 ? ['🌨️', 'Snow showers'] : ['⛈️', 'Thunderstorm'];
    const compass16 = d => ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'][Math.round(d / 22.5) % 16];
    const isFocus = l => l && Math.hypot(l.x - fc.x, l.z - fc.z) < .3;
    function hideInfo(){ const c = document.getElementById('r3Info'); if (c) c.hidden = true; if (pinMk && !(c && c._l && c._l.pin && !c.hidden)) pinMk.visible = false; }
    async function townInfo(l){
      hidePop(); let c = document.getElementById('r3Info');
      if (!c){ c = document.createElement('div'); c.id = 'r3Info'; c.className = 'r3-info'; document.getElementById('r3Page').appendChild(c);
        c.addEventListener('click', e => { const a = e.target.closest('[data-a]'); if (!a) return; if (a.dataset.a === 'x') hideInfo();
          if (a.dataset.a === 'share' && c._l) svShare(c._l);
          if (a.dataset.a === 'copy' && c._l){ const t = `${c._l.lat.toFixed(5)}, ${c._l.lon.toFixed(5)}`; try { navigator.clipboard.writeText(t).then(() => { const o = a.textContent; a.textContent = 'Copied ' + t; setTimeout(() => { a.textContent = o; }, 1600); }, () => {}); } catch {} }
          if (a.dataset.a === 'fav' && window.r3FavToggle && c._l){ const on = window.r3FavToggle({ name: c._l.name, sub: c._l.sub || '', lat: c._l.lat, lon: c._l.lon, pin: !!c._l.pin }); a.classList.toggle('on', on); a.textContent = on ? '★' : '☆'; a.setAttribute('aria-label', on ? 'Remove from favourites' : 'Save to favourites'); if (on) cardNameIt(c); }   // the star works whichever card opened first
          if (a.dataset.a === 'wx' && window.r3OpenWeather && c._l) window.r3OpenWeather({ name: c._l.name, lat: c._l.lat, lon: c._l.lon }); }); }
      c._l = l; c._plane = null; c.hidden = false; c.setAttribute('role', 'dialog'); c.setAttribute('aria-label', `Weather for ${l.name}`); c.tabIndex = -1;
      c.onkeydown = e => { if (e.key === 'Escape'){ e.preventDefault(); hideInfo(); el.focus({ preventScroll: true }); } };   // set each time (not added once): a one-off listener kept the first map in memory for good
      if (townInfo.kb){ townInfo.kb = false; c.focus({ preventScroll: true }); }
      const isF = () => !!(window.r3IsFav && window.r3IsFav(l));
      const mkHead = () => `<button class="x" data-a="x" aria-label="Close">×</button><button class="r3-star ${isF() ? 'on' : ''}" data-a="fav" aria-label="${isF() ? 'Remove from favourites' : 'Save to favourites'}" title="Favourite">${isF() ? '★' : '☆'}</button><button class="r3-share" data-a="share" aria-label="Share this place" title="Share"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/></svg></button><h4>${esc(l.name)}</h4><button class="r3-info-ll" data-a="copy" title="Copy coordinates">${Math.abs(l.lat).toFixed(4)}° ${l.lat < 0 ? 'S' : 'N'}, ${Math.abs(l.lon).toFixed(4)}° ${l.lon < 0 ? 'W' : 'E'}</button>${l.pin && !isF() ? '<p class="r3-pin-tip">' + (l.sub ? esc(l.sub) + '. ' : '') + 'Tap ☆ to save this spot and name it</p>' : ''}`;
      if (!l.wx || Date.now() - l.wx.at > 10 * 60e3){
        c.innerHTML = mkHead() + '<div class="r3-info-load">Getting the weather…</div>';
        try {
          const r = await omFetch(`https://api.open-meteo.com/v1/forecast?latitude=${l.lat.toFixed(3)}&longitude=${l.lon.toFixed(3)}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,relative_humidity_2m,precipitation,cloud_cover,uv_index,is_day&hourly=temperature_2m,precipitation_probability,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,sunrise,sunset&timezone=auto&forecast_days=2`);
          if (!r.ok) throw 0; l.wx = { at: Date.now(), j: await r.json() };
        } catch { if (c._l === l) c.innerHTML = mkHead() + '<div class="r3-info-load">Couldn’t get the weather here. Try again soon.</div>'; return; }
      }
      if (c._l !== l || c.hidden) return;
      const j = l.wx.j, cu = j.current, d = j.daily, [ic, tx] = WMO(cu.weather_code, cu.is_day === 0), hm = s => { if (!s) return '–'; const h = +s.slice(11, 13); return `${h % 12 || 12}:${s.slice(14, 16)} ${h < 12 ? 'am' : 'pm'}`; };   // 5:59 am, like every other time on the card
      const i0 = Math.max(0, j.hourly.time.findIndex(t => t >= cu.time.slice(0, 13)));
      const hrs = j.hourly.time.slice(i0 + 1, i0 + 7).map((t, k) => { const i = i0 + 1 + k; return `<div><small>${+t.slice(11, 13) % 12 || 12}${+t.slice(11, 13) < 12 ? 'am' : 'pm'}</small><span>${WMO(j.hourly.weather_code[i], !!j.hourly.is_day && j.hourly.is_day[i] === 0)[0]}</span><b>${Math.round(j.hourly.temperature_2m[i])}°</b><em>${j.hourly.precipitation_probability[i] ?? 0}%</em></div>`; }).join('');
      c.innerHTML = mkHead() + `<div class="r3-info-now"><span class="ic">${ic}</span><span class="r3t">${Math.round(cu.temperature_2m)}°</span><span class="tx"><b>${tx}</b>Feels like ${Math.round(cu.apparent_temperature)}° · <em>${Math.round(d.temperature_2m_max[0])}°</em> / <i>${Math.round(d.temperature_2m_min[0])}°</i></span></div>
        <div class="r3-info-grid">
          <div><small>Wind</small><b>${Math.round(cu.wind_speed_10m)} km/h ${compass16(cu.wind_direction_10m)}</b><span>gusts ${Math.round(cu.wind_gusts_10m)}</span></div>
          <div><small>Rain today</small><b>${d.precipitation_probability_max[0] ?? 0}%</b><span>${(d.precipitation_sum[0] || 0).toFixed(1)} mm</span></div>
          <div><small>Humidity</small><b>${Math.round(cu.relative_humidity_2m)}%</b><span>cloud ${Math.round(cu.cloud_cover)}%</span></div>
          <div><small>UV now</small><b>${Math.round(cu.uv_index ?? 0)}</b><span>${(cu.uv_index ?? 0) >= 8 ? 'very high' : (cu.uv_index ?? 0) >= 6 ? 'high' : (cu.uv_index ?? 0) >= 3 ? 'moderate' : 'low'}</span></div>
          <div><small>Sunrise</small><b>${hm(d.sunrise[0])}</b></div><div><small>Sunset</small><b>${hm(d.sunset[0])}</b></div>
        </div><div class="r3-info-hrs">${hrs}</div>
        <div class="r3-info-src" id="r3InfoSrc"><span><i class="r3-tag mod">Model</i>for this spot · updated ${Math.max(0, Math.round((Date.now() - l.wx.at) / 60e3)) || 'just'}${Math.round((Date.now() - l.wx.at) / 60e3) ? ' min ago' : ' now'}</span></div>
        <div class="r3-pop-b"><button data-a="wx">Full forecast</button><button data-a="x">Close</button></div>`;
      infoExtras(l, c);
    }
    // the town card's extras: the nearest real station reading (observed) and how sure the forecast is (5 weather models compared)
    async function infoExtras(l, c){
      const SB = 'https://nkkhbtrrytctpfwjenrz.supabase.co/functions/v1/';
      const obsP = l.obs && Date.now() - l.obs.at < 10 * 60e3 ? Promise.resolve(l.obs.v) : fetch(`${SB}weather-obs?lat=${l.lat.toFixed(3)}&lon=${l.lon.toFixed(3)}`).then(r => r.ok ? r.json() : null).then(v => { l.obs = { at: Date.now(), v }; return v; }).catch(() => null);
      const M = ['ecmwf_ifs025', 'gfs_seamless', 'icon_seamless', 'gem_seamless', 'ukmo_seamless'];
      const cfP = omJSON(`https://api.open-meteo.com/v1/forecast?latitude=${l.lat.toFixed(2)}&longitude=${l.lon.toFixed(2)}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&models=${M.join(',')}&timezone=auto&forecast_days=3`, 3 * 3600e3).catch(() => null);
      const [o, cf] = await Promise.all([obsP, cfP]); if (c._l !== l || c.hidden) return; const box = c.querySelector('#r3InfoSrc'); if (!box) return;
      let html = '';
      if (o && !o.none && o.temp != null){ const tz = l.wx && l.wx.j && l.wx.j.timezone; let at = ''; try { at = new Date(o.time).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: tz || undefined }); } catch {}
        html += `<span title="${esc(o.source || '')}"><i class="r3-tag obs">Observed</i>${(+o.temp).toFixed(1)}° at ${esc(o.name)}${o.km >= 2 ? ` (${o.km} km)` : ''}${at ? ' · ' + at : ''}</span>`; }
      if (cf && cf.daily){ const dy = cf.daily, lv = i => { const hi = [], lo = [], rn = []; M.forEach(m => { const a = dy['temperature_2m_max_' + m], b = dy['temperature_2m_min_' + m], r = dy['precipitation_sum_' + m]; if (a && a[i] != null) hi.push(a[i]); if (b && b[i] != null) lo.push(b[i]); if (r && r[i] != null) rn.push(r[i]); });
          if (hi.length < 3) return 0; const sp = v => Math.max(...v) - Math.min(...v), wet = rn.filter(v => v >= 1).length, ag = rn.length ? Math.max(wet, rn.length - wet) / rn.length : 1, tS = Math.max(sp(hi), lo.length >= 3 ? sp(lo) : 0);
          return tS <= 3 && ag >= .8 ? 3 : tS > 6 || ag < .6 ? 1 : 2; };
        const W = { 3: 'confident', 2: 'fairly sure', 1: 'could change' }, bars = v => `<i class="r3-cf r3-cf${v}"><b></b><b></b><b></b></i>`, a0 = lv(0), a1 = lv(1);
        if (a0 || a1) html += `<span title="How closely 5 weather models (European, US, German, Canadian, UK) agree"><i class="r3-tag fc">Forecast</i>${a0 ? `today ${bars(a0)} ${W[a0]}` : ''}${a0 && a1 ? ' · ' : ''}${a1 ? `tomorrow ${bars(a1)} ${W[a1]}` : ''}</span>`; }
      if (html) box.insertAdjacentHTML('afterbegin', html);
    }
    let glide = null, lastMove = 0, resumeT = 0;
    const minDist = () => nearTown(tgt) || dist < 3 ? .03 : .3;
    el.addEventListener('pointerdown', ev => { el.setPointerCapture(ev.pointerId); pts.set(ev.pointerId, [ev.clientX, ev.clientY]); downAt = pts.size === 1 ? [ev.clientX, ev.clientY, performance.now()] : null; prev2 = null;
      clearTimeout(pinHold); if (downAt){ const d0 = downAt; pinHold = setTimeout(() => { if (downAt === d0 && pts.size === 1){ downAt = null; pinAt(d0[0], d0[1]); } }, 650); } });   // press and hold the ground: drop a pin there
    // ---- pins: press and hold anywhere to mark that exact spot, see its weather and coordinates, and save it as a favourite ----
    function pinAt(x, y){ const r = el.getBoundingClientRect(); ndc.set((x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1); ray.setFromCamera(ndc, cam);
      const gh = ray.intersectObject(ground)[0]; if (!gh) return; dropPin(gh.point.x, gh.point.z); }
    function dropPin(px, pz, given){   // given: a pin someone shared with you (its own name and exact position)
      if (!pinMk){ const c2 = document.createElement('canvas'); c2.width = 64; c2.height = 96; const x2 = c2.getContext('2d'); x2.fillStyle = '#FF3D6E'; x2.strokeStyle = '#fff'; x2.lineWidth = 5; x2.beginPath(); x2.moveTo(32, 92); x2.bezierCurveTo(28, 70, 6, 52, 6, 32); x2.arc(32, 32, 26, Math.PI, 0); x2.bezierCurveTo(58, 52, 36, 70, 32, 92); x2.closePath(); x2.fill(); x2.stroke(); x2.fillStyle = '#fff'; x2.beginPath(); x2.arc(32, 32, 9, 0, 7); x2.fill();
        const t2 = new THREE.CanvasTexture(c2); t2.colorSpace = THREE.SRGBColorSpace; pinMk = new THREE.Sprite(new THREE.SpriteMaterial({ map: t2, depthTest: false, transparent: true, sizeAttenuation: false })); pinMk.center.set(.5, 0); pinMk.scale.set(.035, .0525, 1); pinMk.renderOrder = 8; scene.add(pinMk); }
      pinMk.position.set(px, hMesh(px, pz) + .002, pz); pinMk.visible = true; if (!given) try { navigator.vibrate && navigator.vibrate(15); } catch {}
      const l = { name: given ? given.name : 'Pinned spot', sub: '', lat: given ? given.lat : latOf(pz), lon: given ? given.lon : lonOf(px), x: px, z: pz, pin: true }; townInfo(l);
      if (window.r3PlaceName) Promise.resolve(window.r3PlaceName(l.lat, l.lon)).then(nm => { if (!nm || !nm.name) return; l.sub = 'Near ' + nm.name + (nm.sub ? ', ' + nm.sub : '');   // where that is, in words: shown on the card and kept with the saved pin
        const c = document.getElementById('r3Info'), tip = c && !c.hidden && c._l === l && c.querySelector('.r3-pin-tip'); if (tip) tip.textContent = l.sub + '. Tap ☆ to save this spot and name it'; }).catch(() => {});
    }
    // desktop: right-click drops a pin too (and never the browser's Save Image menu, which a long press also brought up)
    el.addEventListener('contextmenu', ev => { ev.preventDefault(); if (ev.pointerType === 'touch' || ev.pointerType === 'pen') return; clearTimeout(pinHold); downAt = null; pinAt(ev.clientX, ev.clientY); });
    el.addEventListener('pointermove', ev => {
      if (!pts.has(ev.pointerId)) return; const [ox, oy] = pts.get(ev.pointerId);
      if (downAt && Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) < 8) return;   // still a tap
      if (live.on){ setLive(false); } hidePop();
      if (mode === 'orbit'){   // in orbit you steer the orbit itself: drag to spin it (flick to set its speed), up/down to rise or drop, pinch to zoom
        downAt = null; lastMove = performance.now(); pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
        const g = orb.follow ? 0 : hAt(orb.x, orb.z);
        if (pts.size === 1 && window.r3Hold && !ev.shiftKey){   // paused: drag the ground anywhere (shift-drag or two-finger twist still turns the view)
          if (orb.follow){ orb.follow = false; orb.x = fc.x; orb.z = fc.z; orb.Y = Math.max(.3, orb.Y - hAt(fc.x, fc.z)); orb.tY = orb.Y; }
          const fx = -Math.cos(orbA), fz = -Math.sin(orbA), rx = -fz, rz = fx, k = Math.max(orb.R, orb.Y) * 1.6 / el.clientWidth, dx = ev.clientX - ox, dy = ev.clientY - oy, lim = G * 1.4;
          orb.x = Math.max(-lim, Math.min(lim, orb.x - (rx * dx - fx * dy) * k)); orb.z = Math.max(-lim, Math.min(lim, orb.z - (rz * dx - fz * dy) * k)); return; }
        if (pts.size === 1){ const now2 = performance.now(), da = (ev.clientX - ox) * 1.3 / el.clientWidth;
          orbA += da; const dtm = Math.max(16, now2 - (orbVel.t || now2 - 16)) / 1000; orbVel.v = orbVel.v * .6 + (da / dtm) * .4; orbVel.t = now2;
          const f = Math.exp((ev.clientY - oy) * .004); orb.Y = g + Math.max(.02, Math.min(520, (orb.Y - g) * f)); orb.tY = orb.Y; }
        else if (pts.size === 2){ const [a, b] = [...pts.values()], dd = Math.hypot(a[0] - b[0], a[1] - b[1]);
          const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
          if (prev2){ const f = Math.max(.8, Math.min(1.25, prev2.dd / dd)); zoomOrbit(f); if (prev2.ang != null) orbA += Math.atan2(Math.sin(ang - prev2.ang), Math.cos(ang - prev2.ang)); } prev2 = { dd, ang, my: 0 }; }   // pinch to zoom, twist to turn
        return;
      }
      if (mode === 'stand'){
        downAt = null; standGrab(); pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
        if (pts.size === 1){ const k = 2.2 / el.clientHeight; sv.yaw += (ev.clientX - ox) * k; sv.pitch = Math.max(-.6, Math.min(1.2, sv.pitch + (ev.clientY - oy) * k)); }
        else if (pts.size === 2){ const [a, b] = [...pts.values()], dd = Math.hypot(a[0] - b[0], a[1] - b[1]);
          if (prev2) standWalk((dd - prev2.dd) * .0015); prev2 = { dd, ang: 0, my: 0 }; }
        return;
      }
      if (mode !== 'map') setMode('map'); downAt = null; glide = null; lastMove = performance.now();
      pts.set(ev.pointerId, [ev.clientX, ev.clientY]);
      if (pts.size === 1){
        // drag the ground under your finger
        const k = dist * 1.6 / el.clientHeight, dx = (ev.clientX - ox) * k, dy = (ev.clientY - oy) * k, c = Math.cos(heading), s2 = Math.sin(heading);
        tgt.x -= dx * c + dy * s2; tgt.z -= -dx * s2 + dy * c;
      } else if (pts.size === 2){
        const [a, b] = [...pts.values()], dd = Math.hypot(a[0] - b[0], a[1] - b[1]), ang = Math.atan2(b[1] - a[1], b[0] - a[0]), my = (a[1] + b[1]) / 2;
        if (prev2){ dist = Math.max(minDist(), Math.min(160, dist * prev2.dd / dd)); heading += ang - prev2.ang; tiltA = Math.max(.12, Math.min(1.45, tiltA + (my - prev2.my) * .006)); }
        prev2 = { dd, ang, my };
      }
    });
    const orbVel = { v: 0, t: 0 };
    // three set heights, always orbiting: above the clouds, the standard view, and just under the cloud base
    const HTS = { radar: [50, 300], max: [72, 86], high: [44, 30], mid: [30, 14], low: [13, 4.2] }, hts = document.getElementById('r3Hts');   // radar: high above, looking down on the wide radar map
    // approximate real altitude: the cloud base in SkyView stands for about 2,000 m (a typical rain-cloud base)
    const altM = y => Math.max(0, Math.round((y - hAt(fc.x, fc.z)) / TOP * 2000 / 50) * 50), fmtAlt = m => m.toLocaleString('en-AU') + ' m';
    const NAMES = { radar: 'Radar', max: 'Max', high: 'High', mid: 'Medium', low: 'Low' }, toFt = m => (Math.round(m * 3.281 / 100) * 100).toLocaleString('en-AU') + ' ft';
    const htLabel = (b, m) => {   // only touch the text when it changes (rewriting the buttons several times a second was swallowing taps)
      if (!b._s){ b.innerHTML = `<span>${NAMES[b.dataset.h]}</span><small><i></i><br><i></i></small>`; b._s = b.querySelectorAll('i'); }
      const a1 = b.dataset.h === 'radar' ? Math.round(m / 1000).toLocaleString('en-AU') + ' km' : fmtAlt(m), a2 = b.dataset.h === 'radar' ? 'wide view' : toFt(m); if (b._s[0].textContent !== a1) b._s[0].textContent = a1; if (b._s[1].textContent !== a2) b._s[1].textContent = a2; };
    let altT = 0;
    const altMk = document.getElementById('r3AltMk'), altTx = document.getElementById('r3AltTx'), ALT_MAX = 150000;
    function paintAltMeter(){ if (!altMk) return; const raw = Math.max(0, (cam.position.y - hAt(fc.x, fc.z)) / TOP * 2000), m = raw < 300 ? Math.round(raw / 10) * 10 : altM(cam.position.y), f = Math.log10(1 + m / 100) / Math.log10(1 + ALT_MAX / 100);
      altMk.style.bottom = altTx.style.bottom = (Math.max(0, Math.min(1, f)) * 100).toFixed(1) + '%';
      const low = m < 20, t = low ? 'Ground' : m >= 10000 ? (m / 1000).toFixed(m >= 100000 ? 0 : 1) + ' km' : m.toLocaleString('en-AU') + ' m', t2 = low ? 'level' : (Math.round(m * 3.281 / (m < 300 ? 10 : 100)) * (m < 300 ? 10 : 100)).toLocaleString('en-AU') + ' ft';   // close to the ground: finer steps, and never a bare "0 m"
      if (altTx.dataset.t !== t){ altTx.dataset.t = t; altTx.innerHTML = `<b>${t}</b><small>${t2}</small>`; } }
    function tickAlt(dt){ if (!hts || (altT += dt) < .2) return; altT = 0; paintAltMeter();
      hts.querySelectorAll('button').forEach(b => { const live = b.classList.contains('on'); htLabel(b, live ? altM(cam.position.y) : Math.round(HTS[b.dataset.h][1] / TOP * 2000 / 50) * 50); }); }
    function setHeight(k){ const v = HTS[k]; if (!v) return; orb.follow = true; orb.tR = v[0]; orb.tY = v[1]; hts.querySelectorAll('button').forEach(b => { const on = b.dataset.h === k; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); }
    if (hts){ hts.onclick = e => { const b = e.target.closest('button'); if (b && e.detail === 0) setHeight(b.dataset.h); }; hts.onpointerdown = e => { const b = e.target.closest('button'); if (b){ e.preventDefault(); setHeight(b.dataset.h); } }; setHeight((hts.querySelector('.on') || {}).dataset?.h || 'mid'); }
    function zoomOrbit(f){ if (hts) hts.querySelectorAll('button.on').forEach(b => { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); });   // your own zoom: no height button is "on" any more
      const g = orb.follow ? hAt(fc.x, fc.z) : hAt(orb.x, orb.z), R2 = Math.max(.004, Math.min(320, orb.R * f)), k = R2 / orb.R;
      orb.R = orb.tR = R2; orb.Y = orb.tY = g + Math.max(.004, Math.min(520, (orb.Y - g) * k)); }
    // let go and it goes straight back to circling, around whatever you were looking at, at the height you left it
    function resumeOrbit(){
      if (mode !== 'map') return; glide = null;
      orb.follow = false; orb.x = tgt.x; orb.z = tgt.z; orb.R = Math.max(.02, Math.hypot(cam.position.x - tgt.x, cam.position.z - tgt.z)); orb.Y = cam.position.y - hAt(tgt.x, tgt.z);
      orbA = Math.atan2(cam.position.z - tgt.z, cam.position.x - tgt.x); look.copy(tgt); mode = 'orbit'; mT = 0;
    }
    const up = ev => { if (downAt && performance.now() - downAt[2] < 500) tapAt(ev.clientX, ev.clientY); downAt = null; pts.delete(ev.pointerId); prev2 = null; if (!pts.size){ if (window.r3Auto === false) orb.spin = 0;   // auto-rotate off: it only moves while you're touching it
      else if (mode === 'orbit' && orbVel.t && performance.now() - orbVel.t < 120) orb.spinT = Math.max(-.45, Math.min(.45, orbVel.v * .5)); orbVel.v = 0; orbVel.t = 0; resumeOrbit(); } };
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    // keyboard: the 3D view can take focus; arrows turn it, up/down (or + and −) zoom
    el.tabIndex = 0; el.setAttribute('role', 'application'); el.setAttribute('aria-roledescription', '3D map');
    el.setAttribute('aria-label', '3D view. Left and right arrow keys turn it, up and down arrow keys (or + and −) zoom in and out, Enter shows the weather for the town in the middle.');
    el.addEventListener('keydown', ev => {
      if (ev.altKey || ev.ctrlKey || ev.metaKey) return; const k = ev.key;
      if (k === 'Escape'){ const c = document.getElementById('r3Info'); if (c && !c.hidden){ ev.preventDefault(); hideInfo(); } hidePop(); return; }
      if (k === 'Enter'){   // details for the town in the middle of the view
        ev.preventDefault(); const l = labels.find(isFocus) || labels.filter(q => q.sp.visible).sort((a, b) => Math.hypot(a.x - fc.x, a.z - fc.z) - Math.hypot(b.x - fc.x, b.z - fc.z))[0];
        if (l){ townInfo.kb = true; townInfo(l); } return; }
      if (k === 'p' || k === 'P'){ ev.preventDefault(); const r = el.getBoundingClientRect(); pinAt(r.left + r.width / 2, r.top + r.height * .6); return; }   // pin the spot in the middle of the view
      const turn = k === 'ArrowLeft' ? -1 : k === 'ArrowRight' ? 1 : 0, zin = k === 'ArrowUp' || k === '+' || k === '=', zout = k === 'ArrowDown' || k === '-' || k === '_';
      if (!turn && !zin && !zout) return; ev.preventDefault(); if (live.on) setLive(false); hidePop();
      if (mode === 'map') resumeOrbit(); if (mode !== 'orbit') return;
      if (turn){ orbA = (orbA ?? 0) + turn * (ev.shiftKey ? .45 : .15); orb.spin = 0; }
      else zoomOrbit(zin ? .82 : 1.22);
      lastMove = performance.now();
    });
    el.addEventListener('wheel', ev => { ev.preventDefault(); if (mode === 'stand'){ standGrab(); standWalk(-ev.deltaY * .0008); return; } if (mode === 'orbit'){ zoomOrbit(Math.exp(ev.deltaY * .002)); lastMove = performance.now(); return; } if (mode !== 'map') setMode('map'); dist = Math.max(minDist(), Math.min(160, dist * Math.exp(ev.deltaY * .002))); }, { passive: false });
    function mapCam(dt){
      if (glide){ const k2 = 1 - Math.exp(-dt * 3); tgt.x += (glide.x - tgt.x) * k2; tgt.z += (glide.z - tgt.z) * k2; dist += (glide.d - dist) * k2; if (Math.hypot(glide.x - tgt.x, glide.z - tgt.z) < .05) glide = null; }
      tgt.x = Math.max(-LIM, Math.min(LIM, tgt.x)); tgt.z = Math.max(-LIM, Math.min(LIM, tgt.z)); tgt.y = hAt(tgt.x, tgt.z);
      cam.position.set(tgt.x + Math.sin(heading) * Math.cos(tiltA) * dist, tgt.y + Math.sin(tiltA) * dist, tgt.z + Math.cos(heading) * Math.cos(tiltA) * dist);
      clampPos(cam.position); look.copy(tgt); cam.lookAt(look);
      // zoomed in close: load sharp photos and real buildings for wherever you're looking
      if (dist < 1.6 && !pts.size && !glide && performance.now() - lastMove > 800) loadCloseUpAt(tgt.x, tgt.z);
    }

    let ft = frames.length - 1, playing = true, hold2 = 1.5, raf = 0, last = performance.now();
    const sl = document.getElementById('r3Slider'); sl.max = frames.length - 1; sl.step = 'any';
    sl.oninput = () => { playing = false; document.getElementById('r3Play').textContent = '▶'; ft = +sl.value; show(ft); };
    document.getElementById('r3Play').onclick = () => { playing = !playing; document.getElementById('r3Play').textContent = playing ? '❚❚' : '▶'; tlPaint(); };
    // the timeline at the top: pause/play the radar loop, drag (or tap) the bar to pick a moment, arrow keys step through it
    const TL_IC = { pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>', play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.5v15l12-7.5z"/></svg>' };
    function tlPaint(){ const b = document.getElementById('r3TlPP'); if (!b) return; const k = playing ? 'pause' : 'play'; if (b.dataset.k !== k){ b.dataset.k = k; b.innerHTML = TL_IC[k]; b.setAttribute('aria-label', playing ? 'Pause the radar loop' : 'Play the radar loop'); } document.getElementById('r3Play').textContent = playing ? '❚❚' : '▶'; }
    window.r3TlPaint = tlPaint;
    const tlSet = v => { playing = false; ft = Math.max(0, Math.min(frames.length - 1, v)); hold2 = 1.5; show(ft); tlPaint(); };
    const tlAt = ev => { const ti = document.getElementById('r3TlI'); if (!ti) return; const r = ti.getBoundingClientRect(); tlSet((ev.clientX - r.left - ti.clientLeft) / Math.max(1, ti.clientWidth) * (frames.length - 1)); };
    { const tbox = document.getElementById('r3Time'); let tlDrag = false;
      tbox.onclick = ev => { if (ev.target.closest('#r3TlPP')){ ev.stopPropagation(); playing = !playing; if (playing && ft >= frames.length - 1){ ft = 0; hold2 = 1.5; } tlPaint(); } };
      tbox.onpointerdown = ev => { const ti = ev.target.closest('#r3TlI'); if (!ti) return; ev.preventDefault(); ev.stopPropagation(); tlDrag = true; try { ti.setPointerCapture(ev.pointerId); } catch {} tlAt(ev); };
      tbox.onpointermove = ev => { if (tlDrag) tlAt(ev); };
      tbox.onpointerup = tbox.onpointercancel = () => { tlDrag = false; };
      tbox.onkeydown = ev => { if (!ev.target.closest('#r3TlI')) return; const st2 = ev.shiftKey ? 2 : 1;
        if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown'){ ev.preventDefault(); tlSet(Math.ceil(ft - .01) - st2); }
        else if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp'){ ev.preventDefault(); tlSet(Math.floor(ft + .01) + st2); }
        else if (ev.key === 'Home'){ ev.preventDefault(); tlSet(0); } else if (ev.key === 'End'){ ev.preventDefault(); tlSet(frames.length - 1); }
        else if (ev.key === ' ' || ev.key === 'Enter'){ ev.preventDefault(); playing = !playing; tlPaint(); } }; }
    setTimeout(tlPaint, 0);
    document.getElementById('r3Play').textContent = '❚❚';
    document.getElementById('r3Credit').textContent = `${bom.rv ? 'Radar: RainViewer' : `Radar: ${bom.name} (${bom.km} km) © Bureau of Meteorology`} · Imagery © Esri, Maxar, Earthstar Geographics · Roads and places © OpenStreetMap contributors (OpenFreeMap) · Elevation © Mapzen/AWS Terrain · Heights exaggerated · Flashes mark storm-strength rain, not measured lightning · about ${Math.round(km)} km per square on the radar`;
    show(ft);
    const perf = { n: 0, t: 0, last: performance.now(), good: 0 }; let hidN = 0; const pageEl = document.getElementById('r3Page');
    let skipF = false; const loop = now => { raf = requestAnimationFrame(loop); if ((gfx === 'battery' || gfx === 'tv') && (skipF = !skipF)) return; try { loopBody(now); } catch (err) { r3Report(err); } };   // battery: every other frame (about 30 fps)   // a fault in one frame is reported on screen, and the view keeps going
    const loopBody = now => {
      const dt = Math.min(.05, (now - last) / 1000); last = now;
      { const on = !!window.r3Ring; if (ringMesh) ringMesh.visible = on; for (const m3 of edgeTexts) m3.visible = on; }
      { const Ly = window.r3Layers || {}, set = (o, on, dflt) => { if (!o) return; if (!on){ o.visible = false; o._lyOff = true; } else if (o._lyOff){ o.visible = dflt; o._lyOff = false; } };   // layer switches from the Layers panel
        set(rain, Ly.rain !== false, true); set(clouds, Ly.clouds !== false, !volMesh); set(sheet, Ly.clouds !== false, true); set(wLines, Ly.wind !== false, true); }   // the radar's edge ring: off unless you turn it on
      for (const m3 of edgeTexts){ const dd = cam.position.distanceTo(m3.geometry.boundingSphere ? m3.geometry.boundingSphere.center : (m3.geometry.computeBoundingSphere(), m3.geometry.boundingSphere.center)); const ta = Math.atan2(fc.z, fc.x), da = Math.abs(Math.atan2(Math.sin(m3.userData.mid - ta), Math.cos(m3.userData.mid - ta))), near = Math.hypot(fc.x, fc.z) > half * .6 ? Math.min(1, Math.max(0, (da - .35) / .2)) : 1;
        m3.material.opacity = Math.max(0, Math.min(1, (dd - 6) / 10)) * near;   // fades out when you're right up against it, or when it would sit on top of your town
        const out = cam.position.x * Math.cos(m3.userData.mid) + cam.position.z * Math.sin(m3.userData.mid) > half - 1.6, fl = out ? -1 : 1; if (m3.material.map.repeat.x !== fl){ m3.material.map.repeat.x = fl; m3.material.map.offset.x = out ? 1 : 0; } }
      tickFlight(dt); tickPlanes(dt); tickLive(dt); if (pinBall) kmSync(pinBall, cam, renderer.domElement); tickAlt(dt); tickSky(dt); tickWind(dt); placeOrbs(); tickAmb(); syncFavPins(dt);
      if (visGo.wait > 0) visGo.wait -= dt; else { const hiV = Math.max(0, Math.min(1, 1 - (cam.position.y - 60) / 40)); visU.value += Math.max(-dt * Math.max(visGo.rate, 1), Math.min(dt * visGo.rate, Math.min(visGo.to, hiV) - visU.value)); }   // up at the Radar height the 3D clouds (radar circle only) step aside
      deckU.value += (deckGo.to - deckU.value) * Math.min(1, dt * .8);
      if (sheet){ const above = Math.min(1, Math.max(0, (cam.position.y - sheet.position.y + 1) / 5)); sheet.material.opacity = .62 * visU.value * Math.min(1, deckU.value * 1.5) * above; sheet.visible = above > .01 && !volMesh; }   // the sheet only shows when you're looking down on it
      cGeo.setDrawRange(0, deckU.value < .02 ? zone.length * 2 : cN);   // no cloud deck reported: skip its points entirely
      if (mode === 'orbit' && (closeT -= dt) < 0){ closeT = .6;   // zoomed in close: load sharp photos around the spot you're looking at
        const tx = orb.follow ? fc.x : orb.x, tz = orb.follow ? fc.z : orb.z, near = Math.hypot(cam.position.x - tx, cam.position.y - hAt(tx, tz), cam.position.z - tz) * cellKm;
        const spot = { lat: n - (tz + half) / G * (n - s), lon: w + (tx + half) / G * (e - w), grid: true };
        closeUp.want = new Set();   // the close-ups this view needs right now (filled in by the calls below)
        if (near < 9) loadCloseUp(spot);
        // sharper photos where you're actually looking: the ground just ahead of the camera, toward the spot (low views look at it from far off)
        const altKm = Math.max(.05, (cam.position.y - hAt(cam.position.x, cam.position.z)) * 2000 / TOP / 1000), hx = tx - cam.position.x, hz = tz - cam.position.z, hd = Math.hypot(hx, hz) * cellKm;
        const ah = Math.min(hd, Math.max(.3, altKm * 2)), ax = cam.position.x + (hd > .01 ? hx / Math.hypot(hx, hz) : 0) * ah / cellKm, az = cam.position.z + (hd > .01 ? hz / Math.hypot(hx, hz) : 0) * ah / cellKm;
        const spot2 = { lat: n - (az + half) / G * (n - s), lon: w + (ax + half) / G * (e - w), grid: true }, km3 = Math.hypot(ah, altKm);
        window.r3CloseDbg = { near: +near.toFixed(2), km3: +km3.toFixed(2), alt: +altKm.toFixed(2), busy: closeUp.busy || 0, done: [...closeUp.done] };   // for testing
        if (km3 < 9) loadCloseUp(spot2); if (km3 < 3.2) loadCloseUp({ ...spot2, tier: 1 }); if (km3 < 1.4) loadCloseUp({ ...spot2, tier: 2 }); if (km3 < .6) loadCloseUp({ ...spot2, tier: 3 }); }   // closer still: sharper photos (about 2 m, then 1 m per pixel)   // cloud cover eases in when the place's weather arrives
      // keep it smooth on phones: if frames come slowly, draw at a lower resolution
      perf.n++; perf.t += (now - perf.last) / 1000; perf.last = now;
      if (pageEl.classList.contains('flying')){ perf.n = 0; perf.t = 0; } else if (perf.t > 2){ const fps = perf.n / perf.t; perf.n = 0; perf.t = 0; const pr = renderer.getPixelRatio();
        if (volMesh && fps < 45 && volU.steps.value > 28) volU.steps.value -= 4; else if (volMesh && fps > 57 && volU.steps.value < 44) volU.steps.value += 4;
        // Auto: a phone in Low Power Mode draws a steady ~30 fps on purpose; that isn't struggling, so don't blur for it.
        // Never go below 1 pixel per screen point (labels and roads turn to mush), and sharpen again once it's smooth or simply capped.
        else if (gfx === 'tv'){   // TV draws every other frame (about 30 fps): when even that slips, trade sharpness (down to 0.6) and cloud detail for smoothness
          if (fps < 24 && volMesh && volU.steps.value > 14) volU.steps.value -= 2;
          else if (fps < 24 && pr > .61){ renderer.setPixelRatio(Math.max(.6, pr - .1)); renderer.setSize(host.clientWidth, host.clientHeight); perf.good = 0; }
          else if (fps >= 28 && pr < prMax - .01 && ++perf.good >= 3){ renderer.setPixelRatio(Math.min(prMax, pr + .1)); renderer.setSize(host.clientWidth, host.clientHeight); perf.good = 0; } }
        else { const capped = fps >= 26 && fps <= 34, floor = Math.min(1, prMax);
          if (gfx === 'auto' && !capped && fps < 45 && pr > floor + .01){ renderer.setPixelRatio(Math.max(floor, pr - .25)); renderer.setSize(host.clientWidth, host.clientHeight); perf.good = 0; }
          else if (gfx === 'auto' && (fps > 52 || capped) && pr < prMax - .01 && ++perf.good >= 2){ renderer.setPixelRatio(Math.min(prMax, pr + .25)); renderer.setSize(host.clientWidth, host.clientHeight); perf.good = 0; } } }
      if (mode === 'map'){ if (rideK) rideHide(); mapCam(dt); }
      else {
        mT += dt; if (orbA === null) orbA = Math.atan2(dir.z, dir.x) + Math.PI; if (!flight && !pts.size){ orb.spin += ((rideOn() || window.r3Hold || window.r3Auto === false ? 0 : (orb.spinT ?? .12) * (window.r3Speed || 1)) - orb.spin) * Math.min(1, dt * 1.5); orbA += dt * orb.spin; }   // speed changes ease in, never a sudden whirl
        if (orb.follow && !pts.size){ const ke = 1 - Math.exp(-dt * (.9 + Math.min(1.6, Math.abs(orb.tY - orb.Y) / 25))); orb.R += (orb.tR - orb.R) * ke; orb.Y += (orb.tY - orb.Y) * ke; }
        if (orb.R < 1.6 && performance.now() - lastMove > 800) loadCloseUpAt(orb.x, orb.z); if (rideK && !rideOn()) rideHide(); const [p, l] = MODES[mode](mT), k = 1 - Math.exp(-dt * (mode === 'town' || mode === 'stand' ? 2.6 : rideK ? 3.2 : window.r3Auto === false && mode === 'orbit' ? 10 : 1.6));
        want.copy(p); clampPos(want); cam.position.lerp(want, k); look.lerp(l, k); cam.lookAt(look);
      }
      if (playing){ if (ft >= frames.length - 1){ hold2 -= dt; if (hold2 <= 0){ ft = 0; hold2 = 1.5; } } else ft = Math.min(frames.length - 1, ft + dt * Math.max(1, nowIdx) / 15); show(ft); }
      tickLabels(dt); tickLightning(dt);
      glows.forEach(g => { const d2 = Math.hypot(cam.position.x - g.position.x, cam.position.z - g.position.z) + (cam.position.y - g.position.y) * 2; g.material.opacity = g.userData.op * lightsK * Math.max(0, Math.min(1, (d2 - 1.5) / 4)); g.visible = lightsK > .01 && !(window.r3Layers && window.r3Layers.lights === false); });   // Settings › Town lights turns them off
      { const dh = Math.hypot(cam.position.x - fc.x, cam.position.z - fc.z), op = Math.max(0, Math.min(1, (dh - 1) / 3)); pin.material.opacity = .7 * op; pin.visible = dot.visible = op > .02; }
      { const hg = cam.position.y - hAt(cam.position.x, cam.position.z), nn = Math.max(.0008, Math.min(2.5, hg * .08)); if (Math.abs(cam.near - nn) > nn * .2){ cam.near = nn; cam.updateProjectionMatrix(); } }
      tickWxFx(dt); tickWideRadar(); scene.fog.far = (170 + cam.position.y * 2) * (1 - fogK * .5); scene.fog.near = (60 + cam.position.y) * (1 - fogK * .7);   // fog = the distance closes in (no flat sheets: they looked like a grey wall)
      cloudMat.uniforms.fogN.value = mat.uniforms.fogN.value = scene.fog.near; cloudMat.uniforms.fogF.value = mat.uniforms.fogF.value = scene.fog.far;
      cloudMat.uniforms.scale.value = renderer.domElement.height / (2 * Math.tan(cam.fov * Math.PI / 360));
      if (volMesh){ volU.t.value = now / 1000; volU.sun.value.copy(sunV); const cp = cam.position, inside = Math.abs(cp.x) < VE && Math.abs(cp.z) < VE && cp.y > volU.yR.value.x - cam.near * 2 && cp.y < volU.yR.value.y + cam.near * 2;
        const sd = inside ? THREE.BackSide : THREE.FrontSide; if (volMesh.material.side !== sd){ volMesh.material.side = sd; volMesh.material.needsUpdate = true; } }
      mat.uniforms.t.value = now / 1000; dot.position.y = TOP + 2.2 + Math.sin(now / 400) * .2;
      // while the globe flight covers this view, draw it only now and then (enough to have everything loaded onto the graphics chip) so the flight gets the phone's full attention
      const hidden = pageEl.classList.contains('flying'); hidN = hidden ? hidN + 1 : 0;
      skyDome.position.copy(cam.position);
      if (!hidden || hidN % 20 === 1) renderer.render(scene, cam);
    };
    raf = requestAnimationFrame(loop);
    const onResize = () => { const w2 = host.clientWidth, h2 = host.clientHeight; renderer.setSize(w2, h2); cam.aspect = w2 / h2; cam.updateProjectionMatrix(); };
    addEventListener('resize', onResize);
    function goTo(p, force){
      const x = (p.lon - w) / (e - w) * G - half, z = (n - p.lat) / (n - s) * G - half; if (Math.abs(x) > half - 1 || Math.abs(z) > half - 1) return false;
      if (!force && Math.hypot(x, z) > half * .4) return false;   // well off-centre: a better-placed radar may suit it (the caller checks, and flies there)
      let l = labels.find(q => q.name === p.name && Math.hypot(q.x - x, q.z - z) < 3) || labels.find(q => Math.hypot(q.x - x, q.z - z) < .6);
      if (!l){ const sp = new THREE.Sprite(new THREE.SpriteMaterial({ depthWrite: false, depthTest: false, transparent: true, sizeAttenuation: false, opacity: 0 }));
        sp.center.set(.5, 0); sp.renderOrder = 5; sp.position.set(x, hAt(x, z) + .5, z); scene.add(sp);
        l = { sp, home: false, home0: false, big: false, small: false, x, z, lat: p.lat, lon: p.lon, name: p.name }; drawLabel(l); labels.push(l); addTemps([l]); }
      setFocus(l); setMode('orbit'); return true;
    }
    function fadeSky(to, secs, wait = 0){ visGo.to = to; visGo.rate = 1 / Math.max(.1, secs); visGo.wait = wait; }
    function arrive(ang){ visU.value = 0; fadeSky(1, 3.5, .9); orb.follow = true; orb.R = 24; orb.Y = 22; orb.spin = 0; orbA = ang; const p0 = MODES.orbit(0); cam.position.copy(p0[0]); look.copy(fc3); cam.lookAt(look); }

    // ===== face-the-way-I'm-facing: tap the compass and the view turns to the direction the phone points (compass + tilt), then holds still
    let liveTurn = null;
    function tickLive(dt){
      if (live.on && !liveTurn && live.target != null){   // follow the phone smoothly: small wobbles are ignored, real turns glide
        const d = Math.atan2(Math.sin(live.target - live.hd), Math.cos(live.target - live.hd)); if (Math.abs(d) > .035) live.hd += d * Math.min(1, dt * 3.5);
        orbA = Math.atan2(Math.cos(live.hd), -Math.sin(live.hd));
        if (live.ptarget != null){ const dp = live.ptarget - live.pitch; if (Math.abs(dp) > .025) live.pitch += dp * Math.min(1, dt * 3.5); live.tilt = true; } }
      if (!liveTurn) return; liveTurn.t = Math.min(1, liveTurn.t + dt / 1.6); const q = liveTurn.t * liveTurn.t * (3 - 2 * liveTurn.t); orbA = liveTurn.from + (liveTurn.to - liveTurn.from) * q; if (liveTurn.t >= 1) liveTurn = null; }
    let samples = null;
    function onOrient(e){ const hd0 = typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0 ? e.webkitCompassHeading : (e.absolute && e.alpha != null ? 360 - e.alpha : null);
      if (live.on && hd0 != null) live.target = hd0 * Math.PI / 180;
      if (live.on && e.beta != null) live.ptarget = Math.max(-1.2, Math.min(1.4, (e.beta - 90) * Math.PI / 180));   // phone upright = horizon, tilt back to look up
      if (!samples) return; const hd = typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0 ? e.webkitCompassHeading : (e.absolute && e.alpha != null ? 360 - e.alpha : null);
      if (hd != null) samples.h.push(hd * Math.PI / 180); if (e.beta != null) samples.b.push(e.beta); }
    function liveCam(dt){
      const g = hAt(fc.x, fc.z), want = new THREE.Vector3(fc.x, g + .12, fc.z), k = Math.min(1, dt * 2.5); cam.position.lerp(want, k);
      const dirv = new THREE.Vector3(Math.sin(live.hd) * Math.cos(live.pitch), Math.sin(live.pitch), -Math.cos(live.hd) * Math.cos(live.pitch));
      look.lerp(cam.position.clone().addScaledVector(dirv, 10), k); cam.lookAt(look);
    }
    const say = (t, ms = 3000) => { const note = document.getElementById('r3Note'); note.textContent = t; note.style.display = ''; clearTimeout(say.t); say.t = setTimeout(() => { note.style.display = 'none'; }, ms); };
    async function setLive(on){
      const cmpEl = document.getElementById('r3Cmp');
      if (!on){ live.on = false; live.target = null; live.ptarget = null; live.tilt = false; liveTurn = null; orb.spinT = .12; removeEventListener('deviceorientation', onOrient); removeEventListener('deviceorientationabsolute', onOrient); cmpEl && cmpEl.classList.remove('live'); cmpEl && cmpEl.setAttribute('aria-pressed', 'false'); return; }
      try { if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function'){ const p2 = await DeviceOrientationEvent.requestPermission(); if (p2 !== 'granted') throw 0; } }
      catch { say('Motion access is needed — allow it in Settings › Safari › Motion & Orientation', 4500); return; }
      // read the phone for a moment and average, so a wobbly hand or a jumpy compass doesn't throw it off
      samples = { h: [], b: [] }; addEventListener('deviceorientation', onOrient); addEventListener('deviceorientationabsolute', onOrient); say('Hold still…', 1200);
      await new Promise(r => setTimeout(r, 900));
      const sm = samples; samples = null;
      if (!sm.h.length){ removeEventListener('deviceorientation', onOrient); removeEventListener('deviceorientationabsolute', onOrient); say('This phone isn’t giving a compass reading'); return; }
      const sx = sm.h.reduce((a2, h) => a2 + Math.sin(h), 0), cx3 = sm.h.reduce((a2, h) => a2 + Math.cos(h), 0); live.hd = Math.atan2(sx, cx3);
      const beta = sm.b.length ? sm.b.slice().sort((p, q) => p - q)[sm.b.length >> 1] : 90; live.pitch = Math.max(-.6, Math.min(1.2, (beta - 90) * Math.PI / 180));
      live.on = true; cmpEl && cmpEl.classList.add('live'); cmpEl && cmpEl.setAttribute('aria-pressed', 'true');
      if (mode !== 'orbit') setMode('orbit'); orb.follow = true; orb.spinT = 0; orb.spin = 0;
      const want = Math.atan2(Math.cos(live.hd), -Math.sin(live.hd));   // camera sits behind the town, looking across it the way you face
      liveTurn = { from: orbA ?? want, to: orbA + Math.atan2(Math.sin(want - orbA), Math.cos(want - orbA)), t: 0 };
      live.target = live.hd; live.ptarget = live.pitch; live.tilt = false; say('Turn your phone and the view follows. Tap the compass again to stop', 4000);
    }
    { const cmpEl = document.getElementById('r3Cmp'); if (cmpEl){ cmpEl.onclick = () => setLive(!live.on); cmpEl.onkeydown = e => { if (e.key === 'Enter' || e.key === ' '){ e.preventDefault(); setLive(!live.on); } }; } }
    // ===== extras: sun and sky, wind, rain arrival, storm tracking, thunder, clip recording =====
    const chipBox = document.getElementById('r3Chips');
    const setChip = (k, html) => { if (!chipBox) return; let c = chipBox.querySelector(`[data-k="${k}"]`); if (!html){ if (c) c.remove(); return; } if (!c){ c = document.createElement('span'); c.dataset.k = k; chipBox.appendChild(c); } c.innerHTML = html; };
    if (chipBox) chipBox.innerHTML = '';
    // -- the sun where it really is right now, and the sky, light and cloud colours to match (dawn, day, dusk, night)
    const sunDir = (lat, lon, ms) => { const r = Math.PI / 180, n = ms / 86400000 + 2440587.5 - 2451545, L = (280.46 + .9856474 * n) % 360, g = ((357.528 + .9856003 * n) % 360) * r,
        lam = (L + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * r, eps = (23.439 - 4e-7 * n) * r, ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)), dec = Math.asin(Math.sin(eps) * Math.sin(lam)),
        H = ((280.46061837 + 360.98564736629 * n + lon) % 360) * r - ra, la = lat * r, el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H)),
        az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(H));
      return { el, az, v: new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)) }; };
    const C = h => new THREE.Color(h), mixC = (a, b, t) => a.clone().lerp(b, Math.max(0, Math.min(1, t)));
    const SK = { night: [C('#04070F'), C('#0B1426'), C('#18233A')], dawn: [C('#1C2B4C'), C('#6A5C82'), C('#E8A070')], day: [C('#3C6CAE'), C('#78A2D4'), C('#B7CFE6')] };
    const starG = new THREE.BufferGeometry(), sp3 = []; for (let i = 0; i < 1200; i++){ const v = new THREE.Vector3().randomDirection(); if (v.y < .05) v.y = -v.y + .05; v.normalize().multiplyScalar(380); sp3.push(v.x, v.y, v.z); }
    starG.setAttribute('position', new THREE.Float32BufferAttribute(sp3, 3));
    // the real sky above this place right now (alt/az), turning slowly with the Earth
    const localDir = (ra, dec) => { const r = Math.PI / 180, H = (gmstDeg(Date.now()) + here.lon - ra) * r, la = here.lat * r, d = dec * r,
        el = Math.asin(Math.sin(la) * Math.sin(d) + Math.cos(la) * Math.cos(d) * Math.cos(H)), az = Math.atan2(-Math.sin(H), Math.tan(d) * Math.cos(la) - Math.sin(la) * Math.cos(H));
      return new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)); };
    const realSky = buildSky(localDir, 360); scene.add(realSky); realSky.setOpacity(0);
    const stars = new THREE.Points(starG, new THREE.PointsMaterial({ color: 0xffffff, size: 1.5, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false })); scene.add(stars);
    // -- the sun and moon in their real places; the moon drawn at its real phase, its lit edge always facing the sun as you orbit
    const moonDir = (lat, lon, ms) => { const r = Math.PI / 180, d = ms / 86400000 + 2440587.5 - 2451545, L = 218.316 + 13.176396 * d, M = (134.963 + 13.064993 * d) * r, F = (93.272 + 13.229350 * d) * r;
      const lam = (L + 6.289 * Math.sin(M)) * r, bet = 5.128 * Math.sin(F) * r, eps = 23.439 * r;
      const ra = Math.atan2(Math.sin(lam) * Math.cos(eps) - Math.tan(bet) * Math.sin(eps), Math.cos(lam)), dec = Math.asin(Math.sin(bet) * Math.cos(eps) + Math.cos(bet) * Math.sin(eps) * Math.sin(lam));
      const H = ((280.46061837 + 360.98564736629 * d + lon) % 360) * r - ra, la = lat * r, el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(H)),
        az = Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(H));
      return { el, v: new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)) }; };
    const orbSprite = (c2, size) => { const t3 = new THREE.CanvasTexture(c2); t3.colorSpace = THREE.SRGBColorSpace; const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t3, transparent: true, fog: false, depthWrite: false })); sp.scale.set(size, size, 1); sp.renderOrder = -1; scene.add(sp); return sp; };
    const sunC = document.createElement('canvas'); sunC.width = sunC.height = 128; { const x = sunC.getContext('2d'), gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(255,252,235,1)'); gr.addColorStop(.16, 'rgba(255,244,200,1)'); gr.addColorStop(.22, 'rgba(255,220,150,.55)'); gr.addColorStop(1, 'rgba(255,200,120,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128); }
    const sunS = orbSprite(sunC, 60);
    const moonC = document.createElement('canvas'); moonC.width = moonC.height = 128; const moonS = orbSprite(moonC, 16); let moonK = -1;
    function paintMoon(k){   // k = how much is lit, 0 new .. 1 full; the lit side is drawn on the right and turned toward the sun
      const x = moonC.getContext('2d'), c = 64, r = 46; x.clearRect(0, 0, 128, 128);
      const glow = x.createRadialGradient(c, c, r * .9, c, c, 64); glow.addColorStop(0, `rgba(220,230,255,${.25 * k})`); glow.addColorStop(1, 'rgba(220,230,255,0)'); x.fillStyle = glow; x.fillRect(0, 0, 128, 128);
      x.fillStyle = 'rgba(70,80,105,.55)'; x.beginPath(); x.arc(c, c, r, 0, 7); x.fill();   // the dark part, faintly lit by the Earth
      x.save(); x.beginPath(); x.arc(c, c, r, -Math.PI / 2, Math.PI / 2); const rx = Math.abs(r * (1 - 2 * k));
      if (k < .5) x.ellipse(c, c, Math.max(.01, rx), r, 0, Math.PI / 2, -Math.PI / 2, true); else x.ellipse(c, c, Math.max(.01, rx), r, 0, Math.PI / 2, Math.PI * 1.5, false);
      x.closePath(); x.clip(); const lg = x.createRadialGradient(c - 8, c - 10, 4, c, c, r); lg.addColorStop(0, '#FBFBF4'); lg.addColorStop(1, '#D9DACF'); x.fillStyle = lg; x.fillRect(0, 0, 128, 128);
      x.fillStyle = 'rgba(150,152,140,.35)'; [[50, 50, 9], [74, 44, 6], [68, 72, 11], [44, 78, 6], [82, 66, 5]].forEach(([a, b, rr]) => { x.beginPath(); x.arc(a, b, rr, 0, 7); x.fill(); }); x.restore();
      moonS.material.map.needsUpdate = true; }
    let sunV = new THREE.Vector3(0, 1, 0), moonV = new THREE.Vector3(0, -1, 0);
    const cmp = document.getElementById('r3Cmp'), dial = cmp && cmp.querySelector('.r3-dial'), cmpTxt = cmp && cmp.querySelector('b'); let lastHd = 999;
    function tickCompass(){ if (!cmp) return; const f = look.clone().sub(cam.position), hd = (Math.atan2(f.x, -f.z) * 180 / Math.PI + 360) % 360;   // which way the camera faces (0 = north)
      if (Math.abs(hd - lastHd) < .5) return; lastHd = hd; dial.style.transform = `rotate(${-hd}deg)`; dial.style.setProperty('--hd', hd + 'deg'); const c8 = ['N','NE','E','SE','S','SW','W','NW'][Math.round(hd / 45) % 8]; if (cmpTxt.textContent !== c8){ cmpTxt.textContent = c8; cmp.setAttribute('aria-label', `Compass: facing ${['north','north-east','east','south-east','south','south-west','west','north-west'][Math.round(hd / 45) % 8]}. Turn the view to face the way your phone points`); } }
    function placeOrbs(){ tickCompass(); realSky.position.copy(cam.position); realSky.cycle(performance.now() / 1000);
      // shown in their true compass direction, with height in the sky squeezed down so they sit in view as you circle
      const low = v => { const el = Math.asin(Math.max(-1, Math.min(1, v.y))), e2 = el > 0 && !live.on ? el * .42 : el, h = Math.hypot(v.x, v.z) || 1; return new THREE.Vector3(v.x / h * Math.cos(e2), Math.sin(e2), v.z / h * Math.cos(e2)); };
      sunS.position.copy(cam.position).addScaledVector(low(sunV), 340); moonS.position.copy(cam.position).addScaledVector(low(moonV), 330);
      sunS.visible = sunV.y > -.04; moonS.visible = moonV.y > -.04;
      const inv = cam.matrixWorldInverse, sc = sunV.clone().transformDirection(inv), mc = moonV.clone().transformDirection(inv), t4 = sc.sub(mc.clone().multiplyScalar(sc.dot(mc)));
      moonS.material.rotation = Math.atan2(t4.y, t4.x);
    }
    let skyT2 = 99;
    function tickSky(dt){ if ((skyT2 += dt) < 30) return; skyT2 = 0;
      const md = moonDir(here.lat, here.lon, Date.now()); moonV = md.v; const sd0 = sunDir(here.lat, here.lon, Date.now()); sunV = sd0.v;
      const k = (1 - Math.cos(sunV.angleTo(moonV))) / 2; if (Math.abs(k - moonK) > .01){ moonK = k; paintMoon(k); }
      moonS.material.opacity = .55 + .45 * (1 - Math.max(0, Math.min(1, (Math.sin(sd0.el) + .1) / .35)));
      const sd = sd0, e = Math.sin(sd.el), day = Math.max(0, Math.min(1, (e + .1) / .35)), tw = Math.exp(-(((sd.el * 180 / Math.PI) / 7) ** 2)); lightsK = Math.max(0, Math.min(1, 1 - day * 1.6)); ambDay = day;
      const col = i => mixC(mixC(SK.night[i], SK.day[i], day), SK.dawn[i], tw * .75);
      const top = col(0), mid = col(1), hor = col(2); paintSky('#' + top.getHexString(), '#' + mid.getHexString(), '#' + hor.getHexString());
      const fogc = mixC(hor, mid, .35); scene.fog.color.copy(fogc); skyU.hor.value.copy(fogc); scene.background.copy(fogc); cloudMat.uniforms.fogC.value.copy(fogc); mat.uniforms.fogC.value.copy(fogc); far.material.color.copy(fogc);
      (sd.v.y > -.05 ? sunL.position.copy(sd.v.clone().multiplyScalar(100).setY(Math.max(8, sd.v.y * 100))) : sunL.position.copy(moonV.clone().multiplyScalar(100).setY(Math.max(30, moonV.y * 100))));   // light from the moon's side at night
      sunL.color.copy(mixC(C('#ffffff'), C('#FFB27A'), tw * .8 * Math.min(1, day / .3)));   // warm low sun at dawn and dusk; nights keep their brightness so the land stays readable
      ambL.intensity = 1.05 + .55 * day; ambL.color.copy(mixC(mixC(C('#9FB2E6'), C('#ffffff'), day), C('#FFD2A8'), tw * day * .55)); litU.value = .5 + .5 * Math.max(day, tw * .6);   // at night the land stays softly lit, as if by moonlight
      const clr = wxNow && wxNow.cloud_cover != null ? 1 - Math.min(.92, wxNow.cloud_cover / 100 * .95) : 1;   // cloud over this place hides the stars
      stars.material.opacity = Math.max(0, .85 - day * 1.6) * .6 * clr; realSky.setOpacity(Math.max(0, 1 - day * 1.8) * clr);
    }
    // -- wind: real wind for this place slants the rain and drifts faint streaks across the ground
    const WN = 360, wPos = new Float32Array(WN * 6), wP = Array.from({ length: WN }, () => ({ x: (Math.random() - .5) * 60, z: (Math.random() - .5) * 60, y: .8 + Math.random() * 3.5, life: Math.random() * 4 }));
    const wGeo = new THREE.BufferGeometry(); wGeo.setAttribute('position', new THREE.BufferAttribute(wPos, 3));
    const wLines = new THREE.LineSegments(wGeo, new THREE.LineBasicMaterial({ color: 0xE6F0FF, transparent: true, opacity: 0, depthWrite: false })); wLines.frustumCulled = false; scene.add(wLines);
    const wv = new THREE.Vector2(); let wKmh = 0;
    function tickAmb(){ if (!amb.ctx) return; const cl = v => Math.max(0, Math.min(1, v)), hh = cam.position.y - hAt(cam.position.x, cam.position.z), c = wxNow || {}, pr = +c.precipitation || 0, wc = +c.weather_code || 0;
      const wet = pr > 0 || (wc >= 51 && wc <= 67) || (wc >= 80 && wc <= 99), tC = c.temperature_2m == null ? 15 : c.temperature_2m, low = cl(1 - (hh - 3) / 10), A = amb.A.ground;
      A.wind = (.1 + .9 * cl(wKmh / 45)) * (.55 + .45 * cl(hh / 30));   // the place's real wind, a little stronger up high
      A.rain = wet ? cl(.35 + Math.sqrt(pr / 6)) * cl(1 - (hh - TOP) / 20) : 0;   // raining here now (current conditions)
      A.birds = !wet && wc < 70 && tC > 3 && wKmh < 45 ? cl((ambDay - .25) / .5) * low : 0;
      A.crickets = !wet && ambDay < .1 && tC >= 15 && wKmh < 25 ? low * .8 : 0; }
    const getWx = (tries) => omFetch(`https://api.open-meteo.com/v1/forecast?latitude=${here.lat.toFixed(3)}&longitude=${here.lon.toFixed(3)}&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,weather_code,temperature_2m,relative_humidity_2m,precipitation&wind_speed_unit=kmh&timezone=auto`).then(r => { if (!r.ok) throw 0; return r.json(); }).then(j => {
      if (j.timezone){ placeTZ = j.timezone; lastLabel = ''; startClock(j.timezone, j.utc_offset_seconds); }   // redraw the timeline in local time
      const c = j.current; if (!c) return; wKmh = c.wind_speed_10m;
      wxNow = c; applyWxFx();
      if (c.cloud_cover != null && !cloudField && !satU.value){ cLoc.fill(1, zone.length * 2); locAttr.needsUpdate = true; deckGo.to = cc01(c.cloud_cover); buildVol(); }   // until the area forecast arrives: this town's cover everywhere
      const to = (c.wind_direction_10m + 180) * Math.PI / 180; wv.set(Math.sin(to), -Math.cos(to));
      windU.value.copy(wv).multiplyScalar(Math.min(.12, wKmh / 400)); wLines.material.opacity = Math.min(.32, .08 + wKmh / 140);
      const pts = ['N','NE','E','SE','S','SW','W','NW'][Math.round(c.wind_direction_10m / 45) % 8];
      setChip('wind', `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h7"/></svg>${Math.round(wKmh)} km/h ${pts}${c.wind_gusts_10m > wKmh + 10 ? ` · gusts ${Math.round(c.wind_gusts_10m)}` : ''}`);
    }).catch(() => { if (tries > 0 && st) setTimeout(() => getWx(tries - 1), 2500); });   // retry: the local time depends on this
    getWx(3);
    // ---- weather effects from this place's current conditions: ground fog, frost, cloud hiding the stars ----
    let wxNow = null, fogK = 0, fogGo = 0, frostGo = 0;
    // ground fog texture: soft tileable noise clumps (the old sine-product pattern tiled into a visible crosshatch from above)
    const fogTex = (() => { const N = 256, c2 = document.createElement('canvas'); c2.width = c2.height = N; const x = c2.getContext('2d'), id = x.createImageData(N, N), d = id.data;
      let sd = 1234567; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
      const oct = [4, 8, 16, 32].map(P => { const g = new Float32Array(P * P); for (let k = 0; k < g.length; k++) g[k] = rnd(); return { P, g }; });
      const tn = ({ P, g }, u, v) => { const X = u * P, Y = v * P, x0 = Math.floor(X), y0 = Math.floor(Y), fx = X - x0, fy = Y - y0, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy),
        a = g[(y0 % P) * P + x0 % P], b = g[(y0 % P) * P + (x0 + 1) % P], c = g[((y0 + 1) % P) * P + x0 % P], e = g[((y0 + 1) % P) * P + (x0 + 1) % P];
        return a + (b - a) * sx + (c - a) * sy + (a - b - c + e) * sx * sy; };
      for (let y = 0; y < N; y++) for (let x2 = 0; x2 < N; x2++){ const u = x2 / N, v = y / N; let n = 0, a = .55, t = 0; for (const o of oct){ n += a * tn(o, u, v); t += a; a *= .5; } n /= t;
        const k = (y * N + x2) * 4; d[k] = d[k + 1] = d[k + 2] = 255; d[k + 3] = Math.max(0, Math.min(255, (n - .42) * 600)); }
      x.putImageData(id, 0, 0); const t3 = new THREE.CanvasTexture(c2); t3.wrapS = t3.wrapT = THREE.RepeatWrapping; t3.repeat.set(5, 5); return t3; })();
    const fogEdge = (() => { const c2 = document.createElement('canvas'); c2.width = c2.height = 128; const x = c2.getContext('2d'), g = x.createRadialGradient(64, 64, 20, 64, 64, 64); g.addColorStop(0, '#fff'); g.addColorStop(.7, '#bbb'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c2); })();   // soft round edge
    const gH0 = hAt(px, pz), fogs = [.35, .9, 1.6].map((dy, i) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(G * 1.5, G * 1.5).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: fogTex.clone(), alphaMap: fogEdge, color: 0xE9EEF3, transparent: true, opacity: 0, depthWrite: false, fog: true }));
      m.material.map.repeat.set(2 + i * .6, 2 + i * .6); m.material.map.needsUpdate = true; m.position.set(0, gH0 + dy, 0); m.renderOrder = 1; m.visible = false; scene.add(m); return m; });
    // valley fog: a soft layer that fills the low ground around the town and stops where the hills rise out of it (only when
    // fog is reported, or lightly when the air is near-saturated and still). It's a surface at the fog top whose thickness at each
    // point is how far the ground sits below it, so it hugs the land: thick in valleys, thinning to nothing up the slopes.
    const vf = (() => { const mPer = G / (2 * bom.km) * EXv / 1000, full = 380 * mPer, R = Math.min(half * .9, 22 / km);
      // fog top: 150 m above the town, but never less than a full layer above the lowest ground nearby (so a town by the sea still sits in fog)
      let low = gH0; for (let gy = 0; gy < G; gy++) for (let gx = 0; gx < G; gx++){ if (Math.hypot(gx - half + .5 - px, gy - half + .5 - pz) < R) low = Math.min(low, hAtCell(gx, gy)); }
      const top = Math.max(gH0 + 150 * mPer, low + full);   // thin at the edges: it only reaches full strength in deep valleys
      const g2 = new THREE.PlaneGeometry(G, G, G - 1, G - 1), p2 = g2.attributes.position, dep = new Float32Array(p2.count);
      for (let i = 0; i < p2.count; i++){ p2.setZ(i, top); dep[i] = Math.max(0, top - hAtCell(i % G, Math.floor(i / G))) / full; }
      g2.setAttribute('aDepth', new THREE.BufferAttribute(dep, 1));
      const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false,
        uniforms: { uOp: { value: 0 }, uT: { value: 0 }, uWind: { value: new THREE.Vector2() }, uCol: { value: new THREE.Color(0xEEF2F6) }, uC: { value: new THREE.Vector2(px, pz) }, uR: { value: R } },
        vertexShader: `attribute float aDepth; varying float vD; varying vec2 vW; varying vec3 vP; void main(){ vD = aDepth; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xz; vP = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: `uniform float uOp, uT, uR; uniform vec2 uWind, uC; uniform vec3 uCol; varying float vD; varying vec2 vW; varying vec3 vP;
          float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
          void main(){ vec2 q = vW * .35 - uWind * uT; float wisp = n(q) * .55 + n(q * 2.3 + 7.0) * .3 + n(q * 5.1 - 3.0) * .15;
            float edge = 1.0 - smoothstep(uR * .45, uR, distance(vW, uC) + (n(vW * .12 + 3.0) - .5) * uR * .5);   // ragged, not a neat circle
            float dd = smoothstep(.05, 1.0, vD + (n(vW * 1.7 + uT * .02) - .5) * .5);
            float look = mix(.3, 1.0, smoothstep(.04, .45, abs(normalize(cameraPosition - vP).y)));   // seen side-on it's a thin veil, not a floor
            float a = dd * dd * mix(.2, 1.0, wisp) * edge * look * uOp; if (a < .004) discard; gl_FragColor = vec4(uCol, a); }` });
      const m = new THREE.Mesh(g2, mat); m.rotation.x = -Math.PI / 2; m.renderOrder = 2; m.visible = false; scene.add(m); return m; })();
    window.r3FogPreview = v => { fogGo = fogK = Math.max(0, Math.min(1, +v || 0)); fogPrev = true; if (window.r3Layers) window.r3Layers.fog = true; };   // for testing the look: r3FogPreview(1) in the console
    let fogPrev = false;
    try { const fq = new URLSearchParams(location.search).get('fog'); if (fq != null) window.r3FogPreview(fq === '' ? 1 : fq); } catch {}   // ?fog=1 in the address shows the fog look without waiting for foggy weather
    function applyWxFx(){ const c = wxNow; if (!c) return;
      const code = c.weather_code, wet = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
      if (!fogPrev) fogGo = code === 45 || code === 48 ? 1 : (c.relative_humidity_2m >= 98 && c.wind_speed_10m < 8 && !wet ? .35 : 0);   // reported fog; or near-saturated still air (a light haze)
      const sd = sunDir(here.lat, here.lon, Date.now()), early = sd.el < .35 && sd.v.x > 0;   // night, or the sun still low in the east (morning)
      frostGo = c.temperature_2m != null && c.temperature_2m <= 2 && !wet && (sd.el < 0 || early) ? Math.min(1, (2.5 - c.temperature_2m) / 4) : 0; }
    function tickWxFx(dt){
      fogK += ((window.r3Layers && window.r3Layers.fog === false ? 0 : fogGo) - fogK) * Math.min(1, dt * .6);   // Settings › Fog turns it off
      fogs.forEach(m => { m.visible = false; });
      { const U = vf.material.uniforms; U.uOp.value = fogK * .6; vf.visible = fogK > .01; if (vf.visible){ U.uT.value += dt; U.uWind.value.set(.03 + wv.x * wKmh * .004, wv.y * wKmh * .004); U.uCol.value.copy(scene.fog.color).lerp(new THREE.Color(0xF2F5F8), .7); } }   // the flat fog sheets stay hidden: fog shows as haze closing in instead
      if (roadsL){ const hh = cam.position.y - hAt(cam.position.x, cam.position.z), ro = Math.max(0, Math.min(1, (hh - 3) / 5)); roadsL.material.opacity = ro; roadsL.visible = ro > .01 && !(window.r3Layers && window.r3Layers.roads === false); }
      { const on = !(window.r3Layers && window.r3Layers.roads === false); roadsFar.forEach(m => { m.visible = on; }); }   // Settings › Roads turns them off altogether   // roads fade out below about 2,000 m
      const fr = frostGo; [ground, outer, wideMap].forEach(g => { if (g && g.material && g.material.emissive){ g.material.emissive.setRGB(.55 * fr * .32, .66 * fr * .32, .8 * fr * .32); } });
    }
    // cloud cover across the whole area: forecasts on a 5 x 5 grid of spots, blended smoothly, so it's overcast where the towns around are overcast
    const cc01 = v => Math.max(0, Math.min(1, (v - 15) / 80));   // 15% or less: clear; 95%+: full cover
    let cloudField = null;
    // real clouds from the weather satellites (NASA GIBS, infrared, every 10 minutes): Himawari over Asia-Pacific and Australia, GOES over the Americas.
    // Colder (brighter) than the clear ground around it = cloud; the coloured very cold tops of storms = full cloud.
    const SAT = lon => (lon >= 70 || lon < -175) ? ['Himawari_AHI_Band13_Clean_Infrared', 'Himawari-9'] : lon < -110 ? ['GOES-West_ABI_Band13_Clean_Infrared', 'GOES-West'] : lon < -30 ? ['GOES-East_ABI_Band13_Clean_Infrared', 'GOES-East'] : null;
    let satName = null;
    async function satField(){
      const [[s0, w0], [n0, e0]] = bom.bounds, cy = (s0 + n0) / 2, cx = (w0 + e0) / 2, sat = SAT(cx); if (!sat) return null;
      const hl = (n0 - s0) * 1.5, hw = (e0 - w0) * 1.5, b = [cy - hl, cx - hw, cy + hl, cx + hw], N = 256;   // out to the edge of the wider map around the radar
      const r = await fetch(`https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=${sat[0]}&CRS=EPSG:4326&BBOX=${b.map(v => v.toFixed(3))}&WIDTH=${N}&HEIGHT=${N}&FORMAT=image/png&STYLES=`);
      if (!r.ok) throw 0; const bmp = await createImageBitmap(await r.blob()), c = document.createElement('canvas'); c.width = c.height = N;
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0); const d = x.getImageData(0, 0, N, N).data;
      const vals = []; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 128 && Math.abs(d[i] - d[i + 1]) + Math.abs(d[i] - d[i + 2]) < 7) vals.push(d[i]);
      if (vals.length < N * N * .3) return null;   // mostly missing: don't trust it
      vals.sort((a, b2) => a - b2); const base = vals[Math.floor(vals.length * .15)], lo = Math.max(85, Math.min(130, base + 16)), hi = lo + 50;   // clear-ground brightness from the scene itself (warm by day, cooler at night)
      // brightness → temperature (the standard infrared scale: brighter is colder), then cloud-top height from how much colder than the ground it is (about 6.5 °C per km)
      const tempK = v => v > 176 ? 418 - v : 330 - v / 2, tGround = tempK(base);
      const f = new Float32Array(N * N).fill(-1), hk = new Float32Array(N * N);
      for (let i = 0, k = 0; i < d.length; i += 4, k++){ if (d[i + 3] <= 128) continue; const col = Math.abs(d[i] - d[i + 1]) + Math.abs(d[i] - d[i + 2]) >= 7;
        f[k] = col ? 1 : Math.max(0, Math.min(1, (d[i] - lo) / (hi - lo))); hk[k] = Math.max(.6, Math.min(13, (tGround - (col ? 212 : tempK(d[i]))) / 6.5)); }
      satName = sat[1];
      const satH = (lat, lon) => { const u = Math.round((lon - b[1]) / (b[3] - b[1]) * (N - 1)), v = Math.round((b[2] - lat) / (b[2] - b[0]) * (N - 1)); if (u < 0 || v < 0 || u > N - 1 || v > N - 1) return 0;
        let sw = 0, sh = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++){ const xx = Math.min(N - 1, Math.max(0, u + dx)), yy = Math.min(N - 1, Math.max(0, v + dy)), q = f[yy * N + xx]; if (q > .05){ sw += q; sh += q * hk[yy * N + xx]; } }
        return sw ? sh / sw : 0; };   // km above the ground, from the cloudiest pixels nearby
      const cov = (lat, lon) => { const u = (lon - b[1]) / (b[3] - b[1]) * (N - 1), v = (b[2] - lat) / (b[2] - b[0]) * (N - 1); if (u < 0 || v < 0 || u > N - 1 || v > N - 1) return -1;
        const edgeK = Math.min(1, Math.min(u, v, N - 1 - u, N - 1 - v) / ((N - 1) * .14)); if (edgeK < 1){ const v0 = cov0(u, v); return v0 < 0 ? v0 : v0 * edgeK; }   // fade out towards the satellite picture's edges: no square of cloud
        return cov0(u, v); };
      const cov0 = (u, v) => {
        const i = Math.min(N - 2, Math.floor(u)), j = Math.min(N - 2, Math.floor(v)), a = u - i, c2 = v - j, g = (xx, yy) => f[yy * N + xx];
        const q = [g(i, j), g(i + 1, j), g(i, j + 1), g(i + 1, j + 1)]; if (q.some(z => z < 0)) return Math.max(...q);
        return (q[0] * (1 - a) + q[1] * a) * (1 - c2) + (q[2] * (1 - a) + q[3] * a) * c2; };
      return { cov, h: satH };
    }
    // a thin sheet of cloud drawn straight from the satellite picture, so from up high the cloud has the real shapes (bands, streaks, gaps);
    // the 3D puffs give it body up close
    let sheet = null;
    function buildSheet(satF){
      const [[s0, w0], [n0, e0]] = bom.bounds, S2 = 384, ext = G * 1.45, c = document.createElement('canvas'); c.width = c.height = S2; const x = c.getContext('2d'), img = x.createImageData(S2, S2);
      const hs = [];
      for (let j = 0; j < S2; j++) for (let i = 0; i < S2; i++){ const X = -ext + (i + .5) / S2 * 2 * ext, Z = -ext + (j + .5) / S2 * 2 * ext, la = n0 - (Z + half) / G * (n0 - s0), lo = w0 + (X + half) / G * (e0 - w0);
        const v = satF.cov(la, lo), r = Math.hypot(X, Z) / ext; let a = v < 0 ? 0 : Math.min(1, Math.max(0, (v - .12) / .7)); a *= 1 - Math.min(1, Math.max(0, (r - .82) / .18)); a *= .78 + .22 * vn(X * .35 + 9, Z * .35 + 3);
        const k = (j * S2 + i) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = 255; img.data[k + 3] = Math.round(a * 255); if (a > .4 && (i + j) % 7 === 0){ const h = satF.h(la, lo); if (h > 0) hs.push(h); } }
      x.putImageData(img, 0, 0); const c2 = document.createElement('canvas'); c2.width = c2.height = S2; const x2 = c2.getContext('2d'); x2.filter = 'blur(2.5px)'; x2.drawImage(c, 0, 0);
      hs.sort((a, b) => a - b); const hk = hs.length ? hs[Math.floor(hs.length * .5)] : 2.5, y = Math.max(TOP + .6, hk * 1000 / (2000 / TOP));
      if (!sheet){ const tx = new THREE.CanvasTexture(c2); tx.colorSpace = THREE.SRGBColorSpace;
        sheet = new THREE.Mesh(new THREE.PlaneGeometry(2 * ext, 2 * ext).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: tx, color: 0xF1F4F8, transparent: true, opacity: .62, depthWrite: false, side: THREE.DoubleSide, fog: true }));
        sheet.renderOrder = 1; scene.add(sheet); }
      else { sheet.material.map.image = c2; sheet.material.map.needsUpdate = true; }
      sheet.position.y = y;
    }
    const getCloudField = async () => { const [[s0, w0], [n0, e0]] = bom.bounds, N = 5, la = [], lo = [];
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++){ la.push((n0 - (n0 - s0) * j / (N - 1)).toFixed(3)); lo.push((w0 + (e0 - w0) * i / (N - 1)).toFixed(3)); }
      const [om, sf] = await Promise.allSettled([
        omJSON(`https://api.open-meteo.com/v1/forecast?latitude=${la}&longitude=${lo}&current=cloud_cover&timezone=auto`, 15 * 60e3),
        satField() ]);
      if (!st) return;
      let f = null; const arr = om.status === 'fulfilled' ? om.value : null;
      if (Array.isArray(arr) && arr.length === N * N){ f = arr.map(o => o.current && o.current.cloud_cover != null ? cc01(o.current.cloud_cover) : null); if (f.some(v => v == null)) f = null; }
      const satF = sf.status === 'fulfilled' ? sf.value : null, satAt = satF && satF.cov;
      if (!f && !satAt) return; if (f) cloudField = f;
      const at = (u, v) => { if (!f) return 0; u = Math.max(0, Math.min(N - 1.0001, u * (N - 1))); v = Math.max(0, Math.min(N - 1.0001, v * (N - 1))); const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, g = (x, y) => f[y * N + x];
        return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b; };
      for (let k = zone.length * 2; k < cN; k++){ const u = (cPos[k * 3] + half) / G, v = (cPos[k * 3 + 2] + half) / G, fc0 = at(u, v);
        const sv = satAt ? satAt(n0 - v * (n0 - s0), w0 + u * (e0 - w0)) : -1;
        const far = cDk[k] > 1.5; cLoc[k] = sv >= 0 ? (far ? sv : Math.max(sv, fc0 * .6)) : fc0;   // no satellite here (Europe, Africa, Middle East): the forecast carries on out to the edge
        // cloud height: from the satellite's cloud-top temperature where it sees cloud; otherwise the usual low cloud base (about 2 km)
        const hkm = satF && sv > .05 ? satF.h(n0 - v * (n0 - s0), w0 + u * (e0 - w0)) : 0, x0 = cPos[k * 3], z0 = cPos[k * 3 + 2];
        cPos[k * 3 + 1] = hkm > 0 ? Math.max(hAt(x0, z0) + 1.2, hAt(x0, z0) + (hkm * 1000 - 250 * (1 + cRnd[k])) / (2000 / TOP)) + cRnd[k] * .6 : cY0[k]; }
      cGeo.attributes.position.needsUpdate = true; cGeo.computeBoundingSphere();   // satellite where we have it (low warm cloud it can miss comes from the forecast, inside the radar)
      if (satF) try { buildSheet(satF); } catch (err){ r3Report(err); }
      satU.value = satAt ? 1 : 0; fadeRU.value.set(G * 1.2, G * 1.45); locAttr.needsUpdate = true; deckGo.to = 1; buildVol();   // with a satellite picture the cloud carries on past the radar
      try { const cr = document.getElementById('r3Credit'); if (cr && satAt && !cr.textContent.includes('Clouds:')) cr.textContent += ` · Clouds: ${satName} via NASA GIBS`; } catch {}
    };
    getCloudField(); const cloudTimer = setInterval(() => { if (st && !stopped) getCloudField(); else clearInterval(cloudTimer); }, 10 * 60e3);   // satellites send a new picture every 10 minutes
    startClock(null, guessOff);
    // -- the local time where you're looking (handy when you've flown somewhere in another time zone)
    function startClock(tz, off){
      const paint = () => { let txt; try { if (!tz) throw 0; txt = new Date().toLocaleTimeString('en-AU', { timeZone: tz, hour: 'numeric', minute: '2-digit' }) + ' ' + new Date().toLocaleDateString('en-AU', { timeZone: tz, weekday: 'short' }); }
          catch { const d = new Date(Date.now() + off * 1000); txt = d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }) + ' ' + d.toLocaleDateString('en-AU', { weekday: 'short', timeZone: 'UTC' }); }
        const diff = Math.round((off + new Date().getTimezoneOffset() * 60) / 1800) / 2, rel = diff ? ` <small>${diff > 0 ? '+' : '−'}${Math.abs(diff)} h</small>` : '';
        setChip('time', `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>${txt}${rel}`); };
      clearInterval(window.__r3clk); paint(); window.__r3clk = setInterval(() => { if (!st) return clearInterval(window.__r3clk); paint(); }, 20000);   // one clock only: an old place's clock must not keep overwriting the new one
    }
    function tickWind(dt){
      if (!wKmh) return; const sp = .6 + wKmh / 12, cx2 = orb.follow ? fc.x : orb.x, cz2 = orb.follow ? fc.z : orb.z, R2 = Math.max(12, Math.min(60, orb.R * 1.6));
      wP.forEach((q, i) => { q.x += wv.x * sp * dt; q.z += wv.y * sp * dt; q.life -= dt;
        if (q.life < 0 || Math.abs(q.x - cx2) > R2 || Math.abs(q.z - cz2) > R2){ q.x = cx2 + (Math.random() - .5) * 2 * R2; q.z = cz2 + (Math.random() - .5) * 2 * R2; q.life = 2 + Math.random() * 3; q.y = .5 + Math.random() * 3 + Math.max(0, hAt(Math.max(-half, Math.min(half, q.x)), Math.max(-half, Math.min(half, q.z)))); }
        const L = Math.min(2.4, .4 + sp * .25); wPos.set([q.x, q.y, q.z, q.x - wv.x * L, q.y, q.z - wv.y * L], i * 6); });
      wGeo.attributes.position.needsUpdate = true;
    }
    // -- when rain reaches (or leaves) the pinned town, from the forecast frames
    function updateEta(){
      const gx = Math.round(fc.x + half - .5), gy = Math.round(fc.z + half - .5), wet = k => { const g = grids[k]; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++){ const x = gx + dx, y = gy + dy; if (x >= 0 && y >= 0 && x < G && y < G && g[y * G + x] >= 2) return true; } return false; };
      const ago = (Date.now() / 1000 - frames[nowIdx].t) / 60, mins = k => Math.max(5, Math.round(((frames[k].t - frames[nowIdx].t) / 60 - ago) / 5) * 5), where = fc.name ? ` at ${fc.name}` : '';
      let txt, cls;
      if (wet(nowIdx)){ let k = nowIdx + 1; while (k < frames.length && wet(k)) k++; txt = k < frames.length ? `Clearing in ~${mins(k)} min` : 'Rain for the next hour'; cls = 'wet'; }
      else { let k = nowIdx + 1; while (k < frames.length && !wet(k)) k++; txt = k < frames.length ? `Rain in ~${mins(k)} min` : 'No rain next hour'; cls = k < frames.length ? 'soon' : 'dry'; }
      setChip('eta', `<i class="${cls}"></i>${esc(txt)}`);
    }
    const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    // -- tap a storm: where it's heading, how fast, and when it reaches the towns in its path
    const stormCard = document.getElementById('r3Storm'); let track = null;
    const compass = d => ['north','north-east','east','south-east','south','south-west','west','north-west'][Math.round(((d % 360) + 360) % 360 / 45) % 8];
    function clearStorm(){ if (track){ scene.remove(track); track.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); track = null; } if (stormCard) stormCard.hidden = true; }
    if (stormCard) stormCard.onclick = e => { if (e.target.closest('[data-x]')) clearStorm(); };
    function stormAt(p){
      const k = Math.min(Math.round(ft), grids.length - 1), g = grids[k], gx = Math.round(p.x + half - .5), gy = Math.round(p.z + half - .5); let lv = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++){ const x = gx + dx, y = gy + dy; if (x >= 0 && y >= 0 && x < G && y < G) lv = Math.max(lv, g[y * G + x]); }
      if (lv < 3 || !stormCard) return false;
      clearStorm(); const m = new THREE.Vector2(motion.mx, motion.my), cells = m.length(), perMin = cells / (motion.dtF / 60), moving = motion.kmh >= 4;
      const bearing = Math.atan2(motion.mx, -motion.my) * 180 / Math.PI, mh = cells ? m.clone().divideScalar(cells) : new THREE.Vector2();
      const hits = moving ? labels.filter(l => !l.small).map(l => { const rx = l.x - p.x, rz = l.z - p.z, along = rx * mh.x + rz * mh.y, side = Math.abs(rx * mh.y - rz * mh.x); return { l, along, side }; })
        .filter(o => o.along > 0 && o.side < 4 + o.along * .15).map(o => ({ name: o.l.name, min: o.along / perMin })).filter(o => frames[k].t * 1000 + o.min * 60000 > Date.now() - 5 * 60000 && o.min < 180).sort((a, b) => a.min - b.min).slice(0, 3) : [];
      const clock = m2 => hm(new Date(frames[k].t * 1000 + m2 * 60000));
      const strength = lv >= 11 ? 'Severe storm' : lv >= 9 ? 'Thunderstorm' : lv >= 6 ? 'Heavy rain' : 'Rain';
      stormCard.innerHTML = `<button data-x aria-label="Close">×</button><b>${strength}</b><small>about ${MMH[lv]} mm/h at its heaviest</small>
        <p>${moving ? `Moving ${compass(bearing)} at about ${Math.round(motion.kmh)} km/h` : 'Barely moving'}</p>
        ${hits.length ? `<ul>${hits.map(h => `<li><span>${esc(h.name)}</span><span>~${clock(h.min)} <em>${h.min < 60 ? Math.max(5, Math.round(h.min / 5) * 5) + ' min' : (h.min / 60).toFixed(1) + ' h'}</em></span></li>`).join('')}</ul>` : `<p class="dim">${moving ? 'No towns in its path in the next 3 hours' : ''}</p>`}`;
      stormCard.hidden = false;
      if (moving){   // a dashed track on the ground for the next hour, with an arrow at the end
        const grp = new THREE.Group(), pts = []; const len = Math.min(half, perMin * 60);
        for (let i = 0; i <= 40; i++){ const x = p.x + mh.x * len * i / 40, z = p.z + mh.y * len * i / 40; pts.push(new THREE.Vector3(x, hAt(Math.max(-half, Math.min(half, x)), Math.max(-half, Math.min(half, z))) + .15, z)); }
        const lg = new THREE.BufferGeometry().setFromPoints(pts), ln = new THREE.Line(lg, new THREE.LineDashedMaterial({ color: 0xFFB36B, dashSize: .8, gapSize: .5, depthTest: false, transparent: true })); ln.computeLineDistances(); ln.renderOrder = 6; grp.add(ln);
        const end = pts[pts.length - 1], cone = new THREE.Mesh(new THREE.ConeGeometry(.5, 1.4, 12), new THREE.MeshBasicMaterial({ color: 0xFFB36B, depthTest: false })); cone.position.copy(end); cone.rotation.set(0, 0, 0);
        cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(mh.x, 0, mh.y)); cone.renderOrder = 6; grp.add(cone);
        const ring2 = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.5, 32), new THREE.MeshBasicMaterial({ color: 0xFFB36B, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: .9 })); ring2.rotation.x = -Math.PI / 2; ring2.position.set(p.x, pts[0].y, p.z); ring2.renderOrder = 6; grp.add(ring2);
        track = grp; scene.add(grp);
      }
      return true;
    }
    // -- thunder: a low rumble after nearby flashes, delayed by distance like the real thing
    const soundOn = svSoundOn;
    // ---- real detected lightning (weather-lightning function: Xweather or Weatherbit, when a key is set) ----
    // strikes from the last 15 minutes are marked where they hit (fading as they age); new ones flash in the cloud above
    let realL = null, realLAt = 0, realQ = [];
    const LN = 600, lPos = new Float32Array(LN * 3), lCol = new Float32Array(LN * 3), lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.BufferAttribute(lPos, 3)); lGeo.setAttribute('color', new THREE.BufferAttribute(lCol, 3)); lGeo.setDrawRange(0, 0);
    const lDot = (() => { const c2 = document.createElement('canvas'); c2.width = c2.height = 32; const x = c2.getContext('2d'), g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, '#fff'); g.addColorStop(.25, 'rgba(255,240,170,.9)'); g.addColorStop(1, 'rgba(255,220,120,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 32); return new THREE.CanvasTexture(c2); })();
    const lPts = new THREE.Points(lGeo, new THREE.PointsMaterial({ map: lDot, size: 18, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
    lPts.frustumCulled = false; lPts.renderOrder = 6; scene.add(lPts);
    const llToXZ = (la, lo) => [(lo - w) / (e - w) * G - half, (n - la) / (n - s) * G - half];
    async function getRealL(){
      if (!st || document.hidden) return; realLAt = Date.now();
      try { const [[s0, w0], [n0, e0]] = bom.bounds, r = await fetch(`https://nkkhbtrrytctpfwjenrz.supabase.co/functions/v1/weather-lightning?lat=${((s0 + n0) / 2).toFixed(3)}&lon=${((w0 + e0) / 2).toFixed(3)}`); if (!r.ok) return;
        const j = await r.json(); if (!st || j.none || !j.strikes) return;
        const now = Date.now(), seen = new Set((realL ? realL.list : []).map(q => q.k));
        const list = j.strikes.map(([la, lo, ago, cg]) => { const [x, z] = llToXZ(la, lo); return { k: la + ',' + lo + ',' + Math.round((now - ago * 1000) / 1000), x, z, t: now - ago * 1000, cg }; }).filter(q => Math.abs(q.x) < G * .75 && Math.abs(q.z) < G * .75);
        list.filter(q => !seen.has(q.k) && now - q.t < 180e3).forEach(q => realQ.push(q));   // new and recent: flash them
        realL = { src: j.src, list }; paintRealL();
        const cr = document.getElementById('r3Credit'); if (cr && !cr.textContent.includes('Lightning:')) cr.textContent += ` · Lightning: ${j.src} (detected strikes)`;
      } catch {}
    }
    function paintRealL(){ if (!realL) return; const now = Date.now(), L = realL.list.filter(q => now - q.t < 15 * 60e3).slice(0, LN);
      L.forEach((q, i) => { const a = 1 - (now - q.t) / (15 * 60e3); lPos.set([q.x, hAt(q.x, q.z) + .25, q.z], i * 3); lCol.set([a, a * .92, a * .55], i * 3); });
      lGeo.setDrawRange(0, L.length); lGeo.attributes.position.needsUpdate = lGeo.attributes.color.needsUpdate = true;
      setChip('lightning', L.length ? `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13 2 4 14h6l-1 8 9-12h-6z"/></svg>${L.length} lightning strike${L.length === 1 ? '' : 's'} · last 15 min` : ''); }
    let realPaint = 0;
    function tickRealL(dt){
      if ((realPaint += dt) > 10){ realPaint = 0; paintRealL(); }
      if (!realQ.length) return; flNext -= dt; if (flNext > 0) return;
      const q = realQ.shift(); flPos.set(q.x, TOP + 1, q.z); cloudMat.uniforms.flP.value.copy(flPos); flT = 0; thunder(flPos); flNext = .6 + Math.random() * 1.6;
    }
    getRealL(); const realLTimer = setInterval(() => { if (st && !stopped) getRealL(); else clearInterval(realLTimer); }, 120e3);   // stops with this map: after flying on, the old map's timers must not keep fetching
    function thunder(at){
      const actx = amb.ctx, noise = amb.brown; if (!actx || !noise || !soundOn() || !amb.S('thunder') || visU.value < .5) return; const km = Math.hypot(at.x - fc.x, at.z - fc.z) * cellKm; if (km > 45) return;
      const src = actx.createBufferSource(), lp = actx.createBiquadFilter(), gn = actx.createGain(), t0 = actx.currentTime + Math.min(6, km / 3.4 * .5);
      src.buffer = noise; lp.type = 'lowpass'; lp.frequency.value = 140 + 260 / (1 + km / 6); const v = Math.min(.9, 1.1 / (1 + km / 8));
      gn.gain.setValueAtTime(0, t0); gn.gain.linearRampToValueAtTime(v, t0 + .08); gn.gain.setValueAtTime(v * .7, t0 + .5); gn.gain.exponentialRampToValueAtTime(.001, t0 + 3.6);
      src.connect(lp).connect(gn).connect(amb.out); src.start(t0, Math.random() * .3, 3.8);
    }
    const sndBtn = document.getElementById('r3Snd'); const sndHelp = document.getElementById('r3SndHelp'); if (sndHelp && !sndHelp.dataset.on) sndHelp.dataset.on = sndHelp.textContent;   /* remembered on the element: this runs again for every new map */
    const sndHelpOn = sndHelp ? sndHelp.dataset.on : '';
    const paintSnd = () => { if (!sndBtn) return; const on = soundOn(), em = sndBtn.querySelector('em'), set = sndBtn.closest('.r3-set');
      sndBtn.classList.toggle('off', !on); sndBtn.setAttribute('aria-pressed', String(on)); if (em) em.textContent = on ? 'On' : 'Off';
      if (set) set.classList.toggle('r3-snd-off', !on);   /* dims the Sounds list while everything is muted, so its "On" pills don't mislead */
      if (sndHelp) sndHelp.textContent = on ? sndHelpOn : 'All sounds are off. Turn on All sounds (under More) to hear these.'; }; paintSnd();
    if (sndBtn) sndBtn.onclick = () => { try { localStorage.setItem('wx_r3_sound', soundOn() ? '0' : '1'); } catch {} paintSnd(); amb.unlock(); };
    // -- record a 10-second clip of the view to share
    const recBtn = document.getElementById('r3Rec'); let recState = null;
    if (recBtn) recBtn.onclick = async () => {
      if (recState && recState.file){ const f = recState.file; recState = null; recBtn.classList.remove('ready');
        try { if (navigator.canShare && navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: 'SkyView' }); else { const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); } } catch {} return; }
      if (recState || !window.MediaRecorder || !el.captureStream) return;
      const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t)) || '';
      const mr = new MediaRecorder(el.captureStream(30), type ? { mimeType: type, videoBitsPerSecond: 8e6 } : {}), parts = []; recState = { mr };
      mr.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
      mr.onstop = () => { const ext = (mr.mimeType || type).includes('mp4') ? 'mp4' : 'webm', blob = new Blob(parts, { type: mr.mimeType || type || 'video/mp4' });
        recState = { file: new File([blob], `SkyView-${(fc.name || 'clip').replace(/\W+/g, '-')}.${ext}`, { type: blob.type }) }; recBtn.classList.remove('rec'); recBtn.classList.add('ready');
        const note = document.getElementById('r3Note'); note.textContent = 'Clip ready — tap the button again to share'; note.style.display = ''; setTimeout(() => { note.style.display = 'none'; }, 3500); };
      mr.start(250); recBtn.classList.add('rec'); setTimeout(() => { if (mr.state !== 'inactive') mr.stop(); }, 10000);
    };
    setTimeout(() => { try { updateEta(); } catch {} }, 0);
    st = { showPin(p){ const [x, z] = toXZ(p.lat, p.lon); if (Math.abs(x) < half && Math.abs(z) < half) dropPin(x, z, p); }, planesNow(){ planesAt = 0; }, follow(hex, name){ followHex = hex; followName = name || null; planesAt = 0; }, el: renderer.domElement, orbState: () => ({ R: orb.R, Y: orb.Y, tR: orb.tR, tY: orb.tY, ang: orbA, spin: orb.spin }),
      setOrb(o){ orb.follow = true; orb.R = o.R; orb.Y = o.Y; if (o.tR != null) orb.tR = o.tR; if (o.tY != null) orb.tY = o.tY; orbA = o.ang; orb.spin = o.spin || 0; visU.value = 1; fadeSky(1, .1); const p0 = MODES.orbit(0); cam.position.copy(p0[0]); look.copy(fc3); cam.lookAt(look); },
      ground: groundCanvas, bid: bom && bom.id, moving: () => !!flight || !!transit, angle: () => orbA, addPlaces(pl){ addPlaces(pl); }, liveOff(){ live.on = false; samples = null; removeEventListener('deviceorientation', onOrient); removeEventListener('deviceorientationabsolute', onOrient); }, goTo, arrive, fadeSky, still(on){ orb.spinT = on ? 0 : .12; if (on) orb.spin = orb.spin * .3; }, pose: () => ({ p: [cam.position.x - fc.x, cam.position.y, cam.position.z - fc.z], l: [look.x - fc.x, look.y, look.z - fc.z], cellKm: 2 * bom.km / G }), where: () => ({ lat: fc.lat, lon: fc.lon, name: fc.name }), stop(){ stopped = true; cancelAnimationFrame(raf); clearInterval(cloudTimer); clearInterval(realLTimer); removeEventListener('resize', onResize); freeScene(scene); renderer.dispose(); renderer.forceContextLoss(); ot.dispose(); geo.dispose(); cGeo.dispose(); texs.forEach(t => t.dispose()); gt.dispose(); renderer.domElement.remove(); } };
  }

  // a pink ball with the distance written in it (the pin's head while travelling)
  // ===== ride-along models (plane, hot-air balloon, spaceship): shared by the map view and the globe flight. +z is forward, +y is up
  // ===== ambient sound: made in the browser (no sound files). Wind and rain follow this place's current weather;
  // birds by day and crickets on warm nights when it's dry and you're near the ground; a low rush when flying far away;
  // a soft hum in space and a swish as you pass satellites. Settings › Sound turns all of it off.
  const svSoundOn = () => { try { return localStorage.getItem('wx_r3_sound') !== '0'; } catch { return true; } };
  const amb = (() => {
    let ctx = null, master = null, brown = null, white = null, beds = null, timer = 0, gust = 0, gustTo = 0, lastPass = 0;
    const A = { ground: { wind: 0, rain: 0, birds: 0, crickets: 0 }, fly: 0, space: 0, plane: 0, planePan: 0, planeF: 1 };
    const S = k => !(window.r3Snds && window.r3Snds[k] === false);   // Settings › Sounds: each one can be turned off
    const buf = kind => { const n = ctx.sampleRate * 4, b = ctx.createBuffer(1, n, ctx.sampleRate), d = b.getChannelData(0); let l = 0;
      for (let i = 0; i < n; i++){ const w = Math.random() * 2 - 1; if (kind === 'b'){ l = (l + .02 * w) / 1.02; d[i] = l * 3.5; } else d[i] = w * .5; } return b; };
    const loop = (b, ...nodes) => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; const g = ctx.createGain(); g.gain.value = 0; let p = s; nodes.forEach(nd => { p.connect(nd); p = nd; }); p.connect(g).connect(master); s.start(0, Math.random() * 3); return g; };
    const filt = (type, f, q) => { const x = ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; if (q) x.Q.value = q; return x; };
    function unlock(){ if (!svSoundOn()) return;
      try { if (!ctx){ ctx = new (window.AudioContext || window.webkitAudioContext)(); master = ctx.createGain(); master.gain.value = .8; master.connect(ctx.destination); brown = buf('b'); white = buf('w');
          const wLp = filt('lowpass', 380), wBp = filt('bandpass', 700, 1.4), fLp = filt('lowpass', 260);
          beds = { wind: loop(brown, wLp), whistle: loop(white, wBp), rain: loop(white, filt('highpass', 900), filt('lowpass', 6500)), rainLow: loop(brown, filt('lowpass', 900)), fly: loop(brown, fLp), wLp, wBp, fLp };
          const hum = ctx.createGain(); hum.gain.value = 0; [44, 66, 99.5].forEach((f, i) => { const o = ctx.createOscillator(); o.frequency.value = f; const g = ctx.createGain(); g.gain.value = [.5, .3, .12][i]; o.connect(g).connect(hum); o.start(); });
          hum.connect(master); beds.hum = hum;
          const pLp = filt('lowpass', 420), pBp = filt('bandpass', 2400, 9), pP = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain(), pG = ctx.createGain(); pG.gain.value = 0; pG.connect(pP).connect(master);   // a plane overhead: jet rumble and a faint turbine whine
          [[brown, pLp, 1], [white, pBp, .06]].forEach(([b, f, v]) => { const s2 = ctx.createBufferSource(), g2 = ctx.createGain(); s2.buffer = b; s2.loop = true; g2.gain.value = v; s2.connect(f).connect(g2).connect(pG); s2.start(0, Math.random() * 3); });
          Object.assign(beds, { plane: pG, pP, pLp, pBp }); }
        if (ctx.state === 'suspended') ctx.resume(); if (!timer) timer = setInterval(tick, 100); } catch {} }
    const set = (g, v, tc = .5) => g.gain.setTargetAtTime(v, ctx.currentTime, tc);
    function tick(){ if (!ctx) return;
      if (document.hidden || !svSoundOn()){ if (ctx.state === 'running') ctx.suspend(); return; } if (ctx.state === 'suspended') ctx.resume();
      master.gain.setTargetAtTime(.8 * (window.r3Vol || 1), ctx.currentTime, .2);   // Settings › Sounds › Volume
      const pg = document.getElementById('r3Page'), live = !!(st && pg && pg.classList.contains('open')), sp = A.space ? 1 : 0, gm = live ? (1 - A.fly) * (1 - sp) : 0, G2 = A.ground;
      if ((gust -= .1) < 0){ gust = 1 + Math.random() * 4; gustTo = .55 + Math.random() * .9; }   // gusts: wind rises and falls every few seconds
      const wd = G2.wind * gm * gustTo * S('wind');
      set(beds.wind, wd * .55, .9); set(beds.whistle, Math.max(0, wd - .45) * .05, 1.2);
      beds.wLp.frequency.setTargetAtTime(260 + 520 * wd, ctx.currentTime, .9); beds.wBp.frequency.setTargetAtTime(500 + 900 * wd, ctx.currentTime, 1.5);
      const rn = G2.rain * gm * S('rain'); set(beds.rain, rn * .22, .8); set(beds.rainLow, rn * .3, .8);
      const pl = A.plane * gm * S('planes'); set(beds.plane, pl * .45, .3); if (beds.pP.pan) beds.pP.pan.setTargetAtTime(A.planePan, ctx.currentTime, .3);
      beds.pLp.frequency.setTargetAtTime(260 + 380 * A.planeF, ctx.currentTime, .4); beds.pBp.frequency.setTargetAtTime(2100 * A.planeF, ctx.currentTime, .4);
      const tv = S('travel'); set(beds.fly, A.fly * .5 * tv, .35); beds.fLp.frequency.setTargetAtTime(160 + 700 * A.fly, ctx.currentTime, .4);
      set(beds.hum, sp * .05 * tv, 1.2);
      const nat = gm * S('nature'); if (G2.birds * nat > .05 && Math.random() < G2.birds * nat * .07) birdCall(G2.birds * nat);
      if (G2.crickets * nat > .05 && Math.random() < .35) crickets(G2.crickets * nat);
      if (sp && Math.random() < .012) pass(.5);   // in orbit: now and then a satellite slips past
    }
    const pan = v => { const p = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain(); if (p.pan) p.pan.value = v; p.connect(master); return p; };
    function birdCall(k){ const t0 = ctx.currentTime + Math.random() * .3, f0 = 2200 + Math.random() * 2400, notes = 2 + (Math.random() * 5 | 0), out = pan(Math.random() * 1.6 - .8), sty = Math.random();
      for (let i = 0; i < notes; i++){ const o = ctx.createOscillator(), g = ctx.createGain(), t = t0 + i * (.09 + sty * .12), d = .05 + sty * .07, f = f0 * (1 + (Math.random() - .5) * .15);
        o.type = 'sine'; o.frequency.setValueAtTime(sty > .5 ? f : f * 1.35, t); o.frequency.exponentialRampToValueAtTime(sty > .5 ? f * 1.45 : f * .8, t + d);
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.035 * k, t + .01); g.gain.exponentialRampToValueAtTime(.0005, t + d);
        o.connect(g).connect(out); o.start(t); o.stop(t + d + .02); } }
    function crickets(k){ const t0 = ctx.currentTime + Math.random() * .1, f = 4300 + Math.random() * 500, out = pan(Math.random() * 1.4 - .7);
      for (let i = 0; i < 3; i++){ const o = ctx.createOscillator(), g = ctx.createGain(), t = t0 + i * .045; o.frequency.value = f;
        g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.012 * k, t + .008); g.gain.linearRampToValueAtTime(0, t + .03); o.connect(g).connect(out); o.start(t); o.stop(t + .04); } }
    function pass(k){ if (!ctx || !svSoundOn() || !S('travel') || ctx.currentTime - lastPass < 2.5) return; lastPass = ctx.currentTime; const t = ctx.currentTime + .05, side = Math.random() < .5 ? -1 : 1;
      const s = ctx.createBufferSource(), bp = filt('bandpass', 2600, 3), g = ctx.createGain(), p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      s.buffer = white; bp.frequency.setValueAtTime(2600, t); bp.frequency.exponentialRampToValueAtTime(700, t + 1.4);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.16 * k, t + .6); g.gain.exponentialRampToValueAtTime(.001, t + 1.5);
      if (p){ p.pan.setValueAtTime(-side * .9, t); p.pan.linearRampToValueAtTime(side * .9, t + 1.5); s.connect(bp).connect(g).connect(p).connect(master); } else s.connect(bp).connect(g).connect(master);
      s.start(t, Math.random() * 2, 1.6);
      const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.setValueAtTime(1180, t + .45); o.frequency.exponentialRampToValueAtTime(1040, t + 1.1);   // a faint beep with a doppler drop
      og.gain.setValueAtTime(0, t + .45); og.gain.linearRampToValueAtTime(.018 * k, t + .5); og.gain.exponentialRampToValueAtTime(.0005, t + 1.1); o.connect(og).connect(master); o.start(t + .45); o.stop(t + 1.15); }
    return { unlock, pass, A, S, get ctx(){ return ctx; }, get brown(){ return brown; }, get out(){ return master; } };
  })();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && st && st.planesNow) st.planesNow(); });   // back to the app: planes straight away, not up to 10 seconds later
  window.r3Amb = amb;   // for testing: r3Amb.A shows the mix
  ['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, () => { const pg = document.getElementById('r3Page'); if (pg && pg.classList.contains('open')) amb.unlock(); }, true));
  // just saved from a town card: its title becomes a box to name the favourite (Enter saves, Esc keeps the name)
  function cardNameIt(c){ const h = c.querySelector('h4'), l = c._l; if (!h || !l || !window.r3FavRename) return;
    const inp = document.createElement('input'); inp.className = 'r3-ren r3-ren-card'; inp.value = l.name; inp.maxLength = 60; inp.setAttribute('aria-label', 'Name this favourite'); h.replaceWith(inp);
    const tip = document.createElement('small'); tip.className = 'r3-ren-tip'; tip.textContent = 'Saved to favourites. Name it, then press Enter'; inp.after(tip); inp.focus(); inp.select();
    let done = false; const fin = keep => { if (done) return; done = true; const v = inp.value.trim(); if (keep && v) window.r3FavRename(l, v); const h2 = document.createElement('h4'); h2.textContent = keep && v ? v : l.name; tip.remove(); inp.replaceWith(h2); };
    inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter'){ ev.preventDefault(); fin(true); } else if (ev.key === 'Escape'){ ev.preventDefault(); fin(false); } });
    inp.addEventListener('click', ev => ev.stopPropagation()); inp.addEventListener('blur', () => fin(true)); }
  // share a place: a link that opens SkyView360 right there (the phone's share sheet, or the link copied)
  function svShareUrl(url, title){
    const say = t => { const n2 = document.getElementById('r3Note'); if (!n2) return; n2.textContent = t; n2.style.display = ''; clearTimeout(svShareUrl.t); svShareUrl.t = setTimeout(() => { n2.style.display = 'none'; }, 2600); };
    const copy = () => { try { navigator.clipboard.writeText(url).then(() => say('Link copied. Paste it to share'), () => say(url)); } catch { say(url); } };
    if (navigator.share) navigator.share({ title, text: title, url }).catch(e => { if (!e || e.name !== 'AbortError') copy(); }); else copy(); }
  function svShare(p){ const nm = String(p.name || 'A place').slice(0, 60); svShareUrl(`https://skyview360.github.io/?lat=${(+p.lat).toFixed(5)}&lon=${(+p.lon).toFixed(5)}&name=${encodeURIComponent(nm)}${p.pin ? '&pin=1' : ''}`, `${nm} in SkyView360`); }
  window.r3ShareUrl = svShareUrl;
  window.r3Share = svShare; window.r3ShowPin = p => { if (!st || !st.showPin) return false; st.showPin(p); return true; };   // a shared pin link: show the pin and its card
  function rideModel(k){
    const g = new THREE.Group(), U = { blink: [], strobe: [], flames: [], chase: [], beam: null, ring: null, env: null, under: null, eng: [] };
    const S = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .5, metalness: .1, ...o }), B = (c, o = {}) => new THREE.MeshBasicMaterial({ color: c, ...o });
    const put = (geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
    const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
    const lathe = (pts, n = 32) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);
    const flat = (pts, depth, rot) => { const sh = new THREE.Shape(pts.map(([a, b]) => new THREE.Vector2(a, b))); const ge = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelThickness: depth * .35, bevelSize: depth * .35, bevelSegments: 2 }); rot(ge); return ge; };
    if (k === 'plane'){
      // airliner: rounded fuselage with windows and a cheatline, swept wings with winglets, two engines, swept tail in the livery colour
      const liv = canvas(512, 256, (x, W, H) => { x.fillStyle = '#F6F8FB'; x.fillRect(0, 0, W, H);
        x.fillStyle = '#1F3F8F'; x.fillRect(0, 0, W * .12, H); x.fillRect(W * .88, 0, W * .12, H);   // belly
        for (const u of [.255, .705]){ x.fillStyle = '#E8453C'; x.fillRect(W * u, 0, W * .025, H); x.fillStyle = '#1F3F8F'; x.fillRect(W * (u + .03), 0, W * .012, H); }
        x.fillStyle = '#26354D'; for (const u of [.31, .67]) for (let v = .3; v < .82; v += .022) x.fillRect(W * u, (1 - v) * H - 2, W * .018, 4);   // passenger windows
        x.fillStyle = '#16233A'; for (const u of [.36, .44, .56, .64]) x.fillRect(W * u - 6, (1 - .93) * H - 3, 12, 6); });   // cockpit
      const fus = lathe([[0, -.27], [.01, -.262], [.022, -.24], [.034, -.2], [.043, -.13], [.046, -.06], [.046, .16], [.042, .215], [.033, .248], [.02, .27], [.006, .282], [0, .285]], 32);
      fus.rotateX(Math.PI / 2); put(fus, S(0xFFFFFF, { map: liv, roughness: .35 }));
      const wingM = S(0xE7EBF1, { roughness: .4 }), tailM = S(0x1F3F8F, { roughness: .4 });
      const wing = flat([[0, .1], [.33, -.06], [.335, -.1], [.06, -.075], [-.06, -.075], [-.335, -.1], [-.33, -.06]], .008, ge => ge.rotateX(Math.PI / 2)); put(wing, wingM, 0, -.018, 0);
      for (const s of [1, -1]){ const o = put(new THREE.BoxGeometry(.005, .05, .035), tailM, .337 * s, .006, -.085); o.rotation.z = -.22 * s; }
      put(flat([[0, -.16], [.12, -.235], [.122, -.262], [.02, -.25], [-.02, -.25], [-.122, -.262], [-.12, -.235]], .005, ge => ge.rotateX(Math.PI / 2)), wingM, 0, .012, 0);
      put(flat([[-.16, .03], [-.255, .15], [-.285, .152], [-.272, .03]], .006, ge => ge.rotateY(-Math.PI / 2)), tailM, .003, 0, 0);
      const nac = lathe([[.024, -.05], [.027, -.02], [.027, .03], [.024, .05]], 20); nac.rotateX(Math.PI / 2);
      for (const s of [1, -1]){ put(nac, S(0xD5DBE3, { metalness: .4, roughness: .3 }), .12 * s, -.045, .06); const fan = new THREE.CircleGeometry(.021, 18); put(fan, B(0x1A2230), .12 * s, -.045, .111);
        put(new THREE.BoxGeometry(.006, .02, .05), wingM, .12 * s, -.03, .05); U.eng.push(new THREE.Vector3(.12 * s, -.045, .005)); }
      const dotL = (c, x, y, z, arr) => { const o = put(new THREE.SphereGeometry(.009, 8, 6), B(c), x, y, z); arr.push(o); return o; };
      dotL(0xFF3344, .335, -.015, -.08, U.blink); dotL(0x33FF77, -.335, -.015, -.08, U.blink); dotL(0xFF2222, 0, .05, -.02, U.strobe); dotL(0xFFFFFF, 0, .14, -.28, U.strobe);
    } else if (k === 'balloon'){
      // teardrop envelope in coloured gores with a crown band, cloth scoop, cables, burner frame, wicker basket; the flame lights the envelope from inside
      const gores = canvas(1024, 512, (x, W, H) => { const cols = ['#E8453C', '#FFC93C', '#2F80ED', '#FFFFFF', '#E8453C', '#FFC93C', '#2FB36A', '#FFFFFF'], n = 24;
        for (let i = 0; i < n; i++){ x.fillStyle = cols[i % cols.length]; x.fillRect(i * W / n, 0, W / n + 1, H); }
        x.fillStyle = '#1F3F8F'; x.fillRect(0, H * .44, W, H * .1); x.fillStyle = '#FFC93C'; for (let i = 0; i < 48; i++){ x.beginPath(); x.arc((i + .5) * W / 48, H * .49, H * .02, 0, 7); x.fill(); }
        x.strokeStyle = 'rgba(0,0,0,.18)'; x.lineWidth = 2; for (let i = 0; i <= n; i++){ x.beginPath(); x.moveTo(i * W / n, 0); x.lineTo(i * W / n, H); x.stroke(); }
        x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, H * .9, W, H * .1); });
      const env = lathe([[.05, .12], [.075, .15], [.11, .195], [.15, .25], [.185, .31], [.21, .37], [.222, .43], [.222, .48], [.21, .53], [.185, .575], [.15, .605], [.1, .628], [.05, .64], [0, .643]], 48);
      U.env = put(env, S(0xFFFFFF, { map: gores, roughness: .75, side: THREE.DoubleSide, emissive: 0xFF8A2A, emissiveIntensity: 0 }));
      put(new THREE.CylinderGeometry(.05, .042, .06, 24, 1, true), S(0xC9483C, { side: THREE.DoubleSide, roughness: .8 }), 0, .09, 0);
      const cab = []; for (let i = 0; i < 8; i++){ const a = i / 8 * Math.PI * 2; cab.push(Math.cos(a) * .045, .12, Math.sin(a) * .045, Math.cos(a) * .032, -.018, Math.sin(a) * .032); }
      const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cab, 3)); g.add(new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0x2A2420 })));
      put(new THREE.TorusGeometry(.03, .004, 6, 20), S(0x3A3F48, { metalness: .6 }), 0, .03, 0).rotation.x = Math.PI / 2;
      const wick = canvas(128, 64, (x, W, H) => { x.fillStyle = '#9A6A35'; x.fillRect(0, 0, W, H); x.strokeStyle = '#6E4A22'; x.lineWidth = 3; for (let i = 0; i < W; i += 8){ x.beginPath(); x.moveTo(i, 0); x.lineTo(i, H); x.stroke(); } for (let j = 0; j < H; j += 8){ x.strokeStyle = j % 16 ? '#B07D45' : '#6E4A22'; x.beginPath(); x.moveTo(0, j); x.lineTo(W, j); x.stroke(); } });
      put(new THREE.BoxGeometry(.07, .05, .07), S(0xFFFFFF, { map: wick, roughness: .9 }), 0, -.045, 0);
      put(new THREE.BoxGeometry(.076, .008, .076), S(0x5A3A1C), 0, -.018, 0);
      const fo = put(new THREE.ConeGeometry(.016, .07, 12), B(0xFF8A2A, { transparent: true, opacity: .85, blending: THREE.AdditiveBlending, depthWrite: false }), 0, .065, 0);
      const fi = put(new THREE.ConeGeometry(.008, .045, 10), B(0xFFE7A0, { transparent: true, opacity: .95, blending: THREE.AdditiveBlending, depthWrite: false }), 0, .055, 0); U.flames.push(fo, fi);
    } else {
      // spaceship: polished saucer, glowing glass canopy, chasing rim lights, a pulsing underside ring and a tractor beam when it hovers
      const hull = lathe([[0, -.05], [.05, -.055], [.12, -.046], [.185, -.025], [.222, -.004], [.226, .004], [.205, .02], [.15, .036], [.1, .046], [.07, .05]], 64);
      put(hull, S(0xC4CDD8, { metalness: .75, roughness: .22 }));
      put(new THREE.TorusGeometry(.224, .006, 8, 64), S(0x5A6676, { metalness: .8, roughness: .3 })).rotation.x = Math.PI / 2;
      put(new THREE.SphereGeometry(.078, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), S(0x7FD6FF, { transparent: true, opacity: .8, emissive: 0x2A8AC0, emissiveIntensity: .5, roughness: .1, metalness: .2 }), 0, .045, 0);
      for (let i = 0; i < 16; i++){ const a = i / 16 * Math.PI * 2; U.chase.push(put(new THREE.SphereGeometry(.009, 8, 6), B(0xFFE066), Math.cos(a) * .212, .006, Math.sin(a) * .212)); }
      U.ring = put(new THREE.TorusGeometry(.075, .01, 8, 48), B(0x6FFFE0, { transparent: true, opacity: .9 }), 0, -.052, 0); U.ring.rotation.x = Math.PI / 2;
      U.under = put(new THREE.CircleGeometry(.2, 32), B(0x6FFFE0, { transparent: true, opacity: .25, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), 0, -.058, 0); U.under.rotation.x = Math.PI / 2;
      U.beam = put(new THREE.ConeGeometry(.24, 1, 32, 1, true), B(0xB8FFD0, { transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }), 0, -.5, 0);
    }
    g.userData.U = U;
    // per-frame life: blinking lights, burner bursts, chasing lights, beam
    g.userData.tick = (now, o = {}) => {
      U.blink.forEach(b => { b.visible = (now * 1.1 % 1) < .55; }); U.strobe.forEach((b, i) => { b.visible = ((now + i * .5) % 1.3) < .08; });
      if (U.env){ const on = o.burn != null ? o.burn : (now % 6.5) < 1.8, f = on ? 1.1 + .35 * Math.sin(now * 31) + .2 * Math.sin(now * 47) : .35;
        U.flames.forEach((fl, i) => { fl.scale.set(f * (i ? .9 : 1), f * (i ? 1.2 : 1.5), f * (i ? .9 : 1)); fl.material.opacity = on ? (i ? .95 : .8) : .25; });
        U.env.material.emissiveIntensity += ((on ? .22 : 0) - U.env.material.emissiveIntensity) * .15; }
      if (U.chase.length){ U.chase.forEach((c, i) => c.material.color.setHSL((i / U.chase.length + now * .35) % 1, 1, .62)); const p = .6 + .4 * Math.sin(now * 4);
        U.ring.material.opacity = .55 + .4 * p; U.under.material.opacity = .12 + .14 * p;
        const bm = o.beam || 0, h = Math.max(.2, o.beamH || 1); U.beam.visible = bm > .01; U.beam.scale.set(1, h, 1); U.beam.position.y = -.05 - h / 2; U.beam.material.opacity = .2 * bm; }
    };
    return g;
  }
  function kmBall(){
    const bc = document.createElement('canvas'); bc.width = bc.height = 256; const bx = bc.getContext('2d'), tex = new THREE.CanvasTexture(bc); tex.colorSpace = THREE.SRGBColorSpace; let cur = '';
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false })); sp.scale.set(.15, .15, 1); sp.renderOrder = 9;
    sp.material.visible = false; sp.setText = txt => { sp.cur = txt; if (txt === cur) return; cur = txt; bx.clearRect(0, 0, 256, 256); bx.fillStyle = '#FF2E78'; bx.beginPath(); bx.arc(128, 128, 124, 0, 7); bx.fill(); bx.lineWidth = 6; bx.strokeStyle = 'rgba(255,255,255,.9)'; bx.stroke();
      bx.fillStyle = '#fff'; bx.textAlign = 'center'; bx.textBaseline = 'middle'; const [a1, a2] = txt.split(' '); bx.font = `800 ${a1.length > 4 ? 62 : 76}px -apple-system,system-ui,sans-serif`; bx.fillText(a1, 128, a2 ? 112 : 128);
      if (a2){ bx.font = '700 40px -apple-system,system-ui,sans-serif'; bx.fillText(a2, 128, 176); } tex.needsUpdate = true; };
    return sp;
  }
  // the distance ball is drawn as a page element on top of everything (the 3D sprite only tracks where it is)
  function kmSync(sp, cam, el){
    let d = document.getElementById('r3Km'); if (!d){ d = document.createElement('div'); d.id = 'r3Km'; document.getElementById('r3Page').appendChild(d); }
    const fp = document.getElementById('r3Find'); if (!sp || !sp.visible || sp.material.opacity < .02 || (fp && fp.style.display !== 'none')){ if (d.style.opacity !== '0') d.style.opacity = 0; return; }   // nothing to do: don't touch the page (avoids forcing a layout every frame)   // hidden while the search panel is open
    const v = sp.position.clone().project(cam), r = el.getBoundingClientRect();
    // keep the bubble on screen: if its spot is above, below or behind the view, pin it to the nearest edge of a safe area
    let px = r.left + (v.x + 1) / 2 * r.width, py = r.top + (1 - v.y) / 2 * r.height;
    if (v.z > 1){ px = r.left + r.width - px + r.left; py = r.top + r.height * .32; }
    px = Math.max(r.left + 60, Math.min(r.left + r.width - 60, px)); py = Math.max(r.top + 250, Math.min(r.top + r.height - 230, py));
    d.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px)`;
    d.style.opacity = sp.material.opacity.toFixed(2);
    if (d.dataset.t !== sp.cur){ d.dataset.t = sp.cur; const [a, b] = String(sp.cur).split(' '); d.innerHTML = `<b>${a}</b>${b ? `<small>${b}</small>` : ''}`; }
  }
  const kmTxt = k => (k >= 10 ? Math.round(k).toLocaleString('en-AU') : k.toFixed(1)) + ' km';
  const kmBetween = (a, b) => { const r = Math.PI / 180; return 2 * 6371 * Math.asin(Math.sqrt(Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2)); };
  // ---- the real night sky: bright stars and constellation lines (RA in hours, Dec in degrees), and the Milky Way band
  const STARS = {
    'Southern Cross': { s: [[12.443,-63.10,.8],[12.795,-59.69,1.3],[12.519,-57.11,1.6],[12.252,-58.75,2.8],[12.356,-60.40,3.6]], l: [[0,2],[1,3]] },
    'Pointers': { s: [[14.660,-60.83,-.3],[14.064,-60.37,.6]], l: [[0,1]], hide: true },
    'Orion': { s: [[5.919,7.41,.5],[5.242,-8.20,.1],[5.419,6.35,1.6],[5.796,-9.67,2.1],[5.679,-1.94,1.8],[5.603,-1.20,1.7],[5.533,-.30,2.2],[5.588,9.93,3.4]], l: [[0,2],[0,4],[2,6],[4,5],[5,6],[4,3],[6,1],[0,7],[2,7]] },
    'Scorpius': { s: [[16.490,-26.43,1.0],[16.006,-22.62,2.3],[16.091,-19.81,2.6],[15.981,-26.11,2.9],[16.598,-28.22,2.8],[16.836,-34.29,2.3],[16.864,-38.05,3.0],[16.910,-42.36,3.6],[17.202,-43.24,3.3],[17.622,-43.00,1.9],[17.793,-40.13,3.0],[17.708,-39.03,2.4],[17.560,-37.10,1.6]], l: [[2,1],[1,3],[1,0],[0,4],[4,5],[5,6],[6,7],[7,8],[8,9],[9,10],[10,11],[11,12]] },
    'Big Dipper': { s: [[11.062,61.75,1.8],[11.031,56.38,2.4],[11.897,53.69,2.4],[12.257,57.03,3.3],[12.900,55.96,1.8],[13.399,54.93,2.2],[13.792,49.31,1.9]], l: [[0,1],[1,2],[2,3],[3,0],[3,4],[4,5],[5,6]] },
    'Cassiopeia': { s: [[.153,59.15,2.3],[.675,56.54,2.2],[.945,60.72,2.5],[1.430,60.24,2.7],[1.907,63.67,3.4]], l: [[0,1],[1,2],[2,3],[3,4]] },
    '': { s: [[6.752,-16.72,-1.5],[6.399,-52.70,-.7],[1.629,-57.24,.5],[18.616,38.78,0],[14.261,19.18,-.1],[5.278,46.0,.1],[7.655,5.22,.4],[19.846,8.87,.8],[4.599,16.51,.9],[13.420,-11.16,1.0],[22.961,-29.62,1.2],[18.403,-34.38,1.8]], l: [] },
  };
  function galToEq(l, b){ const r = Math.PI / 180, lN = 122.932 * r, dG = 27.128 * r, aG = 192.859 * r; l *= r; b *= r;
    const sd = Math.sin(b) * Math.sin(dG) + Math.cos(b) * Math.cos(dG) * Math.cos(lN - l);
    const a = aG + Math.atan2(Math.cos(b) * Math.sin(lN - l), Math.sin(b) * Math.cos(dG) - Math.cos(b) * Math.sin(dG) * Math.cos(lN - l));
    return [((a / r) % 360 + 360) % 360, Math.asin(sd) / r]; }
  // dir(raDeg, decDeg) gives a unit direction in the scene; R is the sky radius
  function buildSky(dir, R, texs){
    const grp = new THREE.Group(), r2 = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
    const dot = document.createElement('canvas'); dot.width = dot.height = 32; { const x = dot.getContext('2d'), g = x.createRadialGradient(16, 16, 0, 16, 16, 16); g.addColorStop(0, '#fff'); g.addColorStop(.3, 'rgba(255,255,255,.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 32, 32); }
    const dt = new THREE.CanvasTexture(dot); texs && texs.push(dt);
    // Milky Way: a soft band of faint points along the galactic plane, thicker toward the centre in Sagittarius
    const mw = [], mc = [];
    for (let i = 0; i < 5200; i++){ const l = Math.random() * 360, cen = Math.cos(l * Math.PI / 180), b = r2() * (5 + 7 * Math.max(0, cen) ** 3), [ra, dec] = galToEq(l, b), v = dir(ra, dec).multiplyScalar(R);
      mw.push(v.x, v.y, v.z); const w = .35 + .65 * Math.max(0, cen) ** 2, c = new THREE.Color().setHSL(.1 + Math.random() * .5, .25, .55 + Math.random() * .2); mc.push(c.r * w, c.g * w, c.b * w); }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.Float32BufferAttribute(mw, 3)); mg.setAttribute('color', new THREE.Float32BufferAttribute(mc, 3));
    const mwP = new THREE.Points(mg, new THREE.PointsMaterial({ map: dt, size: 9, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: .32, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); grp.add(mwP);
    // named stars and stick figures
    const sp = [], sz = [], ln = [];
    for (const [name, c] of Object.entries(STARS)){
      const vs = c.s.map(([h, d, m]) => { const v = dir(h * 15, d).multiplyScalar(R); sp.push(v.x, v.y, v.z); sz.push(m); return v; });
      c.l.forEach(([a, b]) => ln.push(vs[a].x, vs[a].y, vs[a].z, vs[b].x, vs[b].y, vs[b].z));
      if (name && !c.hide){ const ctr = vs.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(vs.length).normalize().multiplyScalar(R);
        const cc = document.createElement('canvas'), x = cc.getContext('2d'); x.font = '600 26px -apple-system,system-ui,sans-serif'; const tw = Math.ceil(x.measureText(name).width) + 8; cc.width = tw; cc.height = 36;
        x.font = '600 26px -apple-system,system-ui,sans-serif'; x.fillStyle = 'rgba(200,215,255,.75)'; x.textBaseline = 'middle'; x.fillText(name, 4, 19);
        const t3 = new THREE.CanvasTexture(cc); texs && texs.push(t3); const lb = new THREE.Sprite(new THREE.SpriteMaterial({ map: t3, transparent: true, depthWrite: false, sizeAttenuation: false, fog: false }));
        lb.scale.set(.024 * tw / 36, .024, 1); lb.position.copy(ctr); lb.center.set(.5, 2.2); grp.add(lb); } }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    for (const big of [true, false]){   // two sizes: the brightest stars draw larger
      const idx = sz.map((m, i) => (m < 1.2) === big ? i : -1).filter(i => i >= 0), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(idx.flatMap(i => sp.slice(i * 3, i * 3 + 3)), 3));
      grp.add(new THREE.Points(g, new THREE.PointsMaterial({ map: dt, size: big ? 9 : 6, sizeAttenuation: false, transparent: true, depthWrite: false, fog: false }))); }
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(ln, 3));
    grp.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x9FB6E8, transparent: true, opacity: .35, depthWrite: false, fog: false })));
    grp.traverse(o => { if (o.material){ o.material.userData.base = o.material.opacity; o.renderOrder = -2; o.frustumCulled = false; } });
    let lvl = 1, cyc = 1;
    grp.setOpacity = k => { lvl = k; apply(); };
    // the stars stay put; the stick-figure lines and names drift in and out every so often
    grp.cycle = t => { const u = (t % 24) / 24; cyc = u < .42 ? 1 : u < .5 ? 1 - (u - .42) / .08 : u < .92 ? 0 : (u - .92) / .08; apply(); };
    function apply(){ grp.traverse(o => { if (o.material) o.material.opacity = (o.material.userData.base ?? 1) * lvl * (o.material.userData.cyc ? cyc : 1); }); }
    grp.children.forEach(o => { if (o.isLineSegments || o.isSprite) o.material.userData.cyc = true; });
    return grp;
  }
  const gmstDeg = ms => { const d = ms / 86400000 + 2440587.5 - 2451545; return ((280.46061837 + 360.98564736629 * d) % 360 + 360) % 360; };
  // ---- real satellites (CelesTrak orbit data + satellite.js), shown in their true positions during globe flights
  let satLib = null, satData = null;
  function loadSats(){
    if (satData) return satData;
    satData = (async () => {
      satLib = await import('https://cdn.jsdelivr.net/npm/satellite.js@5.0.0/+esm');
      let txt = null; try { const c = JSON.parse(localStorage.getItem('wx_sats') || 'null'); if (c && Date.now() - c.t < 6 * 3600e3) txt = c.d; } catch {}
      if (!txt){ const get = g => fetch(`https://celestrak.org/NORAD/elements/gp.php?GROUP=${g}&FORMAT=tle`).then(r => r.ok ? r.text() : '').catch(() => '');
        const [st, vis, sl] = await Promise.all([get('stations'), get('visual'), get('starlink')]);
        const cut = (t, n) => t.split(/\r?\n/).filter(Boolean).slice(0, n * 3).join('\n');
        txt = [st, vis, cut(sl, 260)].join('\n'); try { localStorage.setItem('wx_sats', JSON.stringify({ t: Date.now(), d: txt })); } catch {} }
      const L = txt.split(/\r?\n/).map(x => x.trimEnd()).filter(Boolean), out = [], seen = new Set();
      for (let i = 0; i + 2 < L.length + 1; i += 3){ if (!L[i + 1] || !L[i + 1].startsWith('1 ')) { i -= 2; continue; } const id = L[i + 1].slice(2, 7); if (seen.has(id)) continue; seen.add(id);
        try { out.push({ name: L[i].trim(), rec: satLib.twoline2satrec(L[i + 1], L[i + 2]) }); } catch {} }
      return out;
    })().catch(() => (satData = null, []));
    return satData;
  }
  const SAT_TAGS = { 'ISS (ZARYA)': 'ISS · International Space Station', 'CSS (TIANHE)': 'Tiangong space station', 'HST': 'Hubble Space Telescope' };
  function addSats(scene, V, KU, texs, camRef){
    const grp = new THREE.Group(); scene.add(grp); let list = [], pts = null, pos = null, tagged = [], t0 = 0;
    loadSats().then(all => { if (!all || !all.length) return; list = all;
      pos = new Float32Array(list.length * 3); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      const dc = document.createElement('canvas'); dc.width = dc.height = 32; { const x = dc.getContext('2d'), gr = x.createRadialGradient(16, 16, 0, 16, 16, 16); gr.addColorStop(0, '#fff'); gr.addColorStop(.25, 'rgba(210,230,255,.9)'); gr.addColorStop(1, 'rgba(160,200,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 32, 32); }
      const dt2 = new THREE.CanvasTexture(dc); texs.push(dt2);
      pts = new THREE.Points(g, new THREE.PointsMaterial({ map: dt2, size: 7, sizeAttenuation: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); pts.frustumCulled = false; grp.add(pts);
      list.forEach((sat, i) => { const name = SAT_TAGS[sat.name]; if (!name) return;
        const c = document.createElement('canvas'), x = c.getContext('2d'); x.font = '700 30px -apple-system,system-ui,sans-serif'; const tw = Math.ceil(x.measureText(name).width) + 56; c.width = tw; c.height = 50;
        x.font = '700 30px -apple-system,system-ui,sans-serif'; x.fillStyle = 'rgba(10,16,28,.72)'; x.beginPath(); x.roundRect(0, 0, tw, 50, 25); x.fill(); x.fillStyle = '#FFE27A'; x.beginPath(); x.arc(26, 25, 8, 0, 7); x.fill();
        x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(name, 44, 26);
        const t3 = new THREE.CanvasTexture(c); t3.colorSpace = THREE.SRGBColorSpace; texs.push(t3);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t3, transparent: true, depthTest: false, sizeAttenuation: false })); sp.scale.set(.034 * tw / 50, .034, 1); sp.center.set(.1, -.5); sp.renderOrder = 7; grp.add(sp);
        // its path for the next half orbit
        const path = []; for (let m = 0; m <= 48; m++){ const p = where(sat, new Date(Date.now() + m * 60000)); if (p) path.push(p); }
        const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints(path), new THREE.LineBasicMaterial({ color: 0xFFE27A, transparent: true, opacity: .45, depthWrite: false })); grp.add(ln);
        sp.material.opacity = 0; tagged.push({ i, sp, ln }); });
      // close up they look like satellites: a small craft with solar panels (nearest few only), and a name tag while you pass
      const cc = document.createElement('canvas'); cc.width = 128; cc.height = 64; { const x = cc.getContext('2d');
        x.fillStyle = '#2F5FA8'; x.strokeStyle = '#9FC2FF'; x.lineWidth = 2; [[4, 20], [84, 20]].forEach(([px, py]) => { x.fillRect(px, py, 40, 24); x.strokeRect(px, py, 40, 24); for (let k = 1; k < 4; k++){ x.beginPath(); x.moveTo(px + k * 10, py); x.lineTo(px + k * 10, py + 24); x.stroke(); } });
        x.fillStyle = '#C8CDD6'; x.fillRect(44, 30, 40, 4); const gb = x.createLinearGradient(52, 18, 76, 46); gb.addColorStop(0, '#FFE6A0'); gb.addColorStop(1, '#B8891E'); x.fillStyle = gb; x.fillRect(52, 18, 24, 28); x.fillStyle = '#E8EDF5'; x.beginPath(); x.arc(64, 14, 5, 0, 7); x.fill(); }
      const ct = new THREE.CanvasTexture(cc); ct.colorSpace = THREE.SRGBColorSpace; texs.push(ct);
      tagged.forEach(t => { t.ic = new THREE.Sprite(new THREE.SpriteMaterial({ map: ct, transparent: true, depthTest: false, sizeAttenuation: false })); t.ic.scale.set(.06, .03, 1); t.ic.renderOrder = 7; grp.add(t.ic); });   // ISS, Tiangong, Hubble: always shown as a craft on its orbit line
      for (let k = 0; k < 10; k++){ const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: ct, transparent: true, depthWrite: false, opacity: 0 })); m.visible = false; grp.add(m); craft.push(m); }
      for (let k = 0; k < 3; k++){ const nc = document.createElement('canvas'); nc.width = 640; nc.height = 92; const nt = new THREE.CanvasTexture(nc); nt.colorSpace = THREE.SRGBColorSpace; texs.push(nt);
        const tg = new THREE.Sprite(new THREE.SpriteMaterial({ map: nt, transparent: true, depthTest: false, sizeAttenuation: false, opacity: 0 })); tg.center.set(-.04, .5); tg.renderOrder = 7; tg.visible = false; tg.userData = { nc, nt, key: '' }; grp.add(tg); tags.push(tg); }
      tick(0, true); });
    const craft = [], tags = [], geo = new Map(), slowed = new Set(); let slowK = 1, slowUntil = -1e9;
    const satsOn = () => !(window.r3Layers && window.r3Layers.sats === false);   // Settings › Satellites
    let dbg = null; window.r3SatDbg = () => ({ n: list.length, dbg, craft: craft.filter(m => m.visible).length, tags: tags.filter(t => t.visible).map(t => t.userData.key), slow: +slowK.toFixed(2) });   // for testing
    const nice = n => SAT_TAGS[n] || n.replace(/\s+/g, ' ').replace(/\b([A-Z])([A-Z]+)\b/g, (m0, a, b) => m0.length > 3 ? a + b.toLowerCase() : m0);
    function paintTag(tg, name, sub){ const { nc, nt } = tg.userData, x = nc.getContext('2d'); x.clearRect(0, 0, 640, 92);
      x.font = '700 30px -apple-system,system-ui,sans-serif'; const w1 = x.measureText(name).width; x.font = '600 23px -apple-system,system-ui,sans-serif'; const w2 = x.measureText(sub).width, tw = Math.min(640, Math.ceil(Math.max(w1, w2)) + 52);
      x.fillStyle = 'rgba(10,16,28,.78)'; x.beginPath(); x.roundRect(0, 0, tw, 92, 20); x.fill(); x.fillStyle = '#9FC2FF'; x.beginPath(); x.arc(24, 30, 8, 0, 7); x.fill();
      x.textBaseline = 'middle'; x.fillStyle = '#fff'; x.font = '700 30px -apple-system,system-ui,sans-serif'; x.fillText(name, 42, 31); x.fillStyle = '#B9C6DA'; x.font = '600 23px -apple-system,system-ui,sans-serif'; x.fillText(sub, 42, 66); nt.needsUpdate = true;
      tg.scale.set(.064 * 640 / 92, .064, 1); }
    function where(sat, when){ try { const pv = satLib.propagate(sat.rec, when); if (!pv.position) return null; const gd = satLib.eciToGeodetic(pv.position, satLib.gstime(when));
      const la = satLib.degreesLat(gd.latitude), lo = satLib.degreesLong(gd.longitude); if (sat === geo.want) geo.set(sat, [la, lo, gd.height]); return V(la, lo, gd.height / KU); } catch { return null; } }
    const fmtLL = (la, lo) => `${Math.abs(la).toFixed(1)}° ${la < 0 ? 'S' : 'N'}, ${Math.abs(lo).toFixed(1)}° ${lo < 0 ? 'W' : 'E'}`;
    function tick(dt, force, cp){ if (!pts) return; const on = satsOn(); grp.visible = on; if (!on){ slowK = 1; return; } t0 += dt; if (!force && t0 < .25) return; t0 = 0; const now = new Date();
      list.forEach((sat, i) => { const p = where(sat, now); if (p) pos.set([p.x, p.y, p.z], i * 3); else pos.set([0, 0, 0], i * 3); });
      pts.geometry.attributes.position.needsUpdate = true;
      const dd = (j, c) => Math.sqrt((pos[j * 3] - c.x) ** 2 + (pos[j * 3 + 1] - c.y) ** 2 + (pos[j * 3 + 2] - c.z) ** 2);
      tagged.forEach(({ i, sp, ic }) => { sp.position.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); if (ic) ic.position.copy(sp.position); const k = cp ? Math.max(0, Math.min(1, (14 - dd(i, cp)) / 6)) : 1; sp.material.opacity = k; sp.visible = k > .01; });   // famous ones: craft and orbit line always, name as you near them
      if (cp){ const near = []; for (let j = 0; j < list.length; j++){ const d = dd(j, cp); if (d < 60) near.push([d, j]); } near.sort((a, b) => a[0] - b[0]);
        craft.forEach((m, k) => { const q = near[k]; if (!q){ m.visible = false; return; } const j = q[1]; m.visible = true; m.position.set(pos[j * 3], pos[j * 3 + 1], pos[j * 3 + 2]); const sc = Math.max(.012, q[0] * .045); m.scale.set(sc * 2, sc, 1); m.material.opacity = Math.max(0, Math.min(1, (26 - q[0]) / 6)); });
        // names (with height and position) for the nearest few in view; slow down a moment as you pass one so you can read it
        const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camRef.projectionMatrix, camRef.matrixWorldInverse)), RE2 = 6371 / KU, hid = j => { const sx = pos[j * 3] - cp.x, sy = pos[j * 3 + 1] - cp.y, sz = pos[j * 3 + 2] - cp.z, L2 = sx * sx + sy * sy + sz * sz, t = Math.max(0, Math.min(1, -(cp.x * sx + cp.y * sy + cp.z * sz) / L2)); return Math.hypot(cp.x + sx * t, cp.y + sy * t, cp.z + sz * t) < RE2 * .998; },   // behind the Earth from here
          shown = near.filter(q => fr.containsPoint(new THREE.Vector3(pos[q[1] * 3], pos[q[1] * 3 + 1], pos[q[1] * 3 + 2])) && !hid(q[1])).slice(0, 3);   // the nearest few you can actually see (there are only a few hundred up there, so "near" is hundreds of km)
        tags.forEach((tg, k) => { const q = shown[k]; if (!q){ tg.visible = false; tg.material.opacity = 0; return; } const sat = list[q[1]]; geo.want = sat; where(sat, now); const g3 = geo.get(sat); geo.delete(sat); geo.want = null;
          const sub = g3 ? `${Math.round(g3[2]).toLocaleString('en-AU')} km up · ${fmtLL(g3[0], g3[1])}` : '', key = sat.name + '|' + sub; if (tg.userData.key !== key){ tg.userData.key = key; paintTag(tg, nice(sat.name), sub); }
          tg.position.set(pos[q[1] * 3], pos[q[1] * 3 + 1], pos[q[1] * 3 + 2]); tg.material.opacity = Math.max(0, Math.min(1, (60 - q[0]) / 12)); tg.visible = true; });
        dbg = { near: near.length, d0: near[0] ? +near[0][0].toFixed(1) : null, inView: shown.length };
        const best = near[0]; if (shown.length && shown[0][0] < 14 && !slowed.has(shown[0][1]) && performance.now() > slowUntil + 2500){ slowed.add(shown[0][1]); slowUntil = performance.now() + 1800; }   // ease off for a couple of seconds, once per satellite, never for the whole flight
        slowK = performance.now() < slowUntil ? .35 : 1;   // one in view and close: ease off so its name can be read
        if (best && best[0] < 3.5) amb.pass(.35 + (1 - best[0] / 3.5) * .65); } }   // passing close to a satellite: a swish
    return { tick, get slow(){ return slowK; } };
  }
  // ===== Earth from space: look down from the ISS, Tiangong or Hubble as they really move, or see the whole planet from a weather satellite.
  // The Earth: NASA Blue Marble by day, city lights at night, lit by where the sun really is; live satellite cloud over Asia-Pacific and the Americas.
  const SPACE = { iss: ['ISS (ZARYA)', 'International Space Station', 0, '🛰️ ISS'], tiangong: ['CSS (TIANHE)', 'Tiangong space station', 0, '🛰️ Tiangong'], hubble: ['HST', 'Hubble Space Telescope', 0, '🔭 Hubble'],
    himawari: [null, 'Himawari-9 weather satellite', 140.7, '🌏 Himawari'], goesw: [null, 'GOES-West weather satellite', -137.2, '🌎 GOES-West'], goese: [null, 'GOES-East weather satellite', -75.2, '🌎 GOES-East'] };
  let spaceSt = null;
  async function space(kind){
    spaceClose(); const page = document.getElementById('r3Page'), view = document.getElementById('r3View'), cfg0 = SPACE[kind]; if (!cfg0) return false; let cfg = cfg0, kindNow = kind;
    if (!THREE) THREE = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js');
    const ov = document.createElement('div'); ov.className = 'r3-space'; view.after(ov); page.classList.add('spacing'); amb.A.space = 1;
    const W = ov.clientWidth || innerWidth, H = ov.clientHeight || innerHeight, ren = new THREE.WebGLRenderer({ antialias: true }); ren.setPixelRatio(Math.min(devicePixelRatio, 2)); ren.setSize(W, H); ov.appendChild(ren.domElement);
    const hud = document.createElement('div'); hud.className = 'r3-shud'; hud.innerHTML = `<b>${cfg[1]}</b><span>Loading the Earth…</span>`; ov.appendChild(hud);
    const bar = document.createElement('div'); bar.className = 'r3-sbar'; ov.appendChild(bar);
    const chips = document.createElement('div'); chips.className = 'r3-schips'; bar.appendChild(chips);
    chips.innerHTML = Object.entries(SPACE).map(([k, c]) => `<button data-k="${k}">${c[3]}</button>`).join('');
    const markChip = () => chips.querySelectorAll('button').forEach(b2 => b2.classList.toggle('on', b2.dataset.k === kindNow));
    chips.onclick = e => { const b2 = e.target.closest('button'); if (b2 && !dive) switchTo(b2.dataset.k); };
    const btns = document.createElement('div'); btns.className = 'r3-sbtns'; bar.appendChild(btns);
    const back = document.createElement('button'); back.className = 'r3-sback'; back.textContent = '← SkyView'; back.onclick = () => spaceClose(); btns.appendChild(back);
    const diveB = document.createElement('button'); diveB.className = 'r3-sback r3-sdive'; diveB.textContent = '⬇ Dive down here'; diveB.onclick = () => diveAt(null); btns.appendChild(diveB);
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(cfg[0] ? 70 : 20, W / H, .05, 4000); scene.background = new THREE.Color('#02040A');
    const RE = 100, KU = 6371 / RE, rad = Math.PI / 180;
    const V = (lat, lon, h = 0) => { const r = RE + h, la = lat * rad, lo = lon * rad; return new THREE.Vector3(r * Math.cos(la) * Math.sin(lo), r * Math.sin(la), r * Math.cos(la) * Math.cos(lo)); };
    // stars
    { const n = 4000, p = new Float32Array(n * 3); for (let i = 0; i < n; i++){ const v = new THREE.Vector3().randomDirection().multiplyScalar(1500); p.set([v.x, v.y, v.z], i * 3); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xCFD8FF, size: 1.4, sizeAttenuation: false }))); }
    // where the sun is right now (good to a fraction of a degree)
    const sunDir = () => { const d = (Date.now() / 864e5) - 10957.5, g = (357.529 + .98560028 * d) * rad, q = 280.459 + .98564736 * d, L = (q + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * rad, e = (23.439 - 3.6e-7 * d) * rad;
      const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L)), gmst = ((18.697374558 + 24.06570982441908 * d) % 24) * 15 * rad;
      const lon = (ra - gmst) / rad; return V(dec / rad, ((lon + 540) % 360) - 180).normalize(); };
    const sunU = { value: sunDir() };
    const wms = (layers, w, h, fmt = 'image/jpeg') => `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=${layers}&CRS=EPSG:4326&BBOX=-90,-180,90,180&WIDTH=${w}&HEIGHT=${h}&FORMAT=${fmt}&STYLES=`;
    const canvasTex = async (u, mod) => { const bmp = await createImageBitmap(await (await fetch(u)).blob()), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const x = c.getContext('2d', { willReadFrequently: !!mod }); x.drawImage(bmp, 0, 0); if (mod) mod(x, c.width, c.height);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
    const blank = new THREE.DataTexture(new Uint8Array([10, 30, 60, 255]), 1, 1); blank.needsUpdate = true;
    const dayU = { value: blank }, nightU = { value: blank }, cloudU = { value: new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1) }; cloudU.value.needsUpdate = true;
    const geo = new THREE.SphereGeometry(RE, 128, 64); geo.rotateY(-Math.PI / 2);   // texture's 0° longitude lines up with our map maths
    const earth = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: { day: dayU, night: nightU, sun: sunU },
      vertexShader: 'varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D day; uniform sampler2D night; uniform vec3 sun; varying vec2 vUv; varying vec3 vN; void main(){ float d = dot(vN, sun); vec3 dc = (texture2D(day, vUv).rgb * 1.25 + vec3(0.0, 0.015, 0.04)) * (0.06 + 1.1 * smoothstep(-0.05, 0.35, d)); vec3 nc = texture2D(night, vUv).rgb * vec3(1.0, 0.85, 0.6) * 1.6 * (1.0 - smoothstep(-0.12, 0.05, d)); gl_FragColor = vec4(dc + nc, 1.0); }' }));
    scene.add(earth);
    const cgeo = new THREE.SphereGeometry(RE * 1.004, 128, 64); cgeo.rotateY(-Math.PI / 2);
    scene.add(new THREE.Mesh(cgeo, new THREE.ShaderMaterial({ uniforms: { cl: cloudU, sun: sunU }, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D cl; uniform vec3 sun; varying vec2 vUv; varying vec3 vN; void main(){ float a = texture2D(cl, vUv).a; float d = dot(vN, sun); gl_FragColor = vec4(vec3(1.0) * (0.06 + 0.98 * smoothstep(-0.08, 0.3, d)), a * 0.92); }' })));
    // thin blue atmosphere on the edge of the planet
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(RE * 1.012, 96, 48), new THREE.ShaderMaterial({ uniforms: { sun: sunU }, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(vN, vV)), 5.0); gl_FragColor = vec4(0.35, 0.6, 1.0, 1.0) * f * 0.55; }' })));
    canvasTex(wms('BlueMarble_NextGeneration', 4096, 2048)).then(t => { dayU.value = t; }).catch(() => {});
    canvasTex(wms('VIIRS_Black_Marble', 2048, 1024)).then(t => { nightU.value = t; }).catch(() => {});
    // live clouds: each weather satellite only for the part of the world it looks straight down on (their far edges are stretched and blurry)
    const loadClouds = async () => {
      const W2 = 2048, H2 = 1024, c = document.createElement('canvas'); c.width = W2; c.height = H2; const x = c.getContext('2d', { willReadFrequently: true });
      const parts = [['Himawari_AHI_Band13_Clean_Infrared', [[80, 180], [-180, -172]]], ['GOES-West_ABI_Band13_Clean_Infrared', [[-172, -106]]], ['GOES-East_ABI_Band13_Clean_Infrared', [[-106, -25]]]];
      await Promise.all(parts.map(async ([layer, spans]) => { try { const bmp = await createImageBitmap(await (await fetch(wms(layer, W2, H2, 'image/png'))).blob());
        for (const [l0, l1] of spans){ const px0 = (l0 + 180) / 360 * W2, px1 = (l1 + 180) / 360 * W2; x.drawImage(bmp, px0, 0, px1 - px0, H2, px0, 0, px1 - px0, H2); } } catch {} }));
      const im = x.getImageData(0, 0, W2, H2), d = im.data;   // infrared: colder (brighter) = cloud; the coloured storm tops = thick cloud
      for (let i = 0; i < d.length; i += 4){ if (d[i + 3] < 128){ d[i + 3] = 0; continue; } const col = Math.abs(d[i] - d[i + 1]) + Math.abs(d[i] - d[i + 2]) > 7, v = d[i];
        const a = col ? 1 : Math.max(0, Math.min(1, (v - 128) / 62)); d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = Math.round(Math.pow(a, .85) * 255); }
      x.putImageData(im, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; cloudU.value = t;
    };
    loadClouds(); const cloudTimer = setInterval(loadClouds, 10 * 60e3);
    // the spacecraft: real orbit from its published orbital elements
    let sat = null;
    const pickSat = async c => { sat = null; if (!c[0]) return; const all = await loadSats().catch(() => []); if (cfg !== c) return; sat = (all || []).find(s2 => s2.name === c[0]) || null; if (!sat) hud.querySelector('span').textContent = 'Couldn’t get its position right now'; };
    const posAt = when => { if (!sat) return null; const pv = satLib.propagate(sat.rec, when); if (!pv.position) return null; const gd = satLib.eciToGeodetic(pv.position, satLib.gstime(when));
      return { lat: satLib.degreesLat(gd.latitude), lon: satLib.degreesLong(gd.longitude), h: gd.height, v: pv.velocity ? Math.hypot(pv.velocity.x, pv.velocity.y, pv.velocity.z) * 3600 : 0 }; };
    // look around: drag to turn, pinch or scroll to zoom; zoom right in (or double-tap a spot) to dive down into SkyView there
    let yaw = 0, pitch = cfg[0] ? -.32 : 0, zoom = 1, drag = null, dive = null, tr = null, lastTap = 0;
    const ptrs = new Map(); let pinch0 = 0, zoom0 = 1;
    const setZoom = z => { zoom = Math.max(.22, Math.min(2.5, z)); if (zoom <= .22 && !dive){ zoom = .5; diveAt(null); } };
    ren.domElement.style.touchAction = 'none';
    ren.domElement.addEventListener('pointerdown', e => { ptrs.set(e.pointerId, [e.clientX, e.clientY]); ren.domElement.setPointerCapture(e.pointerId);
      if (ptrs.size === 2){ const [p1, p2] = [...ptrs.values()]; pinch0 = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]); zoom0 = zoom; drag = null; } else drag = [e.clientX, e.clientY, e.clientX, e.clientY, performance.now()]; });
    ren.domElement.addEventListener('pointermove', e => { if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size === 2 && pinch0){ const [p1, p2] = [...ptrs.values()]; setZoom(zoom0 * pinch0 / Math.max(1, Math.hypot(p1[0] - p2[0], p1[1] - p2[1]))); return; }
      if (!drag || dive) return; yaw -= (e.clientX - drag[0]) * .004 * zoom; pitch = Math.max(-1.45, Math.min(.6, pitch - (e.clientY - drag[1]) * .004 * zoom)); drag[0] = e.clientX; drag[1] = e.clientY; });
    const up2 = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = 0;
      if (drag && Math.hypot(e.clientX - drag[2], e.clientY - drag[3]) < 8 && performance.now() - drag[4] < 300){ const t = performance.now(); if (t - lastTap < 350){ lastTap = 0; const r = ren.domElement.getBoundingClientRect(); diveAt([(e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1]); } else lastTap = t; }
      drag = null; };
    ren.domElement.addEventListener('pointerup', up2); ren.domElement.addEventListener('pointercancel', up2);
    ren.domElement.addEventListener('wheel', e => { e.preventDefault(); if (!dive) setZoom(zoom * Math.exp(e.deltaY * .001)); }, { passive: false });
    const place = (lat, lon) => { const ns = lat >= 0 ? 'N' : 'S', ew = lon >= 0 ? 'E' : 'W'; return `${Math.abs(lat).toFixed(1)}°${ns} ${Math.abs(lon).toFixed(1)}°${ew}`; };
    // where the camera should be for the chosen spacecraft right now
    const dum = new THREE.PerspectiveCamera(), say = (b2, t) => { hud.innerHTML = `<b>${b2}</b><span>${t}</span>`; };
    const satPose = () => {
      if (cfg[0]){ const p = posAt(new Date()), p2 = posAt(new Date(Date.now() + 120e3)); if (!p || !p2) return null;
        const P = V(p.lat, p.lon, p.h / KU), up = P.clone().normalize(), ahead = V(p2.lat, p2.lon, p.h / KU), fwd = ahead.sub(P).projectOnPlane(up).normalize();
        const dir = fwd.clone().applyAxisAngle(up, yaw); const r2 = new THREE.Vector3().crossVectors(dir, up).normalize(); dir.applyAxisAngle(r2, pitch);
        dum.position.copy(P); dum.up.copy(up); dum.lookAt(P.clone().add(dir));
        return { p: P, q: dum.quaternion.clone(), fov: 70 * zoom, msg: `${Math.round(p.h).toLocaleString('en-AU')} km up · ${Math.round(p.v).toLocaleString('en-AU')} km/h · over ${place(p.lat, p.lon)} · double-tap or zoom in to dive down` }; }
      const lon = cfg[2] + yaw * 30, P = V(0, lon, 35786 / KU); dum.position.copy(P); dum.up.set(0, 1, 0); dum.lookAt(0, pitch * 40, 0);
      return { p: P, q: dum.quaternion.clone(), fov: 20 * zoom, msg: `35,786 km up, over the equator at ${Math.abs(cfg[2]).toFixed(1)}°${cfg[2] >= 0 ? 'E' : 'W'} · live clouds every 10 min · double-tap or zoom in to dive down` }; };
    const camPose = () => ({ p: cam.position.clone(), q: cam.quaternion.clone(), fov: cam.fov });
    // in between two views: swing around the planet (never through it), rise or fall smoothly, turn the camera
    const blendPose = (a, b, u) => { const ra = a.p.length(), rb = b.p.length(), d = a.p.clone().normalize().lerp(b.p.clone().normalize(), u);
      if (d.lengthSq() < 1e-6) d.copy(b.p); d.normalize().multiplyScalar(ra * Math.pow(rb / ra, u)); return { p: d, q: a.q.clone().slerp(b.q, u), fov: a.fov + (b.fov - a.fov) * u }; };
    const ease = u => u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    function switchTo(k){ if (!SPACE[k] || k === kindNow) return; tr = { from: camPose(), t: 0, dur: 3.2 }; kindNow = k; cfg = SPACE[k]; yaw = 0; pitch = cfg[0] ? -.32 : 0; zoom = 1; hudT = 0; markChip(); say(cfg[1], 'On the way…'); pickSat(cfg); }
    // ---- dive: from wherever you are, straight down to a spot on the Earth, then hand over to SkyView for that place
    const raw = new THREE.Raycaster();
    const groundAt = ndc => { raw.setFromCamera(new THREE.Vector2(...(ndc || [0, 0])), cam); const o = raw.ray.origin, dvec = raw.ray.direction, b2 = o.dot(dvec), c2 = o.lengthSq() - RE * RE, disc = b2 * b2 - c2;
      let pt; if (disc >= 0 && -b2 - Math.sqrt(disc) > 0) pt = o.clone().addScaledVector(dvec, -b2 - Math.sqrt(disc)); else pt = o.clone().addScaledVector(dvec, Math.max(0, -b2)).normalize().multiplyScalar(RE);   // missed the Earth: the nearest bit of it
      return { lat: Math.asin(pt.y / pt.length()) / rad, lon: Math.atan2(pt.x, pt.z) / rad }; };
    // sharper ground for the last part of the dive
    const patch = (lat, lon) => { const dLa = 3, dLo = 4, la0 = Math.max(-89, lat - dLa), la1 = Math.min(89, lat + dLa), lo0 = lon - dLo, lo1 = lon + dLo, mu = { value: blank };
      const g = new THREE.SphereGeometry(RE * 1.0006, 48, 36, (lo0 + 180) * rad, (lo1 - lo0) * rad, (90 - la1) * rad, (la1 - la0) * rad); g.rotateY(-Math.PI / 2);
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { day: mu, sun: sunU, op: { value: 0 } }, transparent: true, depthWrite: false,
        vertexShader: 'varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: 'uniform sampler2D day; uniform vec3 sun; uniform float op; varying vec2 vUv; varying vec3 vN; void main(){ float d = dot(vN, sun); vec3 dc = (texture2D(day, vUv).rgb * 1.25 + vec3(0.0, 0.015, 0.04)) * (0.06 + 1.1 * smoothstep(-0.05, 0.35, d)); float e = smoothstep(0.0, 0.18, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y))); gl_FragColor = vec4(dc, e * op); }' }));
      m.renderOrder = 1; scene.add(m);
      const u = `https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi?SERVICE=WMS&REQUEST=GetMap&VERSION=1.3.0&LAYERS=BlueMarble_NextGeneration&CRS=EPSG:4326&BBOX=${la0},${lo0},${la1},${lo1}&WIDTH=1024&HEIGHT=768&FORMAT=image/jpeg&STYLES=`;
      canvasTex(u).then(t => { mu.value = t; m.material.uniforms.op.value = 1; }).catch(() => {}); return m; };
    async function diveAt(ndc){
      if (dive) return; const g = groundAt(ndc), T = V(g.lat, g.lon), n = T.clone().normalize();
      const north = new THREE.Vector3(0, 1, 0).projectOnPlane(n); if (north.lengthSq() < 1e-6) north.set(0, 0, 1); north.normalize();
      const endP = T.clone().addScaledVector(n, 140 / KU).addScaledVector(north, -60 / KU);   // a little south of it, looking down and north
      dum.position.copy(endP); dum.up.copy(n); dum.lookAt(T); const end = { p: endP, q: dum.quaternion.clone(), fov: 50 };
      dive = { from: camPose(), end, t: 0, dur: 4.5, g, ready: false, name: null, pm: patch(g.lat, g.lon) }; diveB.disabled = true; bar.classList.add('diving');
      say('Diving down…', place(g.lat, g.lon)); const me = dive;
      const nmP = (window.r3PlaceName ? window.r3PlaceName(g.lat, g.lon) : Promise.resolve(null)).catch(() => null);
      const bP = window.r3RadarFor ? Promise.resolve(window.r3RadarFor(g.lat, g.lon)).catch(() => null) : Promise.resolve(null);
      const nm = await nmP; me.name = nm && nm.name && nm.name !== 'My location' ? nm.name : place(g.lat, g.lon); if (dive === me) say(`Diving to ${me.name}`, nm && nm.sub ? nm.sub : place(g.lat, g.lon));
      const b2 = await bP; if (dive !== me) return;
      if (!b2){ say('No weather map there', 'Try somewhere else'); diveUp(); return; }
      try { await open(b2, { name: me.name, sub: nm && nm.sub || '', lat: g.lat, lon: g.lon }); } catch { if (dive === me){ say('Couldn’t load SkyView there', 'Try again in a moment'); diveUp(); } return; }
      if (dive === me) me.ready = true; }
    function diveUp(){ if (!dive) return; scene.remove(dive.pm); dive = null; tr = { from: camPose(), t: 0, dur: 3 }; diveB.disabled = false; bar.classList.remove('diving'); hudT = 2.5; }
    let raf = 0, hudT = 0, last = performance.now(), leaving = false;
    const apply = ps => { cam.position.copy(ps.p); cam.quaternion.copy(ps.q); cam.fov = ps.fov; cam.updateProjectionMatrix(); };
    const loop = () => { raf = requestAnimationFrame(loop); const now = performance.now(), dt = Math.min(.1, (now - last) / 1000); last = now; sunU.value.copy(sunDir());
      if (dive){ dive.t = Math.min(dive.dur, dive.t + dt); const u = ease(dive.t / dive.dur), ps = blendPose(dive.from, dive.end, u);
          ps.q = dive.from.q.clone().slerp(dive.end.q, ease(Math.min(1, dive.t / (dive.dur * .45)))); apply(ps);
          if (dive.t >= dive.dur && !dive.ready) say(`Landing at ${dive.name || '…'}`, 'Building SkyView…');
          if (dive.t >= dive.dur && dive.ready && !leaving){ leaving = true; ov.style.transition = 'opacity 1.1s ease'; ov.style.opacity = '0'; setTimeout(() => { if (spaceSt === me2) spaceClose(); }, 1150); } }
      else { const target = satPose();
        if (target){ if (tr){ tr.t += dt; const u = ease(Math.min(1, tr.t / tr.dur)); apply(blendPose(tr.from, target, u)); if (tr.t >= tr.dur) tr = null; } else apply(target);
          if ((hudT -= dt) <= 0 && !tr){ hudT = 1; say(cfg[1], target.msg); } } }
      ren.render(scene, cam); };
    markChip(); pickSat(cfg).then(() => { const t0 = satPose(); if (t0) apply(t0); }); loop();
    const onRes = () => { const w = ov.clientWidth, h = ov.clientHeight; ren.setSize(w, h); cam.aspect = w / h; cam.updateProjectionMatrix(); }; addEventListener('resize', onRes);
    const me2 = spaceSt = { stop(){ cancelAnimationFrame(raf); clearInterval(cloudTimer); removeEventListener('resize', onRes); freeScene(scene); ren.dispose(); ren.forceContextLoss(); ov.remove(); page.classList.remove('spacing'); amb.A.space = 0; } };
    if (st && st.still) st.still(true);
    return true;
  }
  function spaceClose(){ if (spaceSt){ spaceSt.stop(); spaceSt = null; if (st && st.still) st.still(false); } }
  // ---- flying across the country to a place on another radar: a big map view, banking toward the town, while the new radar loads ----
  const mX = lon => (lon + 180) / 360, mY = lat => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2; };
  async function travel(from, to, bomP, pose, onNear){
    const page = document.getElementById('r3Page'), view = document.getElementById('r3View');
    if (!THREE) THREE = await import('https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js');
    const ov = document.createElement('div'); ov.className = 'r3-fly'; view.after(ov); page.classList.add('flying');
    const W = ov.clientWidth || innerWidth, H = ov.clientHeight || innerHeight;
    const ren = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); ren.setPixelRatio(Math.min(devicePixelRatio, 1.5, Math.sqrt(2.2e6 / Math.max(1, W * H)))); ren.setSize(W, H); ov.appendChild(ren.domElement);
    const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, W / H, .004, 1200); scene.background = new THREE.Color('#05080F');
    // the Earth as a globe (100 units = 6,371 km), wrapped in satellite photos; sharper photos where you leave from and arrive
    const RE = 100, rad = Math.PI / 180, KU = 6371 / RE;
    const V = (lat, lon, h = 0) => { const r = RE + h, la = lat * rad, lo = lon * rad; return new THREE.Vector3(r * Math.cos(la) * Math.sin(lo), r * Math.sin(la), r * Math.cos(la) * Math.cos(lo)); };
    const texs = [], dirty = new Set(); let upT = 0;   // photo tiles are copied to the graphics chip a few times a second, not on every tile (that caused stutter)
    function cap(latS, latN, lonW, lonE, z, nLat, nLon, lift, feather){
      latS = Math.max(-85, latS); latN = Math.min(85, latN);
      const mx0 = mX(lonW), mx1 = mX(lonE), my0 = mY(latN), my1 = mY(latS), N = 2 ** z;
      const lim = 1024, cw = Math.min(lim, Math.max(256, Math.round((mx1 - mx0) * N * 256))), ch = Math.min(lim, Math.max(256, Math.round((my1 - my0) * N * 256)));
      const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch; const x = cv.getContext('2d'); if (!feather){ x.fillStyle = '#0B2340'; x.fillRect(0, 0, cw, ch); }   // a sharper patch starts see-through: a missing photo shows the globe under it, never a dark hole
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; texs.push(tex);
      let left = 0, faded = false, mesh = null; const fade = () => { if (!feather || faded) return; faded = true; const m = document.createElement('canvas'); m.width = cw; m.height = ch; const mx = m.getContext('2d');
        mx.drawImage(cv, 0, 0); x.clearRect(0, 0, cw, ch); x.drawImage(m, 0, 0); x.globalCompositeOperation = 'destination-in';
        const f = Math.round(Math.min(cw, ch) * .18); for (const [g, rx, ry, rw, rh] of [[x.createLinearGradient(0, 0, f, 0), 0, 0, cw, ch], [x.createLinearGradient(cw, 0, cw - f, 0), 0, 0, cw, ch], [x.createLinearGradient(0, 0, 0, f), 0, 0, cw, ch], [x.createLinearGradient(0, ch, 0, ch - f), 0, 0, cw, ch]]){
          g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,1)'); x.fillStyle = g; x.fillRect(rx, ry, rw, rh); } x.globalCompositeOperation = 'source-over'; tex.needsUpdate = true; if (mesh) mesh.visible = true; };
      if (feather) setTimeout(fade, 6000);   // a photo that never arrives must not hold the patch back: show what's there after a few seconds
      for (let X = Math.floor(mx0 * N); X <= Math.floor(mx1 * N - 1e-9); X++) for (let Y = Math.max(0, Math.floor(my0 * N)); Y <= Math.min(N - 1, Math.floor(my1 * N - 1e-9)); Y++){
        left++; const im = new Image(); im.crossOrigin = 'anonymous';
        im.onload = im.onerror = () => { if (faded && feather) return; if (im.naturalWidth){ const px = (X / N - mx0) / (mx1 - mx0) * cw, py = (Y / N - my0) / (my1 - my0) * ch, w = cw / ((mx1 - mx0) * N), h = ch / ((my1 - my0) * N); x.drawImage(im, px, py, w + .6, h + .6); if (!feather) dirty.add(tex); } if (--left === 0) fade(); };
        im.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${Y}/${wrapX(X, z)}`;
      }
      if (!left) fade();
      const pos = [], uv = [], idx = [];
      for (let i = 0; i <= nLat; i++) for (let j = 0; j <= nLon; j++){ const lat = latN - (latN - latS) * i / nLat, lon = lonW + (lonE - lonW) * j / nLon, v = V(lat, lon, lift);
        pos.push(v.x, v.y, v.z); uv.push((mX(lon) - mx0) / (mx1 - mx0), 1 - (mY(lat) - my0) / (my1 - my0)); }
      for (let i = 0; i < nLat; i++) for (let j = 0; j < nLon; j++){ const a2 = i * (nLon + 1) + j, b2 = a2 + 1, c2 = a2 + nLon + 1, d2 = c2 + 1; idx.push(a2, c2, b2, b2, c2, d2); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, transparent: !!feather, depthWrite: !feather })); scene.add(m); if (feather && !faded){ m.visible = false; mesh = m; } return m;   // hidden until its photos are in and its edges softened
    }
    cap(-85, 85, -180, 180, 3, 96, 192, 0, false);                                   // whole Earth
    const det = (p, d) => { const dl = d, dn = d / Math.max(.3, Math.cos(p.lat * rad)); cap(p.lat - dl, p.lat + dl, p.lon - dn, p.lon + dn, d > 3 ? 6 : 7, 32, 32, .01, true).renderOrder = 1; };
    det(to, 3.2); det(from, 3.2);
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(RE * 1.018, 64, 32), new THREE.MeshBasicMaterial({ color: 0x5FA8FF, transparent: true, opacity: .16, side: THREE.BackSide, depthWrite: false })));   // thin blue air
    { const gm = gmstDeg(Date.now()), globeSky = buildSky((ra, dec) => V(dec, ra - gm).normalize(), 900, texs); scene.add(globeSky); globeSky.setOpacity(1.4); }   // the stars where they really are
    { const sg = new THREE.BufferGeometry(), sp2 = []; for (let i = 0; i < 1500; i++){ const v = new THREE.Vector3().randomDirection().multiplyScalar(900); sp2.push(v.x, v.y, v.z); }
      sg.setAttribute('position', new THREE.Float32BufferAttribute(sp2, 3)); scene.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: .7 }))); }
    const tag = (name, at) => { const c = document.createElement('canvas'), x = c.getContext('2d'); x.font = '700 34px -apple-system,system-ui,sans-serif'; const tw = Math.ceil(x.measureText(name).width) + 30; c.width = tw; c.height = 56;
      x.font = '700 34px -apple-system,system-ui,sans-serif'; x.fillStyle = 'rgba(10,16,28,.7)'; x.beginPath(); x.roundRect(0, 0, tw, 56, 28); x.fill(); x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(name, 15, 29);
      const t2 = new THREE.CanvasTexture(c); t2.colorSpace = THREE.SRGBColorSpace; texs.push(t2); const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t2, depthTest: false, transparent: true, sizeAttenuation: false })); sp.scale.set(.045 * tw / 56, .045, 1); sp.center.set(.5, -.4); sp.position.copy(at); sp.renderOrder = 8; scene.add(sp); };
    const As = V(from.lat, from.lon), Bs = V(to.lat, to.lon); if (from.name) tag(from.name, V(from.lat, from.lon, .05)); tag(to.name, V(to.lat, to.lon, .05));
    const dKm = kmBetween(from, to), a = As.clone().normalize(), b = Bs.clone().normalize(), om = Math.max(1e-4, a.angleTo(b));
    const slerp = e => a.clone().multiplyScalar(Math.sin((1 - e) * om)).add(b.clone().multiplyScalar(Math.sin(e * om))).divideScalar(Math.sin(om));
    const sats = addSats(scene, V, KU, texs, cam);
    const dot = kmBall(); dot.renderOrder = 9; scene.add(dot); dot.setText(kmTxt(dKm));
    const trailG = new THREE.BufferGeometry(), tp = new Float32Array(800 * 3); trailG.setAttribute('position', new THREE.BufferAttribute(tp, 3)); trailG.setDrawRange(0, 0);
    // riding a plane, balloon or spaceship: it carries you across the globe instead of the distance ball
    const rk = window.r3Ride && window.r3Ride !== 'orbit' ? window.r3Ride : null, rm = rk ? rideModel(rk) : null, rideNames = { plane: '✈️', balloon: '🎈', ufo: '🛸' };
    let rdl = null, rPrev = null, rPitch = 0, rNote = '';
    if (rm){ scene.add(rm); scene.add(new THREE.AmbientLight(0xffffff, 1.5)); rdl = new THREE.DirectionalLight(0xffffff, 1.7); scene.add(rdl); scene.add(rdl.target); dot.visible = false; }
    scene.add(new THREE.Line(trailG, new THREE.LineBasicMaterial({ color: rk === 'plane' ? 0xFFFFFF : rk === 'ufo' ? 0x7FFFE6 : rk === 'balloon' ? 0xFFC93C : 0xFF2E78, transparent: true, opacity: rk ? .55 : .85 })));
    const rideNote = (txt) => { const el = document.getElementById('r3Note'); if (!el) return; if (!txt){ if (rNote){ el.style.display = 'none'; rNote = ''; } return; } if (txt !== rNote){ rNote = txt; el.textContent = txt; el.style.display = ''; } };
    const rideAt = (pos, F, nrm, back, dt, now, fade) => {
      if (!rm) return; rm.visible = fade > .02; rm.position.copy(pos); rm.scale.setScalar(back * .55);
      const sp = rPrev && dt > 0 ? pos.distanceTo(rPrev.p) / dt : 1, vy = rPrev && dt > 0 ? (pos.length() - rPrev.r) / dt : 0; rPrev = { p: pos.clone(), r: pos.length() };
      rPitch += (Math.max(-.35, Math.min(.35, -Math.atan2(vy, Math.max(.05, sp)))) - rPitch) * Math.min(1, dt * 2);
      rm.up.copy(nrm); rm.lookAt(pos.clone().add(F));
      if (rk === 'plane'){ rm.rotateX(rPitch); rm.rotateZ(roll * 2.2); }
      else if (rk === 'balloon'){ rm.rotateX(.1 + Math.sin(now * .5) * .03); rm.rotateZ(Math.sin(now * .7) * .04); rm.rotateY(now * .08); }
      else { rm.rotateX(.22 + rPitch * .5); rm.rotateY(now * 2.4); }
      rm.userData.tick(now, { burn: rk === 'balloon' ? (now % 3) < 1.6 : undefined });
      rdl.position.copy(cam.position).addScaledVector(nrm, 40).addScaledVector(F, -10); rdl.target.position.copy(pos);
    };
    // flight plan: start a little above where you are, rise on long trips, glide down onto the town
    const dur = Math.max(4.5, Math.min(10, 3.5 + dKm / 450)), lift = Math.max(2.5, Math.min(22, om * RE * .28)), h0 = .3;   // climbs enough to see the Earth curve, not up into space
    const north = n => new THREE.Vector3(0, 1, 0).sub(n.clone().multiplyScalar(n.y)).normalize();
    let dtS = 1 / 60, slowS = 1, readyAt = 0, nearSent = false, F = north(a), hold = 1.2, t = 0, ready = null, out = 0, raf = 0, last = performance.now(), n = 0, roll = 0, dive = null; const look = new THREE.Vector3(), up = new THREE.Vector3();
    bomP.then(r => { ready = r || 'fail'; }, () => { ready = 'fail'; });
    // begin from exactly where the rain-map camera is, so the switch to the globe is invisible
    let blend = null;
    if (pose){ const nA = a, E = new THREE.Vector3(0, 1, 0).cross(nA).normalize(), No = nA.clone().cross(E).normalize(), cu = pose.cellKm / KU;
      const g = v => As.clone().addScaledVector(E, v[0] * cu).addScaledVector(No, -v[2] * cu).addScaledVector(nA, v[1] * cu);
      blend = { p: g(pose.p), l: g(pose.l), u: nA.clone(), t: 0 }; cam.position.copy(blend.p); cam.up.copy(nA); cam.lookAt(blend.l); }
    if (blend){ const fd = blend.l.clone().sub(blend.p); fd.sub(a.clone().multiplyScalar(fd.dot(a))); if (fd.lengthSq() > 1e-8) F = fd.normalize(); }
    requestAnimationFrame(() => { ov.style.opacity = 1; });
    travel.lastAng = await new Promise(done => {
      const step = now => { raf = requestAnimationFrame(step); try { stepBody(now); } catch (err) { r3Report(err); } };
      const stepBody = now => {
        const raw = Math.min(.1, (now - last) / 1000); try { sats.tick(raw, false, cam.position); } catch (er) { if (!sats.warned){ sats.warned = 1; console.warn('SkyView satellites:', er); } } last = now; dtS += (raw - dtS) * .15; const dt = dtS; hold -= dt; slowS += ((sats.slow || 1) - slowS) * Math.min(1, raw * 2.5); if (hold < 0) t += dt * slowS;   // a moment to read the distance first
        upT += raw; if (dirty.size && upT > .35){ upT = 0; const t2 = dirty.values().next().value; dirty.delete(t2); t2.needsUpdate = true; }   // one texture per upload slot
        if (!nearSent && (t / dur > .8 || hold < -dur)){ nearSent = true; onNear && onNear(); }
        const u = Math.min(1, t / dur), e = u < .5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2, h = h0 + Math.sin(Math.PI * e) * lift; amb.A.fly = hold < 0 && u < 1 ? .25 + .75 * Math.sin(Math.PI * u) : .12;   // the rush of air: loudest mid-flight
        const nrm = slerp(e).normalize(), pos = nrm.clone().multiplyScalar(RE + h); dot.position.copy(pos);
        dot.setText(u < 1 ? kmTxt(dKm * (1 - e)) : '✓');
        if (n < 800 && u < 1 && hold < 0){ tp.set([pos.x, pos.y, pos.z], n * 3); n++; trailG.setDrawRange(0, n); trailG.attributes.position.needsUpdate = true; }
        if (dive){   // last moments: glide into exactly the view the rain map opens with, so the swap is invisible
          dive.t += dt; const v = Math.min(1, dive.t / 2.6), q = v * v * (3 - 2 * v); dot.material.opacity = 1 - Math.min(1, v * 2.5);
          if (rm){ rm.visible = v < .45; rideNote(v < .8 ? `${rideNames[rk]} Arriving at ${to.name}` : ''); }
          cam.position.lerpVectors(dive.p0, dive.p1, q); look.lerpVectors(dive.l0, Bs, q); up.lerpVectors(dive.u0, dive.u1, q).normalize(); cam.up.copy(up); cam.lookAt(look); cam.rotateZ(dive.r0 * (1 - q));
          ren.render(scene, cam); kmSync(dot, cam, ren.domElement); if (v >= 1 && !out){ out = 1; done(dive.ang); } return;
        }
        // heading: turn toward the destination along the curve of the Earth, banking as it turns
        const T = u < 1 ? slerp(Math.min(1, e + .002)).sub(slerp(e)).normalize() : null;
        const Fp = F.clone().sub(nrm.clone().multiplyScalar(F.dot(nrm))).normalize(); let Fn;
        if (T && hold < .3){ const Tp = T.sub(nrm.clone().multiplyScalar(T.dot(nrm))).normalize(); Fn = Fp.dot(Tp) < -.95 ? Fp.clone().applyAxisAngle(nrm, dt * .7) : Fp.clone().lerp(Tp, Math.min(1, dt * .7)).normalize(); }
        else if (!T) Fn = Fp.clone().applyAxisAngle(nrm, dt * .07); else Fn = Fp;
        const turn = Math.atan2(Fp.clone().cross(Fn).dot(nrm), Fp.dot(Fn)); roll += (Math.max(-.3, Math.min(.3, -turn / Math.max(dt, .001) * .3)) - roll) * Math.min(1, dt * 1.5); F = Fn;
        const back = 1.1 + h * 1.1, rise = .45 + h * .55;
        if (rm){ rideAt(pos, F, nrm, back, dt, now / 1000, 1); rideNote(u < 1 ? `${rideNames[rk]} ${kmTxt(dKm * (1 - e))} to ${to.name}` : `${rideNames[rk]} Arriving at ${to.name}`); }
        cam.position.copy(pos).addScaledVector(F, -back).addScaledVector(nrm, rise);
        look.copy(pos).addScaledVector(F, 3 + h * .4).addScaledVector(nrm, -h * .55); cam.up.copy(nrm);
        if (blend && blend.t < 2.4){ blend.t += dt; const k = Math.min(1, blend.t / 2.4), q = k * k * (3 - 2 * k);
          cam.position.lerpVectors(blend.p, cam.position, q); look.lerpVectors(blend.l, look, q); cam.up.lerpVectors(blend.u, nrm, q).normalize(); cam.lookAt(look); cam.rotateZ(roll * q); }
        else { cam.lookAt(look); cam.rotateZ(roll); }
        ren.render(scene, cam); kmSync(dot, cam, ren.domElement);
        if (ready && ready !== 'fail' && !readyAt) readyAt = t;
        if (u >= 1 && ready && (ready === 'fail' || t - readyAt > .9)){
          if (ready === 'fail'){ if (!out){ out = 1; done(null); } return; }
          const nb = Bs.clone().normalize(), E = new THREE.Vector3(0, 1, 0).cross(nb).normalize(), No = nb.clone().cross(E).normalize(), cu = (2 * ready.km / G) / KU;
          const d = cam.position.clone().sub(Bs), ang = Math.atan2(d.dot(No.clone().negate()), d.dot(E));   // the 3D view's x is east and z is south
          const p1 = Bs.clone().addScaledVector(E, Math.cos(ang) * 24 * cu).addScaledVector(No, -Math.sin(ang) * 24 * cu).addScaledVector(nb, 22 * cu);
          dive = { t: 0, ang, r0: roll, p0: cam.position.clone(), l0: look.clone(), u0: cam.up.clone(), u1: nb, p1 };
        }
      };
      raf = requestAnimationFrame(step);
    });
    return { ang: travel.lastAng, finish(){ amb.A.fly = 0; kmSync(null); rideNote(''); ov.style.opacity = 0; page.classList.remove('flying'); setTimeout(() => { cancelAnimationFrame(raf); freeScene(scene); ren.dispose(); ren.forceContextLoss(); texs.forEach(t2 => t2.dispose()); ov.remove(); }, 900); } };
  }
  async function flyTo(to, bomP){
    if (!st) return false; const from = st.where();
    // the flight waits until the new rain map is fully built, then dives into its opening view
    st.fadeSky(0, 1.3); st.still(true);          // clouds and rain thin away first, the camera settles
    await new Promise(r => setTimeout(r, 1300)); if (!st) return false;
    const pose = st.pose();
    // the old view stays on screen until the globe has fully faded in over it, then the new map builds underneath
    let near; const nearP = new Promise(r => { near = r; });
    const builtP = Promise.all([bomP, nearP]).then(async ([b]) => { if (!b) return null; [...cache.keys()].forEach(cacheDrop); vtCache.clear(); await open(b, { lat: to.lat, lon: to.lon, name: to.name }); return st ? b : null; }).catch(() => null);
    const f = await travel({ ...from, name: from.name || null }, to, builtP, pose, () => near());
    const ok = f.ang != null && !!st; if (ok) st.arrive(f.ang);
    f.finish(); return ok;
  }
  // a short hop to a place on this map that a better-placed radar suits: glide there along the ground while the new radar loads
  // quietly, then swap maps underneath with a quick fade, keeping the same view. No trip up to the globe.
  async function hopTo(to, bomP, already){
    if (!st) return false;
    if (!already && !st.goTo(to, true)) return flyTo(to, bomP);   // already: the glide there has started (you tapped the town)   // not on this map: the globe flight
    const note = document.getElementById('r3Note'), say = t => { note.textContent = t; note.style.display = t ? '' : 'none'; };
    const b = await Promise.resolve(bomP).catch(() => null); if (!st) return false;
    if (!b || b.id === st.bid) return true;   // no better radar to switch to: stay on this map
    say(`Moving the radar to ${to.name}…`);
    const frames = b.frames.slice(-10), base = b.base + '/functions/v1/weather-radar?img=', key = 'v6' + b.id + frames[frames.length - 1].name;
    let got = 0;
    try { if (!cache.get(key)) await loadMap(b, frames, base, key, () => {}, t => { throw new Error(t); }, () => ++got); } catch { say(''); return true; }   // couldn't load it: keep the map you're on
    { const d = cache.get(key); if (d && !d.places) try { const pl = await towns(b.bounds, b.id, b.km); if (pl.length) d.places = pl; } catch {} }   // towns ready too, so they don't pop in after
    for (let i = 0; i < 80 && st && st.moving(); i++) await new Promise(r => setTimeout(r, 100));   // let the glide finish
    if (!st) return false;
    await open(b, { lat: to.lat, lon: to.lon, name: to.name }, true); say(''); return !!st;
  }
  // problems show briefly on screen (so a screenshot tells us what went wrong) instead of SkyView silently freezing
  let repAt = 0;
  function r3Report(err){
    const t = Date.now(); if (t - repAt < 4000) return; repAt = t;
    const m = typeof err === 'string' ? err : `${err && err.message || err}${err && err.stack ? ' · ' + String(err.stack).split('\n').slice(0, 2).join(' ').replace(/https?:\/\/\S+\//g, '') : ''}`;
    try { console.error('SkyView:', err); } catch {}
    let el = document.getElementById('r3Fault'); if (!el){ el = document.createElement('div'); el.id = 'r3Fault'; el.style.cssText = 'position:absolute;left:12px;right:12px;top:calc(env(safe-area-inset-top) + 150px);z-index:40;padding:10px 12px;border-radius:14px;background:rgba(180,30,50,.92);color:#fff;font:600 12.5px/1.35 system-ui;word-break:break-word'; document.getElementById('r3Page').appendChild(el); }
    el.textContent = 'SkyView hit a problem: ' + m.slice(0, 260); el.hidden = false; clearTimeout(el._t); el._t = setTimeout(() => { el.hidden = true; }, 15000);
  }
  addEventListener('error', e => { if (document.getElementById('r3Page')?.classList.contains('open') && /rain3d|three/.test(e.filename || '')) r3Report(e.error || e.message); });
  addEventListener('unhandledrejection', e => { if (document.getElementById('r3Page')?.classList.contains('open')) r3Report(e.reason); });
  function close(keepOpen){ if (!keepOpen) spaceClose(); try { const p2 = document.getElementById('r3Pop'); if (p2) p2.hidden = true; kmSync(null); clearInterval(window.__r3clk); } catch {} if (st){ st.liveOff && st.liveOff(); st.stop(); st = null; } if (!keepOpen) document.getElementById('r3Page').classList.remove('open'); }
  window.Rain3D = { space, spaceClose, follow: (hex, name) => st && st.follow(hex, name), open, close, flyTo, hopTo, goTo: (p, force) => !!(st && st.goTo(p, force)), radarId: () => st && st.bid };
})();
