// weather-obs: the latest real observation near a place, from airport weather stations (METAR) via the
// US Aviation Weather Center's public API (aviationweather.gov) — in Australia these are the Bureau's automatic stations.
// Australia uses the Bureau of Meteorology's station observations first.
// GET ?lat=-37.05&lon=143.74  →  { station, name, km, time, temp, dew, rh, wind, gust, dir, hpa, vis_km, raw } or { none: true }
// cached 10 minutes per ~0.1° square
const cache = new Map<string, { t: number; body: string }>();
const kmBetween = (a1: number, o1: number, a2: number, o2: number) => { const r = Math.PI / 180, x = (o2 - o1) * r * Math.cos((a1 + a2) / 2 * r), y = (a2 - a1) * r; return Math.hypot(x, y) * 6371; };
// Australia: the Bureau of Meteorology's state observation summaries (every automatic station, updated every 10–30 min)
const BOM_STATES = ["IDV60920", "IDN60920", "IDQ60920", "IDS60920", "IDT60920", "IDW60920", "IDD60920"];
const bomCache = new Map<string, { t: number; st: any[] }>();
async function bomState(id: string){
  const c = bomCache.get(id); if (c && Date.now() - c.t < 10 * 60e3) return c.st;
  const r = await fetch(`https://www.bom.gov.au/fwo/${id}.xml`, { headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36", "accept": "application/xml, text/xml" }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error("bom " + r.status);
  const xml = await r.text(), st: any[] = [];
  for (const m of xml.matchAll(/<station ([^>]*)>([\s\S]*?)<\/station>/g)){
    const at = (k: string) => (m[1].match(new RegExp(`${k}="([^"]*)"`)) || [])[1];
    const per = (m[2].match(/<period [^>]*time-utc="([^"]+)"[^>]*>([\s\S]*?)<\/period>/) || []);
    if (!per[1]) continue;
    const el = (k: string) => { const v = (per[2].match(new RegExp(`<element[^>]*type="${k}"[^>]*>([^<]*)<`)) || [])[1]; return v == null || v === "" ? null : +v; };
    const name = (at("description") || at("stn-name") || "").replace(/\b\w+/g, w => w[0] + w.slice(1).toLowerCase());
    st.push({ id: at("wmo-id") || at("bom-id"), name, h: +(at("stn-height") || 0), lat: +(at("lat") || NaN), lon: +(at("lon") || NaN), time: per[1], temp: el("air_temperature"), feels: el("apparent_temp"), dew: el("dew_point"), rh: el("rel-humidity"),
      wind: el("wind_spd_kmh"), gust: el("gust_kmh"), dir: el("wind_dir_deg"), hpa: el("pres") ?? el("msl_pres"), rain9: el("rainfall"), vis_km: el("vis_km") });
  }
  bomCache.set(id, { t: Date.now(), st }); return st;
}
async function bomNear(lat: number, lon: number){
  const lists = await Promise.allSettled(BOM_STATES.map(bomState)), all: any[] = [];
  lists.forEach(l => { if (l.status === "fulfilled") all.push(...l.value); });
  const best = all.filter(s => s.temp != null && isFinite(s.lat) && !/portable/i.test(s.name) && Date.now() - Date.parse(s.time) < 3 * 3600e3).map(s => ({ s, km: kmBetween(lat, lon, s.lat, s.lon) })).filter(x => x.km <= 60).sort((a, b) => (a.km + Math.max(0, a.s.h - 450) / 8) - (b.km + Math.max(0, b.s.h - 450) / 8))[0];   // mountain-top stations count as further away: they aren't typical of the towns below
  if (!best) return null;
  const s = best.s; return { station: s.id, name: s.name, km: Math.round(best.km), time: new Date(s.time).toISOString(), temp: s.temp, feels: s.feels, dew: s.dew, rh: s.rh, wind: s.wind, gust: s.gust, dir: s.dir, hpa: s.hpa != null ? Math.round(s.hpa) : null, rain9: s.rain9, vis_km: s.vis_km, source: "Bureau of Meteorology" };
}
Deno.serve(async (req) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const u = new URL(req.url), lat = +(u.searchParams.get("lat") || NaN), lon = +(u.searchParams.get("lon") || NaN);
  const head = { ...cors, "content-type": "application/json", "cache-control": "public, max-age=600" };
  const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: head });
  if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return json({ error: "lat/lon" }, 400);
  const key = `${lat.toFixed(1)},${lon.toFixed(1)}`, c = cache.get(key);
  if (c && Date.now() - c.t < 10 * 60e3) return new Response(c.body, { headers: head });
  try {
    if (lat < -9 && lat > -45 && lon > 112 && lon < 155){ try { const b = await bomNear(lat, lon); if (b){ const body = JSON.stringify(b); cache.set(key, { t: Date.now(), body }); return new Response(body, { headers: head }); } } catch (_) { /* fall back to airports */ } }
    const d = 1.0, bbox = [lat - d, lon - d, lat + d, lon + d].map(v => v.toFixed(2)).join(",");
    const r = await fetch(`https://aviationweather.gov/api/data/metar?bbox=${bbox}&format=json&hours=3`, { headers: { "user-agent": "SkyView360/Weather (skyview360.github.io)" }, signal: AbortSignal.timeout(10000) });
    if (r.status === 204) return json({ none: true });
    if (!r.ok) return json({ error: "awc " + r.status }, 502);
    const all = (await r.json()) as any[];
    const latest = new Map<string, any>();
    for (const m of all || []) { if (m.temp == null) continue; const t = Date.parse(m.reportTime || m.obsTime * 1000); const o = latest.get(m.icaoId); if (!o || t > o._t) latest.set(m.icaoId, { ...m, _t: t }); }
    const best = [...latest.values()].map(m => ({ m, km: kmBetween(lat, lon, m.lat, m.lon) })).filter(x => x.km <= 75 && Date.now() - x.m._t < 3 * 3600e3).sort((a, b) => a.km - b.km)[0];
    let body: string;
    if (!best) body = JSON.stringify({ none: true });
    else { const m = best.m, kt = (v: any) => v == null || typeof v !== "number" ? null : Math.round(v * 1.852);
      const rh = m.dewp != null ? Math.round(100 * Math.exp((17.625 * m.dewp) / (243.04 + m.dewp)) / Math.exp((17.625 * m.temp) / (243.04 + m.temp))) : null;
      const vis = typeof m.visib === "number" ? Math.round(m.visib * 1.609) : m.visib === "10+" || m.visib === "6+" ? 10 : null;
      body = JSON.stringify({ station: m.icaoId, name: (m.name || m.icaoId).replace(/,.*$/, ""), km: Math.round(best.km), time: new Date(m._t).toISOString(), temp: m.temp, dew: m.dewp, rh,
        wind: kt(m.wspd), gust: kt(m.wgst), dir: typeof m.wdir === "number" ? m.wdir : null, hpa: m.altim != null ? Math.round(m.altim) : null, vis_km: vis, raw: m.rawOb, source: "aviationweather.gov (METAR)" }); }
    cache.set(key, { t: Date.now(), body });
    return new Response(body, { headers: head });
  } catch (e) { return json({ error: String(e) }, 502); }
});
