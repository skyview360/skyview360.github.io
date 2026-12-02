// weather-forecast: a backup route for forecasts used by the Weather app and SkyView360.
// The apps ask Open-Meteo directly first. If that fails (down, or the free daily limit for that connection is used up),
// they ask here with the same query (?q=<the Open-Meteo query string>):
//   1. a cached answer for the same request (10 minutes), else
//   2. Open-Meteo, from this server, else
//   3. MET Norway (api.met.no, CC BY 4.0), converted to Open-Meteo's layout for the variables the apps use.
// The response says where it came from in the x-wx-source header and a `source` field, so the apps can credit it.
// Values MET Norway doesn't provide (e.g. visibility) come back as null: nothing is made up. Apparent temperature is
// worked out from MET's temperature, humidity and wind with the Bureau of Meteorology formula; is_day, sunrise and sunset
// from the sun's position.
import { createClient } from "npm:@supabase/supabase-js@2";
import tzlookup from "npm:tz-lookup@6.1.25";

const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Expose-Headers": "x-wx-source, x-wx-cached" };
const TTL = 10 * 60e3;
const UA = "SkyView360/1.0 (https://skyview360.github.io; admin@nolimitshealthclubs.com.au)";
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const mem = new Map<string, { at: number; src: string; body: unknown }>();

const json = (body: unknown, src: string, cached = false, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json", "Cache-Control": "public, max-age=300", "x-wx-source": src, "x-wx-cached": cached ? "1" : "0" } });

// ---------- sun (after suncalc) ----------
const rad = Math.PI / 180, dayMs = 864e5, J1970 = 2440588, J2000 = 2451545, ob = rad * 23.4397;
const toDays = (ms: number) => ms / dayMs - 0.5 + J1970 - J2000;
const fromJ = (j: number) => (j + 0.5 - J1970) * dayMs;
const M_ = (d: number) => rad * (357.5291 + 0.98560028 * d);
const L_ = (M: number) => M + rad * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M)) + rad * 102.9372 + Math.PI;
const dec_ = (L: number) => Math.asin(Math.sin(ob) * Math.sin(L));
function sunAlt(ms: number, lat: number, lon: number){
  const d = toDays(ms), M = M_(d), L = L_(M), dec = dec_(L), ra = Math.atan2(Math.sin(L) * Math.cos(ob), Math.cos(L));
  const H = rad * (280.16 + 360.9856235 * d) + lon * rad - ra, phi = lat * rad;
  return Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H)) / rad;
}
function sunTimes(noonMs: number, lat: number, lon: number){   // noonMs: around local midday of that day
  const lw = -lon * rad, phi = lat * rad, d = toDays(noonMs), n = Math.round(d - 0.0009 - lw / (2 * Math.PI));
  const ds = 0.0009 + lw / (2 * Math.PI) + n, M = M_(ds), L = L_(M), dec = dec_(L), Jnoon = J2000 + ds + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
  const c = (Math.sin(-0.833 * rad) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
  if (c < -1 || c > 1) return null;   // polar day or night
  const w = Math.acos(c), Jset = J2000 + (0.0009 + (w + lw) / (2 * Math.PI) + n) + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
  return { rise: fromJ(Jnoon - (Jset - Jnoon)), set: fromJ(Jset) };
}

// ---------- local time ----------
function zoneOf(lat: number, lon: number){ try { return tzlookup(lat, lon) as string; } catch { return "UTC"; } }
function localParts(ms: number, tz: string){
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, iso: `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`, off: (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - Math.floor(ms / 60000) * 60000) / 1000 };
}

