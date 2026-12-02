// weather-flights: live aircraft for the weather app's SkyView (public ADS-B feeds, proxied because they don't allow browser requests).
// GET ?lat=&lon=&nm=      aircraft around a point, merged from adsb.fi + adsb.lol + airplanes.live (each network's volunteers see different planes).
//                         { src, t, ac: [[hex, callsign, lat, lon, altFt, speedKt, track, type, reg, onGround]] }
// GET ?route=CALLSIGN     where it flew from and is going. { route: { codes, airports: [{ iata, icao, name, city, lat, lon }] } }
// GET ?find=TEXT          find a flight anywhere by flight number (QF435 or QFA435), registration (VH-VXH) or transponder code. { ac: [...same rows], q: [what was tried] }
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const cache = new Map<string, { at: number; body: string }>();
const J = (o: unknown, s = 200) => new Response(typeof o === 'string' ? o : JSON.stringify(o), { status: s, headers: { ...cors, "content-type": "application/json", "cache-control": "no-store" } });

async function getJson(u: string, ms = 8000, init: RequestInit = {}) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(u, { ...init, signal: ac.signal, headers: { "user-agent": "weather-app (personal, low volume)", "accept": "application/json", ...(init.headers || {}) } }); if (!r.ok) throw new Error(String(r.status)); const t2 = await r.text(); if (!t2.trim()) throw new Error('empty'); return JSON.parse(t2); }
  finally { clearTimeout(t); }
}
const fromReadsb = (j: any) => (j.ac || j.aircraft || []).filter((a: any) => a.lat != null && a.lon != null).map((a: any) => [
  a.hex, (a.flight || '').trim(), +a.lat.toFixed(4), +a.lon.toFixed(4), a.alt_baro === 'ground' ? 0 : (a.alt_baro ?? a.alt_geom ?? null),
  a.gs != null ? Math.round(a.gs) : null, a.track != null ? Math.round(a.track) : (a.true_heading != null ? Math.round(a.true_heading) : null), a.t || '', a.r || '', a.alt_baro === 'ground' ? 1 : 0,
  a.seen_pos ?? a.seen ?? 0]);   // last item: seconds since its position was heard (used to keep the freshest copy, then dropped)
const apt = (a: any) => ({ iata: a.iata || '', icao: a.icao || '', name: a.name || '', city: a.location || a.city || '', country: a.countryiso2 || a.country || '', lat: +a.lat, lon: +(a.lon ?? a.lng) });

// airline flight-number prefixes (what's printed on tickets) to the codes planes broadcast
const IATA: Record<string, string> = { QF: 'QFA', JQ: 'JST', VA: 'VOZ', ZL: 'RXA', NZ: 'ANZ', SQ: 'SIA', EK: 'UAE', CX: 'CPA', QR: 'QTR', EY: 'ETD', MU: 'CES', CZ: 'CSN', CA: 'CCA', AK: 'AXM', D7: 'XAX', MH: 'MAS', GA: 'GIA', UA: 'UAL', DL: 'DAL', AA: 'AAL', TR: 'TGW', AI: 'AIC', TG: 'THA', JL: 'JAL', NH: 'ANA', KE: 'KAL', OZ: 'AAR', PR: 'PAL', FJ: 'FJI', VN: 'HVN', BA: 'BAW', LH: 'DLH', AF: 'AFR', KL: 'KLM', TK: 'THY', HA: 'HAL', AC: 'ACA', LA: 'LAN', NF: 'AVN', '3K': 'JSA', QQ: 'UTY', FD: 'AIQ', VJ: 'VJC', '5J': 'CEB', BR: 'EVA', CI: 'CAL', NX: 'AMU', HX: 'CRK', OD: 'MXD', ID: 'BTK', JT: 'LNI', WN: 'SWA', B6: 'JBU', AS: 'ASA', F9: 'FFT', NK: 'NKS', FR: 'RYR', U2: 'EZY', W6: 'WZZ', IB: 'IBE', AZ: 'ITY', LX: 'SWR', OS: 'AUA', SK: 'SAS', AY: 'FIN', EI: 'EIN', SV: 'SVA', ET: 'ETH', SA: 'SAA', KQ: 'KQA', MS: 'MSR', WY: 'OMA', GF: 'GFA', PK: 'PIA', UL: 'ALK', BG: 'BBC', '6E': 'IGO', SG: 'SEJ', UK: 'VTI', NQ: 'AJX', '7C': 'JJA', LJ: 'JNA', TW: 'TWB', ZG: 'TZP', MM: 'APJ', GK: 'JJP', BI: 'RBA', PG: 'BKP', NU: 'JTA' };
async function find(text: string) {
  const q = text.toUpperCase().replace(/[\s]/g, ''), tried: string[] = [], hits: any[] = [];
  const add = (rows: any[]) => { for (const r of rows) if (!hits.some(h => h[0] === r[0])) hits.push(r.slice(0, 10)); };
  const tryUrl = async (label: string, path: string) => { tried.push(label); for (const host of ['https://api.adsb.lol/v2', 'https://api.airplanes.live/v2', 'https://opendata.adsb.fi/api/v2']) { try { const rows = fromReadsb(await getJson(`${host}/${path}`, 6000)); add(rows); return; } catch { /* next feed */ } } };
  if (/^[0-9A-F]{6}$/.test(q)) await tryUrl('code ' + q, 'hex/' + q.toLowerCase());
  if (/^[A-Z0-9]{1,2}-?[A-Z0-9]{2,5}$/.test(q) && /[A-Z]/.test(q)) await tryUrl('registration ' + q, 'reg/' + q);
  const m = q.match(/^([A-Z0-9]{2,3}?)(\d{1,4}[A-Z]?)$/);
  if (m) { const pre = m[1], num = m[2].replace(/^0+(?=\d)/, ''); const cands = new Set<string>([q]); if (pre.length === 2 && IATA[pre]) cands.add(IATA[pre] + num); if (pre.length === 3) cands.add(pre + num);
    for (const c of cands) { if (hits.length) break; await tryUrl('flight ' + c, 'callsign/' + c); } }
  else if (/^[A-Z][A-Z0-9]{2,7}$/.test(q) && !hits.length) await tryUrl('callsign ' + q, 'callsign/' + q);
  return { ac: hits.slice(0, 8), q: tried };
}

