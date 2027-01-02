// Public market pages: spawnframe.dev/goldcraft/market/ and /goldcraft/market/<profession>/.
// Since 2026-12-15 every house's prices come from Blizzard's auction house snapshot, with a player's
// shared scan used where it's newer (merged by the price job, goldcraft-prices tools/market.py). The direct
// Supabase path below is only a last resort and holds players' prices alone; such a page says so.
// Built on request from the GoldCraft Companion's shared auction house numbers (public_market() in
// Supabase: prices, usual prices and sales a day, nothing about any player), cached for 3 hours.
// The maths follows GoldCraftForever's own rules: a price counts at most 1.6x its usual price, items
// only a few people list and nobody's seen buying are left out, profit buys every material at today's
// price or from a vendor (whichever is cheaper), after the auction house cut (5%, Neutral 15%).
import RECIPES from "../../_lib/recipes.js";
import { HEADER, FOOTER } from "../../_lib/chrome.js";
import { MARKETS, DEFAULT_MARKET, BY_MARKET, housesOf } from "../../_lib/markets.js";
import { INTRO, PRODUCT, ENCHANT_MATS } from "../../_lib/profcopy.js";
// the shared header and footer change the page too: part of the cache key
const CHROME_V = (() => { let h = 0; for (const c of HEADER + FOOTER) h = (h * 31 + c.charCodeAt(0)) | 0; return (h >>> 0).toString(36); })();

const SUPABASE = "https://xdvellqxqjttokqttoss.supabase.co";
const KEY = "sb_publishable_7c7qeppwded9w-zod4ex6Q_5Ds6L5t6"; // public key: it can only call public functions
const CACHE_SECONDS = 20 * 60; // was 3 h: a page must never look fresher than it is (2026-12-15)
const TEMPLATE = "23"; // bump when the page design changes, so cached pages are rebuilt at once
const CSS_V = "13543e7b"; // tools/stamp.py keeps this in step with goldcraft/market.css
const MOTION_V = "dcaf6eb5"; // goldcraft/motion.css, kept in step by tools/stamp.py
const MOTION_JS_V = "498f1042"; // /motion.js
const EVENTS_V = "8653d3ff"; // /events.js
const CONSENT_V = "7fc6fb93"; // /consent.js
const MARKET_JS_V = "e7c12871"; // goldcraft/market.js
const SHARE = 0.2;      // gold a day assumes you sell 20% of what the house sells a day (as the addon does)
const ODD_HIGH = 1.6;
const THIN = 5;
const LONG_CD = 20 * 3600; // a cooldown of about a day or more: not something most players can repeat (2026-12-14)

const slug = (p) => p.toLowerCase().replace(/[^a-z]+/g, "-");
const GATHERED = RECIPES.gathered || {};
const PROFS = [...new Set([...Object.keys(RECIPES.professions), ...Object.keys(GATHERED)])].sort();
const BY_SLUG = Object.fromEntries(PROFS.map((p) => [slug(p), p]));