// ---------- MET Norway → WMO weather codes ----------
function wmo(sym?: string){
  if (!sym) return null; const s = sym.replace(/_(day|night|polartwilight)$/, "");
  if (s.includes("thunder")) return 95;
  const T: Record<string, number> = { clearsky: 0, fair: 1, partlycloudy: 2, cloudy: 3, fog: 45,
    lightrain: 61, rain: 63, heavyrain: 65, lightrainshowers: 80, rainshowers: 81, heavyrainshowers: 82,
    lightsleet: 66, sleet: 67, heavysleet: 67, lightsleetshowers: 85, sleetshowers: 85, heavysleetshowers: 86,
    lightsnow: 71, snow: 73, heavysnow: 75, lightsnowshowers: 85, snowshowers: 85, heavysnowshowers: 86 };
  return T[s] ?? null;
}
const SEV = (c: number | null) => c == null ? -1 : c === 95 ? 100 : c >= 71 && c <= 86 && c !== 80 && c !== 81 && c !== 82 ? 90 : c === 65 || c === 82 ? 80 : c === 63 || c === 81 ? 70 : c === 61 || c === 80 ? 60 : c === 66 || c === 67 ? 75 : c === 45 ? 30 : c;
const appT = (t: number, rh: number, ws: number) => { const e = rh / 100 * 6.105 * Math.exp(17.27 * t / (237.7 + t)); return Math.round((t + 0.33 * e - 0.7 * ws - 4) * 10) / 10; };   // BoM apparent temperature (ws in m/s)
const r1 = (v: number | null | undefined) => v == null || Number.isNaN(v) ? null : Math.round(v * 10) / 10;

