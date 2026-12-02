// weather-warnings: current Bureau of Meteorology warnings for a state, from BoM's public RSS warning feed
// (https://www.bom.gov.au/fwo/IDZ000xx.warnings_<state>.xml). Titles and links only; the app links back to BoM for the full text.
// GET ?state=vic  →  { state, items: [{ title, link, issued }], fetched }   (cached 5 minutes)
const FEED: Record<string, string> = { nsw: "IDZ00054.warnings_nsw.xml", act: "IDZ00054.warnings_nsw.xml", nt: "IDZ00055.warnings_nt.xml", qld: "IDZ00056.warnings_qld.xml",
  sa: "IDZ00057.warnings_sa.xml", tas: "IDZ00058.warnings_tas.xml", vic: "IDZ00059.warnings_vic.xml", wa: "IDZ00060.warnings_wa.xml" };
const cache = new Map<string, { t: number; body: string }>();
const unxml = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
Deno.serve(async (req) => {
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const st = (new URL(req.url).searchParams.get("state") || "").toLowerCase(), file = FEED[st];
  const head = { ...cors, "content-type": "application/json", "cache-control": "public, max-age=300" };
  const json = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: head });
  if (!file) return json({ error: "state" }, 400);
  const c = cache.get(file); if (c && Date.now() - c.t < 5 * 60e3) return new Response(c.body, { headers: head });
  try {
    const r = await fetch("https://www.bom.gov.au/fwo/" + file, { headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36", "accept": "application/rss+xml, application/xml, text/xml" }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) return json({ error: "bom " + r.status }, 502);
    const xml = await r.text();
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(m => {
      const g = (k: string) => unxml((m[1].match(new RegExp(`<${k}>([\\s\\S]*?)</${k}>`)) || [])[1] || "");
      return { title: g("title"), link: g("link"), issued: g("pubDate") };
    }).filter(i => i.title).slice(0, 30);
    const body = JSON.stringify({ state: st, items, fetched: new Date().toISOString(), source: "Bureau of Meteorology" });
    cache.set(file, { t: Date.now(), body });
    return new Response(body, { headers: head });
  } catch (e) { return json({ error: String(e) }, 502); }
});