export async function onRequest(context) {
  const { request, params } = context;
  const url = new URL(request.url);
  const parts = (params.path || []).filter(Boolean);
  if (parts.length > 1 || (parts.length === 1 && !BY_SLUG[parts[0]])) return notFound();
  if (!url.pathname.endsWith("/")) return Response.redirect(url.origin + url.pathname + "/", 301);
  const prof = parts.length ? BY_SLUG[parts[0]] : null;
  const pick = chooseMarket(request, url);
  const market = pick.market;

  const cache = caches.default;
  const key = new Request(url.origin + url.pathname + "?m=" + market.slug + (pick.explicit ? "1" : "0") + "&t=" + TEMPLATE + CSS_V + MOTION_V + MOTION_JS_V + MARKET_JS_V + EVENTS_V + CONSENT_V + CHROME_V);
  let res = await cache.match(key);
  if (res) {
    // the stored copy carries the server cache's 3 hours; browsers should always ask again
    const h = new Headers(res.headers); h.set("Cache-Control", "no-cache");
    res = new Response(res.body, { status: res.status, headers: h });
  } else {
    let data = null;
    try { data = await load(url.origin, context, market); } catch (e) { data = null; }
    if (data) { data.market = market; data.houses = housesOf(market); data.explicit = pick.explicit; }
    // a page without Blizzard's prices (a fallback, or a copy older than the merge) is kept only 10 minutes too
    const stale = !!(data && (data.stale || data.playersOnly));
    const html = data ? (prof ? professionPage(prof, data) : overviewPage(data)) : unavailablePage(prof, market);
    // No data at all: 503 with Retry-After, so search engines come back later instead of indexing an
    // empty page (2026-12-14; it was a 200 before, which likely deepened the Dec 6-9 search dip).
    res = new Response(html, {
      status: data ? 200 : 503,
      headers: data
        ? { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" }
        : { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "600" },
    });
    if (data) {
      const stored = res.clone();
      // an older saved copy is only kept 10 minutes, so the page recovers soon after the service does
      const h = new Headers(stored.headers); h.set("Cache-Control", `public, max-age=${stale ? 600 : CACHE_SECONDS}`);
      context.waitUntil(cache.put(key, new Response(stored.body, { headers: h })));
    }
  }
  // a market picked on purpose is remembered for next time (never stored in the shared cache)
  if (pick.explicit) {
    res = new Response(res.body, res);
    res.headers.append("Set-Cookie", `sf_market=${market.slug}; Path=/goldcraft/market/; Max-Age=31536000; SameSite=Lax; Secure`);
  }
  return res;
}

// Which game market to show (2026-12-14): one picked from the links on the page (?market=eu-pvp), then
// the one picked last time (cookie), then a guess from where the visitor is (Europe → EU, everyone else
// → US, which Oceania shares), then US Normal. Crawlers always get US Normal, so what's indexed is
// stable. The picker on every page shows the choice and changes it.
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|fetch|python|curl|wget/i;
function chooseMarket(request, url) {
  const q = url.searchParams.get("market");
  if (q && BY_MARKET[q]) return { market: BY_MARKET[q], explicit: true };
  const ua = request.headers.get("User-Agent") || "";
  if (BOT.test(ua)) return { market: DEFAULT_MARKET, explicit: false };
  const c = (request.headers.get("Cookie") || "").match(/(?:^|;\s*)sf_market=([a-z-]+)/);
  if (c && BY_MARKET[c[1]]) return { market: BY_MARKET[c[1]], explicit: false };
  const cont = request.cf && request.cf.continent;
  if (cont === "EU") return { market: BY_MARKET["eu-normal"], explicit: false };
  return { market: DEFAULT_MARKET, explicit: false };
}

function notFound() {
  return new Response("Not found", { status: 404, headers: { "Content-Type": "text/plain" } });
}

// ---------------------------------------------------------------- data

// One copy of the shared numbers for all 14 pages (2026-12-03): each page used to fetch the whole
// market from Supabase when its own cached copy ran out, about 200 KB each time, ~120 times a day.
// Last known good (2026-12-07): every fresh copy is also saved in Workers KV (MARKET_KV), one copy for
// the whole world that isn't evicted like the cache. If Supabase can't be reached, that copy is shown
// with when it was saved.
// From the price job (2026-12-09): public_market() grew past Supabase's 3-second limit for public calls
// when the database is cold, which is nearly every time a page asks (once every few hours), so pages sat
// on the saved copy. Now the price job (goldcraft-prices, tools/market.py) asks instead, retrying
// as needed, and saves the answer to PRICES_KV.
// Read order: this data centre's cache, then the price job's copy if under 2 hours old, then Supabase,
// then the newest older copy (the job's or the last good one), shown with when it was saved.
// Per market (2026-12-14): one KV key per game market ("market:us-normal", ...), so a page only reads and
// parses its own three houses. The old single "market" key is US Normal and is still read as a fallback.
// A copy without a prices list isn't used (the job also refuses to save one that shrank badly).
// GitHub runs the "every half hour" job every 1-1.5 hours in practice (Dec 2026), so 3 hours, not 2,
// before a page asks Supabase itself.
const JOB_FRESH = 12 * 3600; // the job's copy is the only one with Blizzard's prices: use it for 12 h (a page shows its time) before falling back to players' prices alone (2026-12-15)
const usable = (x) => !!(x && x.j && Array.isArray(x.j.prices));
async function kvCopy(store, market) {
  if (!store) return null;
  let x = null;
  try { x = await store.get("market:" + market.slug, "json"); } catch (e) { x = null; }
  if (!usable(x) && market === DEFAULT_MARKET) { try { x = await store.get("market", "json"); } catch (e) { x = null; } }
  return usable(x) ? x : null;
}
// Keep the loaded numbers in this worker's memory for 10 minutes (2026-12-29): a page that isn't in this
// data centre's cache used to read and unpack the market's ~430 KB copy every time, which is most of the
// work Cloudflare allows a request; on Dec 28 between 7 PM and 2 AM ET that ran over 50 times and the page
// failed (503, "exceeded resources"). The 14 market pages and the guides share one copy per market. Pages
// only read it (their sorts are on new lists), and the per-request fields are set again before each render.
const MEMO = new Map();
const MEMO_MS = 10 * 60 * 1000;
async function load(origin, context, market) {
  const m = MEMO.get(market.slug);
  if (m && Date.now() - m.at < MEMO_MS) return m.d;
  const d = await loadUncached(origin, context, market);
  if (d) MEMO.set(market.slug, { at: Date.now(), d });
  return d;
}
async function loadUncached(origin, context, market) {
  const dataKey = new Request(origin + "/__market_data?v=5&m=" + market.slug);
  const cache = caches.default;
  const env = (context && context.env) || {};
  const kv = env.MARKET_KV;
  const hit = await cache.match(dataKey);
  if (hit) { const j = await hit.json(); const d = parse(j); if (j.__stale) d.stale = j.__stale; if (j.__players_only) d.playersOnly = true; return d; }
  const job = await kvCopy(env.PRICES_KV, market);
  if (job && Math.floor(Date.now() / 1000) - job.saved < JOB_FRESH) {
    if (context) context.waitUntil(cache.put(dataKey, new Response(JSON.stringify(job.j), {
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=600" },
    })));
    return parse(job.j);
  }
  try {
    return await loadFresh(context, cache, dataKey, kv, market);
  } catch (e) {
    let saved = await kvCopy(kv, market);
    if (job && (!saved || job.saved > saved.saved)) saved = job;
    if (!saved) throw e;
    const j = { ...saved.j, __stale: saved.saved };
    if (context) context.waitUntil(cache.put(dataKey, new Response(JSON.stringify(j), {
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=600" },
    })));
    const d = parse(j); d.stale = saved.saved; if (saved.j.__players_only) d.playersOnly = true; return d;
  }
}

// Only this market's three houses are asked for (2026-12-14): a third of the data, less Supabase egress.
async function loadFresh(context, cache, dataKey, kv, market) {
  const ids = new Set();
  for (const rows of Object.values(RECIPES.professions))
    for (const [, out, , mats] of rows) { ids.add(out); for (let i = 0; i < mats.length; i += 2) ids.add(mats[i]); }
  for (const list of Object.values(GATHERED)) for (const id of list) ids.add(id);
  const r = await fetch(`${SUPABASE}/rest/v1/rpc/public_market`, {
    method: "POST",
    headers: { apikey: KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ ids: [...ids], markets: housesOf(market).map((h) => h[0]) }),
  });
  if (!r.ok) throw new Error("public_market " + r.status);
  const j = await r.json();
  if (!j || !Array.isArray(j.prices)) throw new Error("public_market malformed");
  // an empty answer for the main market means something's wrong: show the saved copy instead
  if (!j.prices.length && market === DEFAULT_MARKET) throw new Error("public_market empty");
  j.__players_only = 1;
  if (kv && context && j.prices.length) context.waitUntil(kv.put("market:" + market.slug, JSON.stringify({ saved: Math.floor(Date.now() / 1000), j })).catch(() => {}));
  if (context) {
    context.waitUntil(cache.put(dataKey, new Response(JSON.stringify(j), {
      headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=600" },  // players' prices alone: kept 10 min, so Blizzard's copy takes over soon
    })));
  }
  const d = parse(j); d.playersOnly = true; return d;
}