async function metFor(lat: number, lon: number, want: { current: string[]; hourly: string[]; daily: string[]; days: number }){
  const key = `met:${lat.toFixed(2)},${lon.toFixed(2)}`;
  let met = await cacheGet(key);
  if (!met){
    const r = await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`, { headers: { "User-Agent": UA } });
    if (!r.ok) throw new Error("met " + r.status);
    met = await r.json(); await cachePut(key, "met-norway", met);
  }
  const ts = ((met as any).properties?.timeseries || []) as any[]; if (!ts.length) throw new Error("met empty");
  const tz = zoneOf(lat, lon), now = Date.now();
  const hourlyTs = ts.filter(t => t.data.next_1_hours);   // MET's hourly steps (about 2½ days); later steps are 6-hourly and aren't stretched into fake hours
  const val = (t: any, name: string): number | null => {
    const d = t.data.instant.details || {}, n1 = t.data.next_1_hours || t.data.next_6_hours || {}, ms = Date.parse(t.time);
    switch (name){
      case "temperature_2m": return r1(d.air_temperature);
      case "relative_humidity_2m": return d.relative_humidity == null ? null : Math.round(d.relative_humidity);
      case "dew_point_2m": return r1(d.dew_point_temperature);
      case "apparent_temperature": return d.air_temperature == null || d.relative_humidity == null || d.wind_speed == null ? null : appT(d.air_temperature, d.relative_humidity, d.wind_speed);
      case "wind_speed_10m": return d.wind_speed == null ? null : r1(d.wind_speed * 3.6);
      case "wind_gusts_10m": return d.wind_speed_of_gust == null ? null : r1(d.wind_speed_of_gust * 3.6);
      case "wind_direction_10m": return d.wind_from_direction == null ? null : Math.round(d.wind_from_direction);
      case "cloud_cover": return d.cloud_area_fraction == null ? null : Math.round(d.cloud_area_fraction);
      case "cloud_cover_low": return d.cloud_area_fraction_low == null ? null : Math.round(d.cloud_area_fraction_low);
      case "cloud_cover_mid": return d.cloud_area_fraction_medium == null ? null : Math.round(d.cloud_area_fraction_medium);
      case "cloud_cover_high": return d.cloud_area_fraction_high == null ? null : Math.round(d.cloud_area_fraction_high);
      case "pressure_msl": return r1(d.air_pressure_at_sea_level);
      case "uv_index": return r1(d.ultraviolet_index_clear_sky);
      case "precipitation": case "rain": return n1.details?.precipitation_amount == null ? null : r1(n1.details.precipitation_amount / (t.data.next_1_hours ? 1 : 6));
      case "precipitation_probability": return n1.details?.probability_of_precipitation == null ? null : Math.round(n1.details.probability_of_precipitation);
      case "weather_code": return wmo(n1.summary?.symbol_code);
      case "is_day": return sunAlt(ms, lat, lon) > -0.833 ? 1 : 0;
      default: return null;   // not provided by MET Norway
    }
  };
  const out: any = { latitude: lat, longitude: lon, timezone: tz, timezone_abbreviation: "", utc_offset_seconds: localParts(now, tz).off, elevation: (met as any).geometry?.coordinates?.[2] ?? null, source: "MET Norway" };
  if (want.current.length){
    const cur = ts.reduce((a, t) => Math.abs(Date.parse(t.time) - now) < Math.abs(Date.parse(a.time) - now) ? t : a, ts[0]);
    out.current = { time: localParts(Math.floor(now / 9e5) * 9e5, tz).iso, interval: 900 };
    for (const v of want.current) out.current[v] = v === "is_day" ? (sunAlt(now, lat, lon) > -0.833 ? 1 : 0) : val(cur, v);
  }
  if (want.hourly.length){
    const hs = hourlyTs.filter(t => Date.parse(t.time) > now - 3 * 36e5);
    out.hourly = { time: hs.map(t => localParts(Date.parse(t.time), tz).iso) };
    for (const v of want.hourly) out.hourly[v] = hs.map(t => val(t, v));
  }
  if (want.daily.length){
    const days: string[] = [], by = new Map<string, any[]>();
    for (const t of ts){ const k = localParts(Date.parse(t.time), tz).day; if (!by.has(k)){ by.set(k, []); days.push(k); } by.get(k)!.push(t); }
    const today = localParts(now, tz).day, list = days.filter(d => d >= today).slice(0, want.days);
    out.daily = { time: list };
    for (const v of want.daily) out.daily[v] = list.map(day => {
      const g = by.get(day)!, temps = g.map(t => t.data.instant.details?.air_temperature).filter((x: any) => x != null);
      const six = g.map(t => t.data.next_6_hours).filter(Boolean), one = g.map(t => t.data.next_1_hours).filter(Boolean);
      const midday = Date.parse(day + "T12:00:00Z") - localParts(Date.parse(day + "T12:00:00Z"), tz).off * 1000;
      switch (v){
        case "temperature_2m_max": { const mx = [...temps, ...six.map((s: any) => s.details?.air_temperature_max).filter((x: any) => x != null)]; return mx.length ? r1(Math.max(...mx)) : null; }
        case "temperature_2m_min": { const mn = [...temps, ...six.map((s: any) => s.details?.air_temperature_min).filter((x: any) => x != null)]; return mn.length ? r1(Math.min(...mn)) : null; }
        case "precipitation_sum": case "rain_sum": {   // hourly amounts where MET has them, else its 6-hour blocks (each counted once)
          if (one.length >= 20) return r1(one.reduce((s: number, x: any) => s + (x.details?.precipitation_amount || 0), 0));
          const blocks = g.filter(t => t.data.next_6_hours && new Date(t.time).getUTCHours() % 6 === 0); return blocks.length ? r1(blocks.reduce((s: number, t: any) => s + (t.data.next_6_hours.details?.precipitation_amount || 0), 0)) : null; }
        case "precipitation_probability_max": { const p = [...one, ...six].map((x: any) => x.details?.probability_of_precipitation).filter((x: any) => x != null); return p.length ? Math.round(Math.max(...p)) : null; }
        case "weather_code": { const codes = [...one, ...six].map((x: any) => wmo(x.summary?.symbol_code)).filter((x: any) => x != null) as number[]; return codes.length ? codes.reduce((a, c) => SEV(c) > SEV(a) ? c : a, codes[0]) : null; }
        case "uv_index_max": { const u = g.map(t => t.data.instant.details?.ultraviolet_index_clear_sky).filter((x: any) => x != null); return u.length ? r1(Math.max(...u)) : null; }
        case "sunrise": { const s = sunTimes(midday, lat, lon); return s ? localParts(s.rise, tz).iso : null; }
        case "sunset": { const s = sunTimes(midday, lat, lon); return s ? localParts(s.set, tz).iso : null; }
        case "wind_speed_10m_max": { const w = g.map(t => t.data.instant.details?.wind_speed).filter((x: any) => x != null); return w.length ? r1(Math.max(...w) * 3.6) : null; }
        case "wind_gusts_10m_max": { const w = g.map(t => t.data.instant.details?.wind_speed_of_gust).filter((x: any) => x != null); return w.length ? r1(Math.max(...w) * 3.6) : null; }
        default: return null;
      }
    });
  }
  return out;
}

// ---------- cache ----------
async function cacheGet(key: string){
  const m = mem.get(key); if (m && Date.now() - m.at < TTL) return m.body;
  try { const { data } = await sb.from("wx_forecast_cache").select("body,at,source").eq("key", key).maybeSingle();
    if (data && Date.now() - Date.parse(data.at) < TTL){ mem.set(key, { at: Date.parse(data.at), src: data.source, body: data.body }); return data.body; } } catch { /* cache is optional */ }
  return null;
}
async function cachePut(key: string, src: string, body: unknown){
  mem.set(key, { at: Date.now(), src, body }); if (mem.size > 400) mem.delete(mem.keys().next().value!);
  try { await sb.from("wx_forecast_cache").upsert({ key, source: src, body, at: new Date().toISOString() }); } catch { /* ignore */ }
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const q = new URL(req.url).searchParams.get("q") || "";
  const p = new URLSearchParams(q);
  const lats = (p.get("latitude") || "").split(",").map(Number), lons = (p.get("longitude") || "").split(",").map(Number);
  if (!lats.length || lats.length !== lons.length || lats.length > 60 || lats.some(v => !isFinite(v) || Math.abs(v) > 90) || lons.some(v => !isFinite(v) || Math.abs(v) > 180))
    return json({ error: true, reason: "latitude/longitude missing or invalid (max 60 places)" }, "none", false, 400);
  // only forecast variables are passed on; nothing else from the caller reaches Open-Meteo
  const allowed = ["latitude", "longitude", "current", "hourly", "daily", "minutely_15", "forecast_minutely_15", "timezone", "forecast_days", "past_days", "wind_speed_unit", "temperature_unit", "precipitation_unit", "models"];
  const clean = new URLSearchParams(); for (const k of allowed) if (p.has(k)) clean.set(k, p.get(k)!.slice(0, 800));
  const key = "om:" + clean.toString();
  const forceMet = new URL(req.url).searchParams.get("src") === "met";   // for testing the backup path
  if (!forceMet){
  const hit = mem.get(key) && Date.now() - mem.get(key)!.at < TTL ? mem.get(key)! : null;
  if (hit) return json(hit.body, hit.src, true);
  const c = await cacheGet(key); if (c) return json(c, (mem.get(key) || { src: "open-meteo" }).src, true);
  // 1) Open-Meteo from here
  try {
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), 8000);
    const r = await fetch("https://api.open-meteo.com/v1/forecast?" + clean.toString(), { signal: ac.signal }); clearTimeout(to);
    if (r.ok){ const body = await r.json(); await cachePut(key, "open-meteo", body); return json(body, "open-meteo"); }
  } catch { /* fall through to MET Norway */ }
  }
  // 2) MET Norway, converted
  try {
    const list = (v: string | null) => (v || "").split(",").map(s => s.trim()).filter(Boolean);
    const want = { current: list(p.get("current")), hourly: list(p.get("hourly")), daily: list(p.get("daily")), days: Math.max(1, Math.min(10, +(p.get("forecast_days") || 7))) };
    const outs = [];
    for (let i = 0; i < lats.length; i += 6) outs.push(...await Promise.all(lats.slice(i, i + 6).map((la, k) => metFor(la, lons[i + k], want))));   // gently: 6 at a time
    const body = outs.length === 1 ? outs[0] : outs;
    if (!forceMet) await cachePut(key, "met-norway", body);
    return json(body, "met-norway");
  } catch (e){
    return json({ error: true, reason: "No forecast source is answering right now: " + (e as Error).message }, "none", false, 503);
  }
});
