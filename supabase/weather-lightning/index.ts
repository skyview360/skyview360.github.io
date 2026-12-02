// weather-lightning: real detected lightning strikes around a place, for SkyView. Uses whichever provider has a key set in
// Supabase → Edge Functions → Secrets:  XWEATHER_ID + XWEATHER_SECRET (Xweather, free plan includes lightning)  or  WEATHERBIT_KEY (paid plans).
// GET ?lat=-37.05&lon=143.74  →  { src, at, strikes: [[lat, lon, secondsAgo, cloudToGround 1|0]] }  or { none: true, why }
// Answers are kept 2 minutes per ~0.5° square so repeat looks don't use up the provider's allowance.
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const cache = new Map<string, { t: number; body: string }>();
const head = { ...cors, "content-type": "application/json", "cache-control": "public, max-age=60" };
const json = (o: unknown, s = 200) => new Response(typeof o === "string" ? o : JSON.stringify(o), { status: s, headers: head });

async function xweather(lat: number, lon: number, id: string, secret: string) {
  const u = `https://data.api.xweather.com/lightning/closest?p=${lat.toFixed(3)},${lon.toFixed(3)}&radius=200km&limit=1000&from=-15minutes&client_id=${encodeURIComponent(id)}&client_secret=${encodeURIComponent(secret)}`;
  const r = await fetch(u, { signal: AbortSignal.timeout(10000) }); const j = await r.json();
  if (!j.success && j.error && j.error.code !== "warn_no_data") throw new Error("xweather " + (j.error.code || r.status) + ": " + (j.error.description || ""));
  const now = Date.now() / 1000;
  return (j.response || []).map((s: any) => { const loc = s.loc || {}, ob = s.ob || {}, t = ob.timestamp ?? (ob.dateTimeISO ? Date.parse(ob.dateTimeISO) / 1000 : now);
    const type = (ob.pulse && ob.pulse.type) || ob.type || ""; return [+(+loc.lat).toFixed(4), +(+(loc.long ?? loc.lon)).toFixed(4), Math.max(0, Math.round(now - t)), /cg/i.test(type) ? 1 : 0]; })
    .filter((s: number[]) => isFinite(s[0]) && isFinite(s[1]));
}
async function weatherbit(lat: number, lon: number, key: string) {
  const u = `https://api.weatherbit.io/v2.0/current/lightning?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}&search_distance_km=75&search_mins=30&limit=500&sort=time&key=${encodeURIComponent(key)}`;
  const r = await fetch(u, { signal: AbortSignal.timeout(10000) }); if (r.status === 204) return [];
  if (!r.ok) throw new Error("weatherbit " + r.status + " " + (await r.text()).slice(0, 120));
  const j = await r.json();
  return (j.lightning || []).map((s: any) => [+(+s.lat).toFixed(4), +(+s.lon).toFixed(4), Math.round((s.past_mins ?? 0) * 60), /cg|ground/i.test(s.type || "") ? 1 : 0]);
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const u = new URL(req.url), lat = +(u.searchParams.get("lat") || NaN), lon = +(u.searchParams.get("lon") || NaN);
  if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return json({ error: "lat/lon" }, 400);
  const XI = Deno.env.get("XWEATHER_ID"), XS = Deno.env.get("XWEATHER_SECRET"), WB = Deno.env.get("WEATHERBIT_KEY");
  if (!(XI && XS) && !WB) return json({ none: true, why: "no lightning key set" });
  const key = `${(Math.round(lat * 2) / 2).toFixed(1)},${(Math.round(lon * 2) / 2).toFixed(1)}`, c = cache.get(key);
  if (c && Date.now() - c.t < 120e3) return json(c.body);
  const errs: string[] = [];
  for (const [src, go] of [["Xweather", XI && XS ? () => xweather(lat, lon, XI, XS) : null], ["Weatherbit", WB ? () => weatherbit(lat, lon, WB) : null]] as [string, null | (() => Promise<number[][]>)][]) {
    if (!go) continue;
    try { const strikes = await go(); const body = JSON.stringify({ src, at: new Date().toISOString(), strikes }); cache.set(key, { t: Date.now(), body }); if (cache.size > 200) cache.delete(cache.keys().next().value!); return json(body); }
    catch (e) { errs.push(String(e)); }
  }
  return json({ error: "no lightning", errs }, 502);
});