function parse(j) {
  const prices = {};
  for (const [mk, id, t, now, depth, qty, usual, days, perDay, src] of j.prices || []) {
    (prices[mk] ||= {})[id] = { t, now, depth, qty: qty || 0, usual, days: days || 0, perDay: perDay || 0, src: src || "p" };
  }
  const stats = {};
  for (const s of j.stats || []) stats[s.market_key] = s;
  // the source is read from the data itself, so a page can never claim Blizzard's prices it doesn't have
  const blizzard = (j.stats || []).some((s) => s.blizzard);
  // floor[house][item]: at least this many sold a day, from Blizzard's snapshots (only stacks seen partly
  // bought, which a cancel can't do; goldcraft-prices tools/market.py). A floor, never the full count.
  return { now: j.now, items: j.items || {}, prices, stats, floor: j.floor || {}, playersOnly: !blizzard };
}

const nameOf = (d, id) => (d.items[id] && d.items[id][0]) || `Item ${id}`;
const vendorOf = (d, id) => (d.items[id] && d.items[id][1]) || 0;

function valueUnit(p) {
  let v = p.now;
  if (p.usual && p.days >= 3 && v > p.usual * ODD_HIGH) v = p.usual * ODD_HIGH;
  return v;
}
const unproven = (p) => p.qty < THIN && !(p.perDay > 0);

function matUnit(d, mk, id) {
  const p = d.prices[mk] && d.prices[mk][id];
  const opts = [];
  if (p && p.now > 0 && p.qty > 0) opts.push(p.now);
  const v = vendorOf(d, id);
  if (v > 0) opts.push(v);
  return opts.length ? Math.min(...opts) : null;
}

// every recipe that can be priced at a house: sale after the cut, cost buying everything, profit
function crafts(d, house, onlyProf) {
  const [mk, , cut] = house;
  const out = [];
  for (const prof of onlyProf ? [onlyProf] : PROFS) {
    for (const [name, item, qty, mats, cd] of RECIPES.professions[prof] || []) {
      const p = d.prices[mk] && d.prices[mk][item];
      if (!p || !(p.now > 0) || unproven(p)) continue;
      let cost = 0, ok = true;
      for (let i = 0; i < mats.length; i += 2) {
        const u = matUnit(d, mk, mats[i]);
        if (u == null) { ok = false; break; }
        cost += u * mats[i + 1];
      }
      if (!ok || cost <= 0) continue;
      const sale = valueUnit(p) * qty * (1 - cut);
      const profit = sale - cost;
      // sales evidence: players' measured sales, else Blizzard's "at least" floor (2026-12-20)
      const atLeast = p.perDay > 0 ? 0 : floorOf(d, house, item);
      const perDay = (p.perDay > 0 ? p.perDay : atLeast) / qty; // crafts a day the house takes (a floor if atLeast)
      // crafts a day you'd make: your share of what sells, but never more than the cooldown allows
      // one character (Mooncloth once every 4 days, transmutes once a day...) (2026-12-08)
      const cap = cd > 0 ? 86400 / cd : Infinity;
      const crafts = Math.min(perDay * SHARE, cap);
      out.push({ prof, name, item, cd: cd || 0, cost, sale, profit, perDay, unitsDay: p.perDay || 0, atLeast, goldDay: profit > 0 ? profit * crafts : 0, capped: perDay * SHARE > cap, listed: p.qty });
    }
  }
  return out;
}

// crafts that sell come first by gold a day, then the rest by profit per craft
function byValue(a, b) {
  if ((a.goldDay > 0) !== (b.goldDay > 0)) return a.goldDay > 0 ? -1 : 1;
  return a.goldDay > 0 ? b.goldDay - a.goldDay : b.profit - a.profit;
}

// what a gathering profession brings in, sold raw: price after the cut, sold a day, gold a day at
// your share (nothing to buy: you gather it)
function gathered(d, house, prof) {
  const [mk, , cut] = house;
  const out = [];
  for (const id of GATHERED[prof] || []) {
    const p = d.prices[mk] && d.prices[mk][id];
    if (!p || !(p.now > 0) || unproven(p)) continue;
    const each = valueUnit(p) * (1 - cut);
    const atLeast = p.perDay > 0 ? 0 : floorOf(d, house, id);
    const sold = p.perDay > 0 ? p.perDay : atLeast;
    out.push({ id, name: nameOf(d, id), each, perDay: p.perDay || 0, atLeast, listed: p.qty, goldDay: sold > 0 ? each * sold * SHARE : 0 });
  }
  return out.sort((a, b) => (b.goldDay - a.goldDay) || (b.each - a.each));
}

function sellers(d, house) {
  const [mk] = house;
  const out = [];
  for (const [id, p] of Object.entries(d.prices[mk] || {})) {
    if (!(p.now > 0)) continue;
    const atLeast = p.perDay > 0 ? 0 : floorOf(d, house, id);
    const sold = p.perDay > 0 ? p.perDay : atLeast;
    if (!(sold >= 1)) continue;
    out.push({ id, name: nameOf(d, id), price: valueUnit(p), perDay: sold, atLeast, listed: p.qty, volume: valueUnit(p) * sold });
  }
  return out.sort((a, b) => b.volume - a.volume);
}