async function lookupRoute(cs: string, lat: number, lon: number) {
  const errs: string[] = [];
  for (const host of ['https://api.adsb.lol', 'https://adsb.im']) {
    try { const j = await getJson(`${host}/api/0/routeset`, 7000, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ planes: [{ callsign: cs, lat, lng: lon }] }) });
      const r = Array.isArray(j) ? j[0] : null; if (r && r.airports && r.airports.length) return { codes: r._airport_codes_iata || '', plausible: r.plausible ?? null, airports: r.airports.map(apt), src: host };
      errs.push(host + ': no match'); } catch (e) { errs.push(host + ': ' + e); }
  }
  try { const j = await getJson(`https://vrs-standing-data.adsb.lol/routes/${cs.slice(0, 2)}/${cs}.json`, 6000);
    const aps = j._airports || j.airports; if (aps && aps.length) return { codes: j._airport_codes_iata || j.airport_codes || '', plausible: null, airports: aps.map(apt), src: 'vrs-standing-data' };
    errs.push('vrs: no airports'); } catch (e) { errs.push('vrs: ' + e); }
  return { error: errs };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const u = new URL(req.url), lat = parseFloat(u.searchParams.get("lat") || ""), lon = parseFloat(u.searchParams.get("lon") || "");
  const findQ = (u.searchParams.get("find") || '').slice(0, 12);
  if (findQ) { const key = 'f:' + findQ.toUpperCase(), hit = cache.get(key); if (hit && Date.now() - hit.at < 8000) return J(hit.body);
    const body = JSON.stringify(await find(findQ)); cache.set(key, { at: Date.now(), body }); return J(body); }
  const route = (u.searchParams.get("route") || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
  if (route) {
    const key = 'r:' + route, hit = cache.get(key);
    if (hit && Date.now() - hit.at < 30 * 60e3) return J(hit.body);
    const r = await lookupRoute(route, isNaN(lat) ? 0 : lat, isNaN(lon) ? 0 : lon);
    const body = JSON.stringify('error' in r ? { route: null, why: r.error } : { route: r }); if (!('error' in r)) cache.set(key, { at: Date.now(), body }); return J(body);
  }
  const nm = Math.max(10, Math.min(250, parseFloat(u.searchParams.get("nm") || "100") || 100));
  if (isNaN(lat) || isNaN(lon)) return J({ error: "lat/lon" }, 400);
  const key = `${lat.toFixed(2)},${lon.toFixed(2)},${Math.round(nm)}`, hit = cache.get(key);
  if (hit && Date.now() - hit.at < 8000) return J(hit.body);
  const R = Math.round(nm);
  // ask the three community networks at once and merge: a plane heard by any of them shows, using the freshest position
  const feeds: [string, string][] = [
    ["adsb.fi", `https://opendata.adsb.fi/api/v2/lat/${lat}/lon/${lon}/dist/${R}`],
    ["adsb.lol", `https://api.adsb.lol/v2/lat/${lat}/lon/${lon}/dist/${R}`],
    ["airplanes.live", `https://api.airplanes.live/v2/point/${lat}/${lon}/${R}`],
  ];
  const res = await Promise.allSettled(feeds.map(([, url]) => getJson(url, 6000).then(fromReadsb)));
  const merged = new Map<string, any[]>(), used: string[] = [], errs: string[] = [], counts: Record<string, number> = {};
  res.forEach((r, i) => { const name = feeds[i][0];
    if (r.status !== 'fulfilled'){ errs.push(`${name}: ${r.reason}`); return; }
    used.push(name); counts[name] = r.value.length;
    for (const row of r.value){ const o = merged.get(row[0]); if (!o || (row[10] ?? 99) < (o[10] ?? 99)) merged.set(row[0], row); } });
  if (used.length){
    const ac = [...merged.values()].map(r => r.slice(0, 10));
    const body = JSON.stringify({ src: used.join(' + '), counts, t: Date.now(), ac });
    cache.set(key, { at: Date.now(), body }); if (cache.size > 300) cache.delete(cache.keys().next().value!);
    return J(body);
  }
  // all three down: OpenSky as a last resort
  try { const d = nm / 60, dl = d / Math.cos(lat * Math.PI / 180);
    const j = await getJson(`https://opensky-network.org/api/states/all?lamin=${lat - d}&lomin=${lon - dl}&lamax=${lat + d}&lomax=${lon + dl}`);
    const ac = (j.states || []).filter((s: any) => s[5] != null && s[6] != null).map((s: any) => [s[0], (s[1] || '').trim(), +s[6].toFixed(4), +s[5].toFixed(4), s[7] != null ? Math.round(s[7] * 3.281) : null, s[9] != null ? Math.round(s[9] * 1.944) : null, s[10] != null ? Math.round(s[10]) : null, '', '', s[8] ? 1 : 0]);
    const body = JSON.stringify({ src: 'OpenSky', t: Date.now(), ac }); cache.set(key, { at: Date.now(), body }); return J(body);
  } catch (e) { errs.push(`OpenSky: ${e}`); }
  return J({ error: "no feed", errs }, 502);
});
