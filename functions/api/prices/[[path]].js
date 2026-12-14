// Hourly WoW Forever auction house prices from Blizzard's snapshots, for the GoldCraft Companion and the
// market pages. Written to KV (PRICES_KV) every half hour by github.com/SpawnFrameDev/goldcraft-prices.
//
//   /api/prices/status.json                    per region and house: market, when it was last seen, items
//   /api/prices/{us|eu}/{Normal|PvP|RP|RPPvP}.json     that ruleset's three houses, latest numbers
//   /api/prices/{us|eu}/day/{day}.json[?ruleset=Normal]  one finished day (days since 1970)
//
// Item numbers: latest [lowest, depth price, quantity, listings, sold since the previous snapshot, hours
// between them]; day [median lowest, median quantity, sold that day, hours covered].
// Shown to players for free; this is not a raw data feed (Blizzard API terms 2(i)).
const RULESETS = ["Normal", "PvP", "RP", "RPPvP"];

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
  if (parts.length === 1 && parts[0] === "status.json") {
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