function movers(d, house) {
  const [mk] = house;
  const out = [];
  for (const [id, p] of Object.entries(d.prices[mk] || {})) {
    if (!(p.usual > 0) || p.days < 5 || p.qty < THIN || !(p.now > 0) || p.usual < 20 || !(p.perDay > 0)) continue;
    out.push({ id, name: nameOf(d, id), now: p.now, usual: p.usual, ratio: p.now / p.usual, perDay: p.perDay });
  }
  const up = out.filter((x) => x.ratio >= 1.25).sort((a, b) => b.ratio - a.ratio).slice(0, 8);
  const down = out.filter((x) => x.ratio <= 0.8).sort((a, b) => a.ratio - b.ratio).slice(0, 8);
  return { up, down };
}

// ---------------------------------------------------------------- formatting

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// The coins are pictures, so each carries its letter as invisible text (2026-12-28): without it, search engines,
// AI assistants, screen readers and copy-paste read "6 44" and can't tell gold and silver from silver and copper.
const coin = (k) => `<i class="coin ${k}">${k}</i>`;
function money(c) {
  c = Math.round(c);
  const neg = c < 0; c = Math.abs(c);
  const g = Math.floor(c / 10000), s = Math.floor((c % 10000) / 100), k = c % 100;
  const parts = [];
  if (g) parts.push(`${g.toLocaleString("en-US")}${coin("g")}`);
  if (s && g < 100) parts.push(`${s}${coin("s")}`);
  if (!g && (k || !s)) parts.push(`${k}${coin("c")}`);
  return `<span class="money">${neg ? "−" : ""}${parts.join(" ")}</span>`;
}
const num = (n) => (n >= 100 ? Math.round(n).toLocaleString("en-US") : n >= 10 ? n.toFixed(0) : n.toFixed(1));

// A time that stays true while a page sits in a cache: the HTML says the clock time, and market.js turns
// it into "12 min ago" in the reader's browser, from their own clock (2026-12-15).
function when(t) {
  if (!t) return "never";
  const iso = new Date(t * 1000).toISOString();
  return `<time datetime="${iso}" data-ago>${iso.slice(11, 16)} UTC</time>`;
}

