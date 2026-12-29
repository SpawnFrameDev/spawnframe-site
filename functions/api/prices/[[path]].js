// Hourly WoW Forever auction house prices from Blizzard's snapshots, for the GoldCraft Companion and the
// market pages. Written to KV (PRICES_KV) every half hour by github.com/SpawnFrameDev/goldcraft-prices.
//
//   /api/prices/status.json                    per region and house: market, when it was last seen, items
//   /api/prices/{us|eu}/{Normal|PvP|RP|RPPvP}.json     that ruleset's three houses, latest numbers
//   /api/prices/{us|eu}/day/{day}.json[?ruleset=Normal]  one finished day (days since 1970)
//   /api/prices/reference.json                 a few hundred prices per house, for the upload ruleset check
//
// Item numbers: latest [lowest, depth price, quantity, listings, sold since the previous snapshot, hours
// between them]; day [median lowest, median quantity, sold that day, hours covered].
// Shown to players for free; this is not a raw data feed (Blizzard API terms 2(i)).
const RULESETS = ["Normal", "PvP", "RP", "RPPvP"];
// Ready-made answers (2026-12-29): the price job also saves each ruleset's answer as it is sent
// (api:{region}:{ruleset}, and api:{region}:day:{day}[:{ruleset}] for finished days), so a request that
// isn't in this data centre's cache sends that text instead of unpacking the 2.1 MB latest:{region} and
// building the answer, which was most of the work Cloudflare allows and failed ("exceeded resources") 19
// times on Dec 28. Without a ready-made answer (before the job's first run), the old way still works.
// Ready answers are also kept in this worker's memory for 2 minutes.
const READY = new Map();
async function ready(env, key) {
  const m = READY.get(key);
  if (m && Date.now() - m.at < 120000) return m.text;
  const text = await env.PRICES_KV.get(key, "text");
  if (text) READY.set(key, { at: Date.now(), text });
  return text;
}
function readyResponse(text, maxAge) {
  return new Response(text, { status: 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${maxAge}` } });
}

export async function onRequest({ request, params, env, waitUntil }) {
  const parts = (params.path || []).filter(Boolean);
  const cache = caches.default;
  // cache by the path (and ?ruleset= where it counts), never the whole address: made-up query strings
  // would otherwise skip the cache and read 1.8 MB from KV every time (security review, 2026-12-10)
  const url = new URL(request.url);
  const rsParam = url.searchParams.get("ruleset");
  const cacheKey = new Request(url.origin + url.pathname + (parts[1] === "day" && RULESETS.includes(rsParam) ? "?ruleset=" + rsParam : ""));
  const hit = await cache.match(cacheKey);
  if (hit) return hit;
  if (!env.PRICES_KV) return json({ error: "not configured" }, 503, 0);

  let body = null, maxAge = 600;
  if (parts.length === 1 && parts[0] === "reference.json") {
    // A small sample per house for the database's ruleset check (2026-12-14): an upload labelled with
    // one ruleset whose prices clearly match another ruleset's house was set to the wrong ruleset in
    // GoldCraftForever, and is refused there (goldcraft-companion migration 20261214160000). Per house:
    // the REF_ITEMS items with the most listed (5+ listed), lowest price now. Fetched every 30 minutes.
    const REF_ITEMS = 400;
    body = { v: 1, t: 0, houses: {} };
    for (const region of ["us", "eu"]) {
      const l = await env.PRICES_KV.get(`latest:${region}`, "json");
      if (!l) continue;
      body.t = Math.max(body.t, l.t || 0);
      for (const [hid, h] of Object.entries(l.houses || {})) {
        const m = (l.map || {})[hid];
        if (!m || !m.market || Date.now() / 1000 - (h.t || 0) > 6 * 3600) continue;  // only recent snapshots
        const rows = Object.entries(h.items || {}).filter(([, v]) => v[0] > 0 && v[2] >= 5)
          .sort((a, b) => b[1][2] - a[1][2]).slice(0, REF_ITEMS);
        body.houses[`${region.toUpperCase()}:${m.market}`] = Object.fromEntries(rows.map(([i, v]) => [i, v[0]]));
      }
    }
    maxAge = 1800;
  } else if (parts.length === 1 && parts[0] === "status.json") {
    body = { v: 1, regions: {} };
    for (const region of ["us", "eu"]) {
      const l = await env.PRICES_KV.get(`latest:${region}`, "json");
      if (!l) continue;
      body.regions[region] = { t: l.t, houses: Object.fromEntries(Object.entries(l.houses).map(([hid, h]) =>
        [hid, { market: (l.map[hid] || {}).market || null, verified: !!(l.map[hid] || {}).verified, name: h.name, t: h.t, items: Object.keys(h.items).length }])) };
    }
    // the market pages' saved copies, per game market: when saved, how many prices (2026-12-14)
    body.market = await env.PRICES_KV.get("market:status", "json");
  } else if (parts.length === 2 && /^(us|eu)$/.test(parts[0]) && /^(Normal|PvP|RP|RPPvP)\.json$/.test(parts[1])) {
    const region = parts[0], rs = parts[1].replace(".json", "");
    const text = await ready(env, `api:${region}:${rs}`);
    if (text) { const res = readyResponse(text, maxAge); waitUntil(cache.put(cacheKey, res.clone())); return res; }
    const l = await env.PRICES_KV.get(`latest:${region}`, "json");
    if (!l) return json({ error: "no data yet" }, 404, 60);
    body = { v: 1, region, ruleset: rs, t: l.t, houses: {} };
    for (const [hid, h] of Object.entries(l.houses)) {
      const m = (l.map[hid] || {}).market || "";
      const [r, side] = m.split(":");
      if (r === rs) body.houses[side] = { id: Number(hid), verified: !!l.map[hid].verified, t: h.t, items: h.items };
    }
  } else if (parts.length === 3 && /^(us|eu)$/.test(parts[0]) && parts[1] === "day" && /^\d{5}\.json$/.test(parts[2])) {
    const region = parts[0], day = parts[2].replace(".json", "");
    const text = await ready(env, `api:${region}:day:${day}` + (rsParam && RULESETS.includes(rsParam) ? ":" + rsParam : ""));
    if (text) { const res = readyResponse(text, 86400 * 7); waitUntil(cache.put(cacheKey, res.clone())); return res; }
    const d = await env.PRICES_KV.get(`day:${region}:${day}`, "json");
    if (!d) return json({ error: "no data for that day" }, 404, 600);
    const rs = rsParam;
    body = { v: 1, region, day: d.day, houses: {} };
    for (const [hid, items] of Object.entries(d.houses)) {
      const m = (d.map[hid] || {}).market || `house:${hid}`;
      if (rs && RULESETS.includes(rs) && !m.startsWith(rs + ":")) continue;
      body.houses[m] = { id: Number(hid), items };
    }
    maxAge = 86400 * 7; // a finished day never changes
  } else {
    return json({ error: "not found" }, 404, 3600);
  }
  const res = json(body, 200, maxAge);
  waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}

function json(obj, status, maxAge) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": `public, max-age=${maxAge}`},
  });
}