function ago(now, t) {
  if (!t) return "never";
  const m = Math.max(0, Math.round((now - t) / 60));
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

// The house a first-time visitor sees: the one most players shared this week (the likeliest to be
// theirs), then the freshest scan (the likeliest to still be right). A remembered or linked house wins.
function defaultHouse(d) {
  const score = (mk) => { const s = d.stats[mk] || {}; return [s.players_week || 0, s.freshest || 0]; };
  let best = d.houses[0];
  for (const h of d.houses) {
    const [p, f] = score(h[0]), [bp, bf] = score(best[0]);
    if (p > bp || (p === bp && f > bf)) best = h;
  }
  return HOUSE_CLASS[best[1]];
}

// One tab per auction house; each shows its own numbers. Without JavaScript all three sections show.
function houseTabs(d) {
  const def = defaultHouse(d);
  return `<div class="mk-tabs" role="tablist" aria-label="Auction house" data-default="${def}">${d.houses.map(([mk, label]) => {
    const s = d.stats[mk] || {}, k = HOUSE_CLASS[label];
    const n = s.items_all != null ? s.items_all : s.items || 0;
    const busy = k === def && Object.values(d.stats).some((x) => x.players_week > 0);
    const src = s.blizzard ? `Blizzard ${when(s.blizzard)}` : `scan ${when(s.freshest)}`;
    return `<button type="button" role="tab" class="mk-tab ${k}" data-house="${k}" aria-controls="house-${k}" title="When Blizzard's snapshot of this house was collected, and how many players shared scans of it this week"><b>${label}${busy ? ' <span class="busy">most active</span>' : ""}</b><span>${src} · ${s.players_week || 0} ${s.players_week === 1 ? "player" : "players"} · ${n.toLocaleString("en-US")} items</span></button>`;
  }).join("")}</div>`;
}
const houseSection = (label, inner) => `<section class="mk-house ${HOUSE_CLASS[label]}" id="house-${HOUSE_CLASS[label]}" data-house="${HOUSE_CLASS[label]}" role="tabpanel"><h2>${label} auction house</h2>${inner}</section>`;

// "Sold a day" and "Gold a day" cells: measured, at least (Blizzard floor), or no sales seen (2026-12-20)
const FLOOR_TIP = "At least: only stacks seen partly bought in Blizzard's hourly snapshots, so the real number is higher";
const soldCell = (measured, atLeast) => measured ? num(measured)
  : atLeast >= 1 ? `<span title="${FLOOR_TIP}">≥ ${num(Math.floor(atLeast))}</span>`
  : `<span class="dim" title="No sales seen yet: the profit is an asking price, not a sale">none seen</span>`;
const goldCell = (gold, measured) => gold ? (measured ? "" : "≥ ") + money(gold) : "—";
const EVIDENCE_NOTE = `<p class="dim">≥ = at least that many sold a day (stacks seen partly bought in Blizzard's hourly snapshots, last 7 days), so the real number is higher. "None seen" = nobody has been seen buying it yet: its profit is an asking price, not a sale.</p>`;

function craftTable(rows, showProf) {
  if (!rows.length) return `<p class="dim">Not enough prices for this yet.</p>`;
  return `<div class="tbl" tabindex="0" role="region" aria-label="Scrollable table"><table><thead><tr><th>Craft</th>${showProf ? "<th>Profession</th>" : ""}<th>Materials</th><th>Sells for</th><th>Profit</th><th>Sold a day</th><th>Gold a day</th></tr></thead><tbody>${rows
    .map((r) => `<tr><td>${esc(r.name)}${cooldown(r.cd)}</td>${showProf ? `<td><a href="/goldcraft/market/${slug(r.prof)}/">${esc(r.prof)}</a></td>` : ""}<td>${money(r.cost)}</td><td>${money(r.sale)}</td><td class="${r.profit >= 0 ? "pos" : "neg"}">${money(r.profit)}</td><td>${soldCell(r.unitsDay, r.atLeast)}</td><td>${goldCell(r.goldDay, r.unitsDay)}</td></tr>`)
    .join("")}</tbody></table></div>${EVIDENCE_NOTE}`;
}

// "once a day" / "once every 4 days" for crafts on a cooldown: their profit can't be repeated at will
function cooldown(sec) {
  if (!sec) return "";
  const days = sec / 86400;
  const txt = days >= 1.5 ? `once every ${Math.round(days)} days` : days >= 0.9 ? "once a day" : `once every ${Math.round(sec / 3600)} h`;
  return ` <span class="dim">(cooldown: ${txt}; gold a day is for one character)</span>`;
}

function gatherTable(rows) {
  if (!rows.length) return `<p class="dim">Not enough prices for this yet.</p>`;
  return `<div class="tbl" tabindex="0" role="region" aria-label="Scrollable table"><table><thead><tr><th>Item</th><th>Sells for</th><th>Sold a day</th><th>Listed</th><th>Gold a day</th></tr></thead><tbody>${rows
    .map((r) => `<tr><td>${esc(r.name)}</td><td>${money(r.each)}</td><td>${soldCell(r.perDay, r.atLeast)}</td><td>${r.listed.toLocaleString("en-US")}</td><td>${goldCell(r.goldDay, r.perDay)}</td></tr>`)
    .join("")}</tbody></table></div>`;
}

const RAW = { Herbalism: "herbs", Mining: "ore, bars, stone and gems", Skinning: "leather, hides and scales", Fishing: "raw fish" };

function sellerTable(rows) {
  if (!rows.length) return `<p class="dim">No sales seen here yet.</p>`;
  return `<div class="tbl" tabindex="0" role="region" aria-label="Scrollable table"><table><thead><tr><th>Item</th><th>Price</th><th>Sold a day</th><th>Listed</th></tr></thead><tbody>${rows
    .map((r) => `<tr><td>${esc(r.name)}</td><td>${money(r.price)}</td><td>${r.atLeast ? soldCell(0, r.atLeast) : num(r.perDay)}</td><td>${r.listed.toLocaleString("en-US")}</td></tr>`)
    .join("")}</tbody></table></div>`;
}

function moverList(m) {
  const li = (x) => `<li><b class="pct">${x.ratio >= 1 ? "+" : "−"}${Math.round(Math.abs(x.ratio - 1) * 100)}%</b><span class="it">${esc(x.name)}</span><span class="dim">now ${money(x.now)} · usually ${money(x.usual)} · sells ~${num(x.perDay)} a day</span></li>`;
  if (!m.up.length && !m.down.length) return `<p class="dim">Nothing far from its usual price.</p>`;
  return `<p class="dim mv-note">Compared with each item's usual price over the last 14 days. Check how many sell a day before you stock up.</p>
<div class="cols movers"><div class="mv-sell"><h4><span class="arr">▲</span> Above usual <small>good time to sell</small></h4><ul>${m.up.map(li).join("") || "<li class=dim>none</li>"}</ul></div><div class="mv-buy"><h4><span class="arr">▼</span> Below usual <small>good time to buy</small></h4><ul>${m.down.map(li).join("") || "<li class=dim>none</li>"}</ul></div></div>`;
}

const METHOD = `<details class="method"><summary>How these numbers work</summary><p><b>Where prices come from:</b> Blizzard publishes a snapshot of every WoW Forever auction house about once an hour; it's collected every 30 minutes and every house here is priced from it. Each house shows when its snapshot was collected. Where a player using the free <a href="/goldcraft/companion/">GoldCraft Companion</a> shared a newer scan of a house (auction house data only, nothing about anyone), that newer price is used. "Usually" is the median of the last 14 days of daily prices, built from Blizzard's hourly snapshots since 8 December 2026, and a price counts at most 1.6× that, so one lone overpriced listing can't make something look valuable. Items with fewer than 5 listed that nobody has been seen buying are left out. <b>Materials</b> is buying everything at today's price or from a vendor, whichever is cheaper. <b>Sells for</b> is after the auction house cut (5%, or 15% at the Neutral houses). <b>Sold a day</b> is measured from players' scans only, with at least 2 hours of data: in Blizzard's snapshots a listing that disappears could have sold, been cancelled or expired, so they aren't used to count sales. <b>Gold a day</b> assumes you sell a fifth of what the house sells a day, but never more than a recipe's cooldown lets one character make (Mooncloth once every 4 days, most transmutes once a day or two); the best craft in each profession on the overview leaves out crafts with a cooldown of a day or more; crafts with measured sales are listed first, then the rest by profit per craft. A guide to what's worth a look, not a promise: prices move.</p></details>`;

// the guides, linked from every profession page (2026-12-28): they were only reachable through the menu
const GUIDE_LINKS = `<section class="mk-guides"><h3>Before you buy materials</h3><ul>
<li><a href="/goldcraft/guides/auction-house/">How the WoW Forever auction houses work</a>: cuts, deposits and which house to sell at</li>
<li><a href="/goldcraft/guides/most-profitable-crafts/">Most profitable crafts right now</a>, across every profession</li>
<li><a href="/goldcraft/guides/best-professions/">Best professions for making gold</a>, compared by what sells</li>
<li><a href="/goldcraft/guides/how-to-make-gold/">How to make gold in WoW Forever</a>, from your first silver</li>
<li><a href="/market-watch/">Market Watch</a>: what moved each week, in words and charts</li>
</ul></section>`;

const HOUSE_CLASS = { Alliance: "a", Horde: "h", Neutral: "n" };

function page({ title, description, canonical, h1, lead, body, now, prof, stale, failed, market, explicit, playersOnly, cta }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<!-- analytics:start -->
<script>
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('consent', 'default', {ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'denied', region: ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'GB', 'CH'], wait_for_update: 500});
gtag('consent', 'default', {ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted'});
try { var c = localStorage.getItem('sf-consent'); if (c) gtag('consent', 'update', {analytics_storage: c === 'yes' ? 'granted' : 'denied'}); } catch (e) {}
(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','GTM-K89J6D5Z');
</script>
<script src="/consent.js?v=${CONSENT_V}" defer></script>
<script src="/events.js?v=${EVENTS_V}" defer></script>
<!-- analytics:end -->
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="theme-color" content="#1b120b">
<link rel="canonical" href="https://spawnframe.dev${canonical}">${explicit ? `
<meta name="robots" content="noindex, follow">` : ""}
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/brand/apple-touch-icon.png">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="https://spawnframe.dev${canonical}">
<meta property="og:image" content="https://spawnframe.dev/goldcraft/art/og.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="GoldCraftForever">
<meta name="twitter:card" content="summary_large_image">
<link rel="stylesheet" href="/goldcraft/goldcraft.css?v=aedf0e95">
<link rel="stylesheet" href="/goldcraft/market.css?v=${CSS_V}">
<link rel="stylesheet" href="/goldcraft/motion.css?v=${MOTION_V}">
<script src="/motion.js?v=${MOTION_JS_V}" defer></script>
<script src="/goldcraft/market.js?v=${MARKET_JS_V}" defer></script>
</head>
<body>
<!-- analytics-body:start -->
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-K89J6D5Z" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
<!-- analytics-body:end -->
${HEADER}
<nav class="mk-profs" aria-label="Market pages"><div class="wrap"><a class="ov${prof ? "" : " on"}" href="/goldcraft/market/"${prof ? "" : ' aria-current="page"'}>Overview</a><span class="sep" aria-hidden="true"></span><button type="button" class="scr l" aria-label="Scroll professions left" hidden>‹</button><div class="row">
  ${PROFS.map((p) => `<a href="/goldcraft/market/${slug(p)}/"${p === prof ? ' class="on" aria-current="page"' : ""}>${esc(p)}</a>`).join("")}
</div><button type="button" class="scr r" aria-label="Scroll professions right" hidden>›</button><label class="pick">Showing <select data-sf="go"><option value="/goldcraft/market/"${prof ? "" : " selected"}>Overview: all professions</option>${PROFS.map((p) => `<option value="/goldcraft/market/${slug(p)}/"${p === prof ? " selected" : ""}>${esc(p)}</option>`).join("")}</select></label></div></nav>
<main class="wrap market">
<section class="hero mk-hero">
  <img class="crest-img" src="/goldcraft/art/emblem_market.webp" alt="" width="76" height="76">
  <p class="crumbs"><a href="/goldcraft/">GoldCraftForever</a> › <a href="/goldcraft/market/">WoW Forever market</a></p>
  <h1>${h1}</h1>
  ${lead}
  <p class="updated">Updated ${when(now)} (${new Date(now * 1000).toUTCString().slice(5, 16)}) · ${esc(market.label)} realms · ${playersOnly ? "prices shared by players" : "Blizzard's auction house snapshot + players' newer scans"}</p>
  ${marketPicker(market)}
  ${playersOnly && !stale ? `<p class="mk-stale" data-market-state="players-only">Blizzard's prices couldn't be read just now, so this page shows only prices shared by players. It'll switch back by itself.</p>` : ""}
  ${stale ? `<p class="mk-stale" data-market-state="stale">The shared price service didn't answer just now, so these are the prices saved ${ago(Math.floor(Date.now() / 1000), stale)}. They'll refresh by themselves.</p>` : ""}${failed ? `<span hidden data-market-state="unavailable"></span>` : ""}
</section>
${body}
${prof ? GUIDE_LINKS : ""}
${METHOD}
<div class="note mk-cta"><p>${cta ? `<strong>For your own character:</strong> ${esc(cta)} It's a free addon.` : `<strong>See this for your own characters, in game:</strong> what to craft with what you have, what to post where, and a daily plan. GoldCraftForever is free.`}</p>
<div class="cta"><a class="btn gold" href="https://www.curseforge.com/wow/addons/goldcraftforever"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v12m0 0-5-5m5 5 5-5M5 20h14"/></svg>Download free on CurseForge</a> <a class="btn ghost" href="/goldcraft/">Take the tour</a></div></div>
</main>
${FOOTER}
</body>
</html>`;
}

const evidence = (r) => (r.unitsDay > 0 || r.atLeast >= 1 ? 1 : 0);

function overviewPage(d) {
  let body = "";
  const best = {};
  for (const h of d.houses) {
    const all = crafts(d, h);
    const top = all.filter((r) => r.profit > 0).sort(byValue).slice(0, 15);
    // the headline pick per profession leaves out long-cooldown crafts (Mooncloth, transmutes): one
    // character makes them once every 1-4 days and many players haven't learned them (2026-12-14)
    for (const r of all) if (r.profit > 0) {
      const b = (best[r.prof] ||= { prof: r.prof, count: 0, top: null });
      b.count++;
      if (r.cd >= LONG_CD) continue;
      if (!b.top || evidence(r) > evidence(b.top) || (evidence(r) === evidence(b.top) && r.profit > b.top.profit)) b.top = { ...r, house: h[1] };
    }
    body += houseSection(h[1], `<h3>Prices far from usual</h3>${moverList(movers(d, h))}
<h3>Most profitable crafts</h3>${craftTable(top, true)}
<h3>What sells most</h3>${sellerTable(sellers(d, h).slice(0, 12))}`);
  }
  const profRows = Object.values(best).filter((b) => b.top).sort((a, b) => (evidence(b.top) - evidence(a.top)) || (b.top.profit - a.top.profit));
  const profTable = profRows.length
    ? `<div class="tbl" tabindex="0" role="region" aria-label="Scrollable table"><table><thead><tr><th>Profession</th><th>Best craft right now</th><th>Profit each</th><th>Profitable crafts</th></tr></thead><tbody>${profRows
        .map((b) => `<tr><td><a href="/goldcraft/market/${slug(b.prof)}/">${esc(b.prof)}</a></td><td>${esc(b.top.name)} <span class="dim">(${b.top.house})</span>${evidence(b.top) ? "" : ' <span class="dim">· no sales seen yet</span>'}</td><td>${money(b.top.profit)}</td><td>${b.count}</td></tr>`)
        .join("")}</tbody></table></div><p class="dim">Crafts on a cooldown of a day or more (Mooncloth, transmutes) aren't picked here: one character can make them only every 1–4 days. They're still listed on each profession page.</p>`
    : `<p class="dim">Not enough prices yet.</p>`;
  return page({
    title: "WoW Forever auction house prices and most profitable crafts today · GoldCraftForever",
    description: `Today's most profitable crafts, best sellers and price moves at the WoW Forever ${d.market.label} auction houses (Alliance, Horde, Neutral), from Blizzard's auction house snapshots and players' newer scans. EU and PvP realms too. Updated every 30 minutes.`,
    canonical: "/goldcraft/market/",
    h1: "WoW Forever market today",
    lead: `<p class="lede">What's worth crafting, what's selling and what's moved at the three WoW Forever auction houses for <b>${esc(d.market.label)}</b> realms, from Blizzard's snapshot of every house and players' newer scans.</p>`,
    body: `<section class="mk-best"><h2>Best craft in each profession today</h2>${profTable}</section>` + houseTabs(d) + body,
    prof: null,
    stale: d.stale,
    playersOnly: d.playersOnly,
    now: d.now,
    market: d.market,
    explicit: d.explicit,
  });
}

// One sentence at the top answering "what's profitable right now?" (2026-12-16, the light version of the
// profession page rewrite; the full one waits for the Dec 20 search check). It speaks for the house with the
// most measured sales, counts a craft as "selling" only where sales were measured, and says so when none were.
function answerHouse(d) {
  const sold = (h) => Object.values(d.prices[h[0]] || {}).filter((p) => p.perDay > 0 && p.now > 0).length;
  let best = d.houses.find((h) => HOUSE_CLASS[h[1]] === defaultHouse(d)) || d.houses[0];
  for (const h of d.houses) if (sold(h) > sold(best)) best = h;
  return best;
}

const FLOOR_NOTE = "(only counting stacks seen partly bought in Blizzard's hourly snapshots, so the real number is higher)";
const floorOf = (d, h, id) => ((d.floor || {})[h[0]] || {})[String(id)] || 0;

function profAnswer(prof, d) {
  const h = answerHouse(d);
  const at = `at the ${esc(d.market.label)} ${esc(h[1] === "Neutral" ? "Neutral (Blackwater)" : h[1])} auction house`;
  if (GATHERED[prof]) {
    const all = gathered(d, h, prof);
    const raw = all.filter((r) => r.perDay > 0).sort((a, b) => b.each * b.perDay - a.each * a.perDay);
    if (raw.length) return `Right now ${at}, the ${esc(prof)} material with the most gold changing hands is <b>${esc(raw[0].name)}</b>: about ${money(raw[0].each)} each after the cut, about ${num(raw[0].perDay)} sold a day.`;
    const fl = all.map((r) => ({ r, f: floorOf(d, h, r.id) })).filter((x) => x.f >= 1).sort((a, b) => b.r.each * b.f - a.r.each * a.f);
    if (fl.length) return `Right now ${at}, the ${esc(prof)} material with the most gold seen changing hands is <b>${esc(fl[0].r.name)}</b>: about ${money(fl[0].r.each)} each after the cut, and at least ${num(Math.floor(fl[0].f))} sold a day ${FLOOR_NOTE}.`;
  }
  if ((RECIPES.professions[prof] || []).length) {
    // like the overview's best craft: leave out crafts a character can make only once a day or less often
    const all = crafts(d, h, prof).filter((r) => r.profit > 0 && !(r.cd >= 20 * 3600));
    const selling = all.filter((r) => r.unitsDay > 0).sort((a, b) => b.goldDay - a.goldDay);
    if (selling.length) return `Right now ${at}, the most profitable ${esc(prof)} craft that's actually selling is <b>${esc(selling[0].name)}</b>: about ${money(selling[0].profit)} profit a craft, about ${num(selling[0].unitsDay)} sold a day.`;
    const fl = all.map((r) => ({ r, f: floorOf(d, h, r.item) })).filter((x) => x.f >= 1).sort((a, b) => b.r.profit * b.f - a.r.profit * a.f);
    if (fl.length) return `Right now ${at}, the most profitable ${esc(prof)} craft that's seen selling is <b>${esc(fl[0].r.name)}</b>: about ${money(fl[0].r.profit)} profit a craft, and at least ${num(Math.floor(fl[0].f))} sold a day ${FLOOR_NOTE}.`;
    const paper = all.filter((r) => r.listed >= THIN).sort((a, b) => b.profit - a.profit);
    if (paper.length) return `Right now ${at}, no profitable ${esc(prof)} craft has measured sales yet. On paper the biggest profit is <b>${esc(paper[0].name)}</b> (about ${money(paper[0].profit)} a craft), but nobody has been seen buying it, so treat it as untested.`;
  }
  return "";
}

function professionPage(prof, d) {
  let body = "", any = 0;
  const gather = !!GATHERED[prof];
  const hasRecipes = (RECIPES.professions[prof] || []).length > 0;
  for (const h of d.houses) {
    let sec = "";
    if (gather) {
      const raw = gathered(d, h, prof);
      any += raw.length;
      sec += `<h3>${esc(prof)} ${esc(RAW[prof])} sold raw</h3>${gatherTable(raw.slice(0, 30))}`;
    }
    if (prof === "Enchanting") {
      const mats = materials(d, h, ENCHANT_MATS);
      any += mats.length;
      sec += `<h3>Enchanting materials</h3>${matTable(mats)}`;
    }
    if (hasRecipes) {
      const all = crafts(d, h, prof);
      const selling = all.filter((r) => r.profit > 0).sort(byValue).slice(0, 25);
      any += all.length;
      sec += `<h3>${prof === "Enchanting" ? "Enchanting items you can sell" : `Most profitable ${esc(prof)} crafts`}</h3>${craftTable(selling, false)}
<p class="dim">${all.length} ${esc(prof)} recipes priced here (all materials and the result have a recent price).</p>`;
    }
    body += houseSection(h[1], sec);
  }
  // Titles in the words people search with (Search Console, 2026-12-03): "wow forever most profitable
  // cooking recipes", "make money with enchanting", "most profitable alchemy potions"
  return page({
    title: gather
      ? `WoW Forever ${prof}: make money selling ${RAW[prof]} (today's prices)`
      : `Most profitable ${prof} recipes in WoW Forever (today's prices)`,
    description: gather
      ? `How to make money with ${prof} in WoW Forever: what ${RAW[prof]} sell for today at the ${d.market.label} Alliance, Horde and Neutral auction houses, how many sell a day and the gold a day they bring.${hasRecipes ? ` Plus the most profitable ${prof} recipes.` : ""} Updated every 30 minutes.`
      : `How to make money with ${prof} in WoW Forever: the most profitable ${prof} recipes today at the ${d.market.label} Alliance, Horde and Neutral auction houses, with material cost, sale price, profit and how many sell a day. EU, PvP and RP realms too. Updated every 30 minutes.`,
    canonical: `/goldcraft/market/${slug(prof)}/`,
    h1: gather ? `Making money with ${esc(prof)} in WoW Forever` : `Most profitable ${esc(prof)} recipes in WoW Forever`,
    lead: (gather
      ? `<p class="lede">Most ${esc(prof)} money is in selling ${esc(RAW[prof])} as they are. What each sells for at all three <b>${esc(d.market.label)}</b> auction houses after the cut, how many sell a day, and the gold a day selling a fifth of that would bring, from Blizzard's auction house snapshot and players' newer scans.${hasRecipes ? ` Its recipes follow.` : ""}</p>`
      : `<p class="lede">Every ${esc(prof)} recipe in WoW Forever, priced at all three <b>${esc(d.market.label)}</b> auction houses from Blizzard's auction house snapshot and players' newer scans. Crafts seen selling come first, ordered by gold a day; the rest follow by profit per craft. Prices are listings, so profit is an estimate.</p>`)
      + (() => {
        const a = any ? profAnswer(prof, d) : "";
        if (!a) return "";
        const link = `https://spawnframe.dev/goldcraft/market/${slug(prof)}/?market=${d.market.slug}&utm_source=share&utm_medium=social&utm_campaign=answer`;
        const text = a.replace(/<[^>]+>/g, "").replace(/\s*\(only counting[^)]*\)/, "");
        return `<p class="mk-answer">${a} <button type="button" class="mk-share" data-url="${esc(link)}" data-text="${esc(text)}">Share</button></p>`;
      })()
      + `${any ? "" : `<p class="dim">Nothing for ${esc(prof)} can be priced yet.</p>`}`,
    body: (INTRO[prof] ? `<section class="mk-intro"><h2>How ${esc(prof)} makes gold</h2>${INTRO[prof].map((x) => `<p>${esc(x)}</p>`).join("")}</section>` : "") + houseTabs(d) + body,
    cta: PRODUCT[prof],
    prof,
    stale: d.stale,
    playersOnly: d.playersOnly,
    now: d.now,
    market: d.market,
    explicit: d.explicit,
  });
}

// prices of a fixed list of materials at one house (the Enchanting page's dusts, essences and shards)
function materials(d, house, ids) {
  const [mk, , cut] = house;
  const out = [];
  for (const id of ids) {
    const p = d.prices[mk] && d.prices[mk][id];
    if (!p || !(p.now > 0) || unproven(p)) continue;
    out.push({ id, name: nameOf(d, id), each: valueUnit(p) * (1 - cut), perDay: p.perDay || 0, atLeast: floorOf(d, house, id), listed: p.qty });
  }
  return out.sort((a, b) => (b.perDay * b.each - a.perDay * a.each) || (b.atLeast * b.each - a.atLeast * a.each) || (b.each - a.each));
}
function matTable(rows) {
  if (!rows.length) return `<p class="dim">Not enough prices for this yet.</p>`;
  return `<div class="tbl" tabindex="0" role="region" aria-label="Scrollable table"><table><thead><tr><th>Material</th><th>Sells for</th><th>Sold a day</th><th>Listed</th></tr></thead><tbody>${rows
    .map((r) => `<tr><td>${esc(r.name)}</td><td>${money(r.each)}</td><td>${r.perDay ? num(r.perDay) : r.atLeast >= 1 ? `<span title="At least: only stacks seen partly bought are counted">≥ ${num(Math.floor(r.atLeast))}</span>` : "—"}</td><td>${r.listed.toLocaleString("en-US")}</td></tr>`)
    .join("")}</tbody></table></div>`;
}

function unavailablePage(prof, market) {
  return page({
    title: "WoW Forever market · GoldCraftForever",
    description: "WoW Forever auction house prices and profitable crafts.",
    canonical: prof ? `/goldcraft/market/${slug(prof)}/` : "/goldcraft/market/",
    h1: "WoW Forever market",
    lead: `<p class="lede">Prices can't be loaded right now. Try again in a few minutes.</p>`,
    body: "",
    now: Math.floor(Date.now() / 1000),
    failed: true,
    market,
  });
}

// The realm picker (2026-12-14): plain links, so it works without JavaScript; the choice is remembered.
function marketPicker(current) {
  return `<nav class="mk-market" aria-label="Region and ruleset"><span class="lbl">Your realms</span>${MARKETS.map((m) =>
    `<a href="?market=${m.slug}" rel="nofollow"${m === current ? ' class="on" aria-current="true"' : ""}>${esc(m.label)}</a>`).join("")}</nav>`;
}

// Shared with the guides (functions/goldcraft/guides), so their numbers are worked out exactly like these pages' (2026-12-14).
export { load, when, crafts, gathered, sellers, movers, byValue, defaultHouse, chooseMarket, marketPicker, PROFS, GATHERED, RAW, slug, esc, money, num, ago,
  HOUSE_CLASS, SHARE, THIN, METHOD, CSS_V, MOTION_V, MOTION_JS_V, EVENTS_V, CONSENT_V, MARKET_JS_V, CHROME_V };
