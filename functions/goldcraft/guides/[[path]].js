// spawnframe.dev/goldcraft/guides/: gold-making guides for WoW Forever (2026-12-14).
// Written guidance that stays true, plus live sections worked out from the same prices (Blizzard's
// snapshot of every house, players' newer scans on top) and with the
// same rules as the market pages (functions/goldcraft/market). Rendered on the server, so every number is in
// the page itself for players, search engines and AI assistants. No extra database reads: the market data
// comes from the cached copy the price job keeps in KV.
import { FOOTER, GUIDES_HEADER } from "../../_lib/chrome.js";
import { DEFAULT_MARKET, housesOf } from "../../_lib/markets.js";
import {
  load, when, crafts, gathered, movers, byValue, defaultHouse, chooseMarket, marketPicker, PROFS, GATHERED, slug, esc, money, num, ago,
  HOUSE_CLASS, SHARE, THIN, MARKET_JS_V, CSS_V, MOTION_V, MOTION_JS_V, EVENTS_V, CONSENT_V, CHROME_V,
} from "../market/[[path]].js";

const TEMPLATE = "6";
const CACHE_SECONDS = 20 * 60;
const GUIDES_CSS_V = "ceb29418"; // tools/stamp.py keeps this in step with goldcraft/guides.css
const CF = "https://www.curseforge.com/wow/addons/goldcraftforever";

const GUIDES = [
  { slug: "how-to-make-gold", title: "How to make gold in WoW Forever",
    blurb: "Where gold comes from at every stage: gathering, professions, the auction house, flipping and disenchanting, with what's selling right now." },
  { slug: "most-profitable-crafts", title: "Most profitable crafts in WoW Forever right now",
    blurb: "Every profession's recipes ranked by profit after the auction house cut, split into crafts that are actually selling and ones that only look good on paper." },
  { slug: "best-professions", title: "Best professions for making gold in WoW Forever",
    blurb: "Which gathering professions move the most gold today, what each crafting profession can earn, and good pairs to pick." },
  { slug: "auction-house", title: "WoW Forever auction house guide: fees, which house, pricing and flipping",
    blurb: "The 5% and 15% cuts, the deposit, when the neutral house is worth it, how to price, and how to flip without getting stuck with stock." },
];
const BY_GUIDE = Object.fromEntries(GUIDES.map((g) => [g.slug, g]));

export async function onRequest(context) {
  const { request } = context;
  const url = new URL(request.url);
  const parts = url.pathname.replace(/^\/goldcraft\/guides\/?/, "").split("/").filter(Boolean);
  if (!url.pathname.endsWith("/")) return Response.redirect(url.origin + url.pathname + "/" + url.search, 301);
  const g = parts.length ? BY_GUIDE[parts[0]] : null;
  if (parts.length > 1 || (parts.length && !g)) return notFound();
  const pick = chooseMarket(request, url);
  const market = pick.market;

  const cache = caches.default;
  const key = new Request(url.origin + url.pathname + "?m=" + market.slug + (pick.explicit ? "1" : "0") + "&t=" + TEMPLATE + GUIDES_CSS_V + MARKET_JS_V + CSS_V + MOTION_V + MOTION_JS_V + EVENTS_V + CONSENT_V + CHROME_V);
  let res = await cache.match(key);
  if (res) {
    const h = new Headers(res.headers); h.set("Cache-Control", "no-cache");
    res = new Response(res.body, { status: res.status, headers: h });
  } else {
    let d = null;
    if (g) { try { d = await load(url.origin, context, market); } catch (e) { d = null; } }
    if (d) { d.market = market; d.houses = housesOf(market); }
    const html = !g ? indexPage(market, pick.explicit)
      : g.slug === "how-to-make-gold" ? goldGuide(d, market, pick.explicit)
      : g.slug === "most-profitable-crafts" ? craftsGuide(d, market, pick.explicit)
      : g.slug === "best-professions" ? professionsGuide(d, market, pick.explicit)
      : ahGuide(d, market, pick.explicit);
    res = new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" } });
    const stored = res.clone();
    const h = new Headers(stored.headers);
    // a guide built without fresh numbers is kept only 10 minutes, so it recovers soon
    h.set("Cache-Control", `public, max-age=${g && (!d || d.stale || d.playersOnly) ? 600 : CACHE_SECONDS}`);
    context.waitUntil(cache.put(key, new Response(stored.body, { headers: h })));
  }
  if (pick.explicit) {
    res = new Response(res.body, res);
    res.headers.append("Set-Cookie", `sf_market=${market.slug}; Path=/goldcraft/; Max-Age=31536000; SameSite=Lax; Secure`);
  }
  return res;
}

function notFound() {
  return new Response(`<!doctype html><meta charset="utf-8"><title>Not found</title><p>That guide doesn't exist. <a href="/goldcraft/guides/">All guides</a></p>`,
    { status: 404, headers: { "Content-Type": "text/html; charset=utf-8" } });
}

// ---------------------------------------------------------------- numbers shared by the guides

// the house with the most measured sales: the one the "right now" answers can say the most about
function topHouse(d) {
  const sold = (h) => Object.values(d.prices[h[0]] || {}).filter((p) => p.perDay > 0 && p.now > 0).length;
  let best = d.houses.find((h) => HOUSE_CLASS[h[1]] === defaultHouse(d)) || d.houses[0];
  for (const h of d.houses) if (sold(h) > sold(best)) best = h;
  return best;
}
const where = (d, h) => `${d.market.label} ${h[1]}`;
const houseName = (h) => (h[1] === "Neutral" ? "neutral (Blackwater)" : h[1]);

// profitable crafts across every profession at one house: measured sellers first, then on paper
function craftLists(d, h) {
  const all = crafts(d, h).filter((r) => r.profit > 0);
  const selling = all.filter((r) => r.unitsDay > 0).sort((a, b) => b.goldDay - a.goldDay);
  const paper = all.filter((r) => !(r.unitsDay > 0) && r.listed >= THIN).sort((a, b) => b.profit - a.profit);
  const cheap = selling.filter((r) => r.profit / r.cost >= 0.15).sort((a, b) => a.cost - b.cost);
  return { all, selling, paper, cheap, priced: crafts(d, h).length };
}

// gathering professions at one house: gold changing hands a day in their raw materials (measured sales only)
function gatherRank(d, h) {
  const out = [];
  for (const prof of Object.keys(GATHERED)) {
    const rows = gathered(d, h, prof);
    const sold = rows.filter((r) => r.perDay > 0);
    const volume = sold.reduce((s, r) => s + r.each * r.perDay, 0);
    const top = sold.slice().sort((a, b) => b.each * b.perDay - a.each * a.perDay)[0];
    out.push({ prof, volume, top, priced: rows.length, sold: sold.length });
  }
  return out.sort((a, b) => b.volume - a.volume);
}

// crafting professions at one house
function craftRank(d, h) {
  const out = [];
  for (const prof of PROFS) {
    const all = crafts(d, h, prof);
    if (!all.length) continue;
    const good = all.filter((r) => r.profit > 0);
    const selling = good.filter((r) => r.unitsDay > 0).sort((a, b) => b.goldDay - a.goldDay);
    const goldDay = selling.slice(0, 5).reduce((s, r) => s + r.goldDay, 0);
    out.push({ prof, priced: all.length, good: good.length, selling: selling.length, goldDay, best: selling[0] || good.sort((a, b) => b.profit - a.profit)[0] });
  }
  return out.sort((a, b) => (b.goldDay - a.goldDay) || (b.selling - a.selling) || (b.good - a.good));
}

// ---------------------------------------------------------------- pieces

const pct = (x) => `${Math.round(x * 100)}%`;
const updated = (d) => d ? `Numbers updated ${when(d.now)} (${new Date(d.now * 1000).toUTCString().slice(5, 16)}) for <b>${esc(d.market.label)}</b> realms, ${d.playersOnly ? "from prices shared by GoldCraft Companion players only (Blizzard's prices couldn't be read just now)" : "from Blizzard's snapshot of every auction house (collected every 30 minutes), with players' newer scans from the GoldCraft Companion on top"}.${d.stale ? ` The price service didn't answer just now, so these are the prices saved ${ago(Math.floor(Date.now() / 1000), d.stale)}.` : ""}` : "";
const noData = `<p class="dim">The live numbers can't be loaded right now. They'll be back by themselves shortly.</p>`;
const live = (d, inner) => `<aside class="gd-live" aria-label="Right now"><p class="gd-live-h">Right now</p>${d ? inner : noData}${d ? `<p class="gd-up">${updated(d)}</p>` : ""}</aside>`;
const profLink = (p) => `<a href="/goldcraft/market/${slug(p)}/">${esc(p)}</a>`;

function craftTable(rows, opts = {}) {
  if (!rows.length) return `<p class="dim">${opts.empty || "Not enough prices for this yet."}</p>`;
  return `<div class="tbl" tabindex="0" role="region" aria-label="Scrollable table"><table><thead><tr><th>Craft</th><th>Profession</th><th>Materials</th><th>Sells for, after cut</th><th>Profit</th><th>Sold a day</th><th>Gold a day</th></tr></thead><tbody>${rows
    .map((r) => `<tr><td>${esc(r.name)}${r.cd >= 20 * 3600 ? ` <span class="cd">(cooldown)</span>` : ""}</td><td>${profLink(r.prof)}</td><td>${money(r.cost)}</td><td>${money(r.sale)}</td><td class="pos">${money(r.profit)}</td><td>${r.unitsDay ? num(r.unitsDay) : "—"}</td><td>${r.goldDay ? money(r.goldDay) : "—"}</td></tr>`)
    .join("")}</tbody></table></div>`;
}

function article({ d, market, explicit, path, title, h1, description, lead, toc, body, data = true }) {
  const now = d ? d.now : Math.floor(Date.now() / 1000);
  const ld = {
    "@context": "https://schema.org", "@type": "Article", headline: title, description,
    dateModified: new Date(now * 1000).toISOString(), datePublished: "2026-12-15T00:00:00Z",
    author: { "@type": "Organization", name: "SpawnFrame", url: "https://spawnframe.dev/" },
    publisher: { "@type": "Organization", name: "SpawnFrame", url: "https://spawnframe.dev/" },
    mainEntityOfPage: `https://spawnframe.dev${path}`, about: "World of Warcraft: Forever economy", inLanguage: "en",
  };
  const crumbs = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: "GoldCraftForever", item: "https://spawnframe.dev/goldcraft/" },
    { "@type": "ListItem", position: 2, name: "Guides", item: "https://spawnframe.dev/goldcraft/guides/" },
    { "@type": "ListItem", position: 3, name: h1.replace(/<[^>]+>/g, ""), item: `https://spawnframe.dev${path}` }] };
  return shell({ title, description, canonical: path, explicit, jsonld: [ld, crumbs], body: `
<main class="wrap market guide">
<section class="hero mk-hero gd-hero">
  <p class="crumbs"><a href="/goldcraft/">GoldCraftForever</a> › <a href="/goldcraft/guides/">Guides</a></p>
  <h1>${h1}</h1>
  ${lead}
  ${data ? marketPicker(market) : ""}
</section>
<div class="gd-body">
${toc ? `<nav class="gd-toc" aria-label="On this page"><p>On this page</p><ol>${toc.map(([id, t]) => `<li><a href="#${id}">${esc(t)}</a></li>`).join("")}</ol></nav>` : ""}
<article class="gd-article">
${body}
${moreGuides(path)}
</article>
</div>
<div class="note mk-cta"><p><strong>Do this for your own character, in game:</strong> GoldCraftForever shows what your bags are worth at each house, which of your recipes make money, what to buy and up to what price, and a daily plan sized to your gold. It's a free addon, and it works on its own.</p>
<div class="cta"><a class="btn gold" href="${CF}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v12m0 0-5-5m5 5 5-5M5 20h14"/></svg>Download free on CurseForge</a> <a class="btn ghost" href="/goldcraft/">Take the tour</a></div></div>
</main>` });
}

function moreGuides(path) {
  const others = GUIDES.filter((g) => `/goldcraft/guides/${g.slug}/` !== path);
  return `<section class="gd-more"><h2>More guides</h2><ul>${others.map((g) => `<li><a href="/goldcraft/guides/${g.slug}/">${esc(g.title)}</a></li>`).join("")}<li><a href="/goldcraft/market/">Live prices and crafts for every profession</a></li></ul></section>`;
}

function shell({ title, description, canonical, explicit, jsonld, body }) {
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
<meta property="og:type" content="article">
<meta property="og:site_name" content="GoldCraftForever">
<meta name="twitter:card" content="summary_large_image">
${(jsonld || []).map((x) => `<script type="application/ld+json">${JSON.stringify(x).replace(/</g, "\\u003c")}</script>`).join("\n")}
<link rel="stylesheet" href="/goldcraft/goldcraft.css?v=cff77642">
<link rel="stylesheet" href="/goldcraft/market.css?v=${CSS_V}">
<link rel="stylesheet" href="/goldcraft/guides.css?v=${GUIDES_CSS_V}">
<link rel="stylesheet" href="/goldcraft/motion.css?v=${MOTION_V}">
<script src="/motion.js?v=${MOTION_JS_V}" defer></script>
<script src="/goldcraft/market.js?v=${MARKET_JS_V}" defer></script>
</head>
<body>
<!-- analytics-body:start -->
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-K89J6D5Z" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
<!-- analytics-body:end -->
${GUIDES_HEADER}
${body}
${FOOTER}
</body>
</html>`;
}

// ---------------------------------------------------------------- the index

function indexPage(market, explicit) {
  const title = "WoW Forever gold guides | GoldCraftForever";
  const description = "Gold-making guides for WoW Forever: how to make gold, the most profitable crafts right now, the best professions for gold, and how the auction house works, with live prices.";
  return shell({ title, description, canonical: "/goldcraft/guides/", explicit, jsonld: [{
    "@context": "https://schema.org", "@type": "CollectionPage", name: "WoW Forever gold guides", description, url: "https://spawnframe.dev/goldcraft/guides/",
    hasPart: GUIDES.map((g) => ({ "@type": "Article", headline: g.title, url: `https://spawnframe.dev/goldcraft/guides/${g.slug}/` })) }], body: `
<main class="wrap market guide">
<section class="hero mk-hero gd-hero">
  <p class="crumbs"><a href="/goldcraft/">GoldCraftForever</a> › Guides</p>
  <h1>WoW Forever gold guides</h1>
  <p class="lede">Practical guides to making gold in World of Warcraft: Forever. The advice is written to stay true; the numbers in them are live: Blizzard's snapshot of every WoW Forever auction house, collected every 30 minutes, with newer scans shared by GoldCraft Companion players on top, and 14 days of price history.</p>
</section>
<ul class="gd-cards">${GUIDES.map((g) => `<li><a href="/goldcraft/guides/${g.slug}/"><h2>${esc(g.title)}</h2><p>${esc(g.blurb)}</p><span class="go">Read the guide ›</span></a></li>`).join("")}</ul>
<p class="gd-note">Looking for one profession? The <a href="/goldcraft/market/">WoW Forever market pages</a> price every recipe at all three auction houses, profession by profession.</p>
</main>` });
}

// ---------------------------------------------------------------- How to make gold

function goldGuide(d, market, explicit) {
  const path = "/goldcraft/guides/how-to-make-gold/";
  const h = d && topHouse(d);
  let answerLive = "", gatherBox = "", craftBox = "", moverBox = "";
  if (d) {
    const g = gatherRank(d, h);
    const topMats = [];
    for (const r of g) for (const m of gathered(d, h, r.prof).filter((x) => x.perDay > 0)) topMats.push({ ...m, prof: r.prof });
    topMats.sort((a, b) => b.each * b.perDay - a.each * a.perDay);
    const m3 = topMats.slice(0, 3);
    answerLive = m3.length
      ? ` Right now at the ${esc(where(d, h))} house, the raw materials with the most gold changing hands each day are ${m3.map((m) => `<b>${esc(m.name)}</b> (about ${money(m.each)} each, ${num(m.perDay)} sold a day)`).join(", ")}.`
      : "";
    gatherBox = live(d, m3.length ? `<p>Raw materials with the most gold changing hands each day at the <b>${esc(where(d, h))}</b> house:</p><ol>${topMats.slice(0, 6).map((m) => `<li><b>${esc(m.name)}</b> (${profLink(m.prof)}): about ${money(m.each)} each after the cut, about ${num(m.perDay)} sold a day</li>`).join("")}</ol>` : `<p>Not enough measured sales of raw materials at the ${esc(where(d, h))} house yet.</p>`);
    const c = craftLists(d, h);
    craftBox = live(d, c.selling.length
      ? `<p>Profitable crafts that are actually selling at the <b>${esc(where(d, h))}</b> house:</p><ol>${c.selling.slice(0, 5).map((r) => `<li><b>${esc(r.name)}</b> (${profLink(r.prof)}): about ${money(r.profit)} profit a craft, about ${num(r.unitsDay)} sold a day</li>`).join("")}</ol><p><a href="/goldcraft/guides/most-profitable-crafts/">Every profitable craft, house by house ›</a></p>`
      : `<p>None of the ${c.all.length} crafts that look profitable at the ${esc(where(d, h))} house has measured sales yet: treat them as untested. <a href="/goldcraft/guides/most-profitable-crafts/">See them all ›</a></p>`);
    const mv = movers(d, h);
    moverBox = live(d, mv.down.length
      ? `<p>Selling items well below their usual price at the <b>${esc(where(d, h))}</b> house (a starting point for flips, not a promise):</p><ol>${mv.down.slice(0, 5).map((x) => `<li><b>${esc(x.name)}</b>: ${money(x.now)} now, usually ${money(x.usual)} (${pct(1 - x.ratio)} below), about ${num(x.perDay)} sold a day</li>`).join("")}</ol>`
      : `<p>Nothing that sells steadily is far below its usual price at the ${esc(where(d, h))} house right now.</p>`);
  }
  const toc = [["short", "The short answer"], ["leveling", "Make gold while you level"], ["professions", "Pick professions that pay"], ["ah", "Sell at the right auction house"],
    ["crafting", "Craft what sells, not what looks profitable"], ["flipping", "Flip carefully"], ["disenchanting", "Disenchanting"], ["mistakes", "Common mistakes"], ["tool", "Doing it in game"]];
  const body = `
<section id="short"><h2>The short answer</h2>
<p class="gd-answer">Gather from day one and sell raw materials, learn what the auction house keeps (5% at your faction's house, 15% at the neutral Blackwater house), and only craft or flip items that are actually selling, not ones that only look profitable.${answerLive}</p>
<p>WoW Forever has its own economy: no realms, one market per faction and ruleset in each region, and a neutral house both factions can use. Prices are different in each, so the numbers on this page are for <b>${esc(market.label)}</b> realms; pick yours above.</p>
</section>

<section id="leveling"><h2>Make gold while you level</h2>
<p>Most early gold comes from things you do anyway. Two gathering professions pay from the first minute: herbs, ore and leather sell to everyone leveling a crafting profession, and there's no material to buy first. Sell grey items to vendors, keep the auction house for things players actually want, and don't spend on gear you'll replace in a few levels.</p>
<p>Leveling players are the biggest buyers early on. Cloth, low-level herbs and ore, and the materials crafters need for their next skill ranks keep selling all through a character's climb, so there's room to sell even after the launch rush.</p>
<p>Hold back on big purchases (expensive recipes, flips with real money) until you have a cushion. A few gold tied up in stock that doesn't sell slows you down more than a slightly lower price would.</p>
</section>

<section id="professions"><h2>Pick professions that pay</h2>
<p>Each character learns two primary professions, plus Cooking, Fishing and First Aid on the side. For gold, the safe start is two gathering professions: Herbalism and Mining, or Skinning and Mining. They earn without buying anything, and every material sells to someone.</p>
<p>Crafting earns when what you make sells for more than its materials after the cut, and when people actually buy it. Consumables (potions, elixirs, food) get used up, so demand comes back every week; gear sells once per player. A crafting profession pairs well with the gathering profession that feeds it: Herbalism with Alchemy, Mining with Blacksmithing or Engineering, Skinning with Leatherworking.</p>
${gatherBox}
<p><a href="/goldcraft/guides/best-professions/">Best professions for making gold, ranked with live numbers ›</a></p>
</section>

<section id="ah"><h2>Sell at the right auction house</h2>
<p>Your faction's auction house keeps <b>5%</b> of a sale; the neutral Blackwater house (in Gadgetzan, Booty Bay and Everlook) keeps <b>15%</b>. Every listing also takes a deposit: you get it back when the item sells and lose it if you cancel or it expires.</p>
<p>That makes the neutral house worth it only when the price there is clearly higher. To match 1 gold at your faction's house (95 silver after the cut), an item has to sell for about <b>1 gold 12 silver</b> at Blackwater. It's also where Alliance and Horde trade with each other, so some items only have buyers there.</p>
<p><a href="/goldcraft/guides/auction-house/">The auction house guide: fees, pricing and which house to use ›</a></p>
</section>

<section id="crafting"><h2>Craft what sells, not what looks profitable</h2>
<p>A recipe can show a big profit because someone listed the result at a high price that nobody pays. The useful signal is profit <i>and</i> measured sales: how many of the item actually sell each day. Without sales, profit is just an asking price.</p>
<p>Price every material at what you'd pay today, not what you paid last week, and count materials you farmed at what they'd sell for raw: if the craft is worth less than its materials, selling them raw is the better deal. Recipes with a cooldown (transmutes, Mooncloth and similar) can only be made so often per character, however profitable they look.</p>
${craftBox}
</section>

<section id="flipping"><h2>Flip carefully</h2>
<p>Flipping is buying below the usual price and relisting nearer it. It works on items that sell every day; on slow items you end up holding stock and paying deposits each time it expires. Before buying, check three things: the usual price over the last couple of weeks, how many sell a day, and the cut (5% or 15%). Never put most of your gold into one item.</p>
<p>Items sold below what a vendor pays for them are the safest flip there is: buy and sell straight to a vendor, no auction needed.</p>
${moverBox}
</section>

<section id="disenchanting"><h2>Disenchanting</h2>
<p>Enchanters can turn green and better gear into dusts, essences and shards. It pays when the materials are worth more than the item would sell for, which depends on the item's level and quality and on the odds of each result. Cheap greens from leveling zones are the usual source. Enchanting materials have their own steady buyers, because every enchanter needs them. <a href="/goldcraft/market/enchanting/">What enchanting materials sell for now ›</a></p>
</section>

<section id="mistakes"><h2>Common mistakes</h2>
<ul class="gd-list">
<li><b>Trusting a listed price.</b> One overpriced listing isn't what an item sells for. Look at what it usually sells for and whether it sells at all.</li>
<li><b>Forgetting the cut.</b> 5% or 15% comes off every sale; on thin margins that's the whole profit.</li>
<li><b>Losing deposits.</b> Long listings on slow items expire and keep the deposit. Price to sell, or list fewer.</li>
<li><b>Racing to undercut.</b> Undercutting by a lot hands your margin to the next buyer. A copper below the lowest listing does the same job.</li>
<li><b>Overpaying for materials.</b> Decide the most you'll pay per material before you shop, and stop when the craft no longer pays.</li>
<li><b>Making more than the market buys.</b> If an item sells 10 a day, posting 50 means most of them expire.</li>
</ul>
</section>

<section id="tool"><h2>Doing it in game</h2>
<p>GoldCraftForever, a free addon made for WoW Forever, does the sums above for your own character: what your bags are worth at each house, which of your recipes make money after the cut, the most each material is still worth paying, how many of an item actually sell a day, and a daily plan of what to buy, craft and post that fits your gold. The numbers on this page come from Blizzard's snapshot of every auction house, plus newer scans that players share through the free <a href="/goldcraft/companion/">GoldCraft Companion</a>.</p>
</section>`;
  return article({
    d, market, explicit, path, toc, body,
    title: "How to make gold in WoW Forever (with live prices) | GoldCraftForever",
    h1: "How to make gold in WoW Forever",
    description: "How to make gold in WoW Forever: gathering, professions, the auction house cut, crafting what sells, flipping and disenchanting, with what's selling right now at each auction house.",
    lead: `<p class="lede">Where gold comes from at every stage of WoW Forever, the mistakes that cost it, and what's selling right now.</p>`,
  });
}

// ---------------------------------------------------------------- Most profitable crafts

function craftsGuide(d, market, explicit) {
  const path = "/goldcraft/guides/most-profitable-crafts/";
  let answer = "", sections = "";
  if (d) {
    const top = topHouse(d);
    const c0 = craftLists(d, top);
    answer = c0.selling.length
      ? `Right now at the ${esc(where(d, top))} house, the most profitable crafts that are actually selling are ${c0.selling.slice(0, 3).map((r) => `<b>${esc(r.name)}</b> (${esc(r.prof)}, about ${money(r.profit)} profit a craft, ${num(r.unitsDay)} sold a day)`).join(", ")}.`
      : `Right now no profitable craft at the ${esc(where(d, top))} house has measured sales yet, so everything below is profit on paper: worth checking, not a sure thing.`;
    for (const h of d.houses) {
      const c = craftLists(d, h);
      let inner = `<p class="dim">${c.priced} recipes priced at this house; ${c.all.length} profitable at today's prices, ${c.selling.length} of them with measured sales.</p>`;
      inner += `<h3>Profitable and selling</h3>${craftTable(c.selling.slice(0, 15), { empty: "No profitable craft here has measured sales yet." })}`;
      if (c.cheap.length) inner += `<h3>Cheap to start</h3><ul class="gd-list">${c.cheap.slice(0, 5).map((r) => `<li><b>${esc(r.name)}</b> (${profLink(r.prof)}): materials about ${money(r.cost)}, profit about ${money(r.profit)} (${pct(r.profit / r.cost)} on the materials), about ${num(r.unitsDay)} sold a day</li>`).join("")}</ul>`;
      inner += `<h3>Profitable on paper, no sales measured</h3><p class="dim">At least ${THIN} listed, but nobody has been seen buying yet: the profit is an asking price.</p>${craftTable(c.paper.slice(0, 10), { empty: "None." })}`;
      sections += `<section class="gd-house ${HOUSE_CLASS[h[1]]}" id="house-${HOUSE_CLASS[h[1]]}"><h2>${esc(market.label)} ${esc(houseName(h))} auction house</h2>${inner}</section>`;
    }
  }
  const toc = [["answer", "The short answer"], ["house-a", "Alliance"], ["house-h", "Horde"], ["house-n", "Neutral (Blackwater)"], ["read", "How to read these numbers"]];
  const body = `
<section id="answer"><h2>The short answer</h2>
${d ? `<p class="gd-answer">${answer}</p><p class="gd-up">${updated(d)}</p>` : noData}
<p>Profit is what a craft sells for after the auction house cut, minus buying every material at today's price (or from a vendor, whichever is cheaper). Prices are Blizzard's snapshot, or a player's scan where it's newer. <b>Sold a day</b> is measured from players' scans only: in Blizzard's snapshots a listing that disappears could have sold, been cancelled or expired. <b>Gold a day</b> assumes you sell a fifth of what the house sells, and never more than a recipe's cooldown allows one character to make.</p>
</section>
${sections}
<section id="read"><h2>How to read these numbers</h2>
<ul class="gd-list">
<li><b>Selling beats big.</b> A smaller profit on something that sells every day earns more than a big profit nobody pays.</li>
<li><b>Farm your own materials and the profit goes up</b>, but compare it with simply selling them raw: that's what the materials are worth to you.</li>
<li><b>Prices move.</b> These numbers refresh every 30 minutes. A craft that pays today can stop paying when ten others start making it.</li>
<li><b>Each house is its own market.</b> Alliance, Horde and the neutral Blackwater house, separately for each region and ruleset.</li>
</ul>
<p>For one profession at a time, with every recipe, see the <a href="/goldcraft/market/">market pages</a>: ${PROFS.map(profLink).join(", ")}.</p>
</section>`;
  return article({
    d, market, explicit, path, toc, body,
    title: "Most profitable crafts in WoW Forever right now | GoldCraftForever",
    h1: "Most profitable crafts in WoW Forever right now",
    description: "The most profitable crafts in WoW Forever right now, across every profession, at each auction house: profit after the cut, how many sell a day and gold a day, updated every 30 minutes.",
    lead: `<p class="lede">Every profession's recipes, ranked by profit after the auction house cut at each house, split into crafts that are actually selling and ones that only look good on paper.</p>`,
  });
}

// ---------------------------------------------------------------- Best professions

function professionsGuide(d, market, explicit) {
  const path = "/goldcraft/guides/best-professions/";
  let answer = "", gatherT = "", craftT = "";
  if (d) {
    const h = topHouse(d);
    const g = gatherRank(d, h).filter((r) => r.priced);
    const c = craftRank(d, h);
    const g1 = g.find((r) => r.volume > 0);
    const c1 = c.find((r) => r.goldDay > 0);
    answer = `${g1 ? `For gathering, ${esc(g1.prof)} moves the most gold right now at the ${esc(where(d, h))} house: about ${money(g1.volume)} of its materials sell there each day${g1.top ? `, led by ${esc(g1.top.name)}` : ""}.` : ""} ${c1 ? `Among crafting professions, ${esc(c1.prof)} has the most measured earning: its best selling crafts add up to about ${money(c1.goldDay)} a day at a fifth of the house's sales.` : `No crafting profession has enough measured sales at this house to rank by earnings yet; the table shows how many of each one's recipes are profitable.`}`;
    gatherT = `<div class="tbl" tabindex="0" role="region" aria-label="Scrollable table"><table><thead><tr><th>Profession</th><th>Gold changing hands a day</th><th>Biggest seller</th><th>Materials with sales</th></tr></thead><tbody>${g
      .map((r) => `<tr><td>${profLink(r.prof)}</td><td>${r.volume ? money(r.volume) : "—"}</td><td>${r.top ? `${esc(r.top.name)} (${num(r.top.perDay)} a day at ${money(r.top.each)})` : "—"}</td><td>${r.sold} of ${r.priced}</td></tr>`).join("")}</tbody></table></div>`;
    craftT = `<div class="tbl" tabindex="0" role="region" aria-label="Scrollable table"><table><thead><tr><th>Profession</th><th>Recipes priced</th><th>Profitable</th><th>Profitable and selling</th><th>Gold a day (best 5 sellers)</th><th>Best right now</th></tr></thead><tbody>${c
      .map((r) => `<tr><td>${profLink(r.prof)}</td><td>${r.priced}</td><td>${r.good}</td><td>${r.selling}</td><td>${r.goldDay ? money(r.goldDay) : "—"}</td><td>${r.best ? `${esc(r.best.name)} (${money(r.best.profit)} profit${r.best.unitsDay ? `, ${num(r.best.unitsDay)} a day` : ", no sales measured"})` : "—"}</td></tr>`).join("")}</tbody></table></div>`;
  }
  const toc = [["answer", "The short answer"], ["gathering", "Gathering professions"], ["crafting", "Crafting professions"], ["pairs", "Good pairs"], ["secondary", "Cooking, Fishing and First Aid"]];
  const body = `
<section id="answer"><h2>The short answer</h2>
<p class="gd-answer">Gathering professions are the surest gold: they earn from the first minute with nothing to buy. Crafting professions earn more only where what they make actually sells.${d ? " " + answer : ""}</p>
${d ? `<p class="gd-up">${updated(d)}</p>` : noData}
</section>

<section id="gathering"><h2>Gathering professions</h2>
<p>Herbalism, Mining and Skinning sell to every crafter leveling a profession, so their materials keep moving. They fit around leveling, need no starting gold, and you can drop one later without losing anything you paid for. The table shows how much gold changes hands each day in each one's raw materials at the ${d ? esc(where(d, topHouse(d))) : esc(market.label)} house, counting only measured sales.</p>
${d ? gatherT : noData}
</section>

<section id="crafting"><h2>Crafting professions</h2>
<p>A crafting profession pays when its results sell for more than their materials after the cut, and when people buy them. Consumables (Alchemy's potions and flasks, Cooking's food, Engineering's explosives) are used up, so their buyers come back; gear sells once per player and then waits for the next one. Many recipes can look profitable from a single high listing, so the useful column is <b>profitable and selling</b>.</p>
${d ? craftT : noData}
<p class="dim">Gold a day adds up a profession's five best measured sellers, selling a fifth of what the house sells a day each, limited by cooldowns. It's a guide to where the money is, not a promise.</p>
</section>

<section id="pairs"><h2>Good pairs</h2>
<ul class="gd-list">
<li><b>Herbalism + Mining:</b> two gathering professions, the classic start: no costs, both sell all the time.</li>
<li><b>Skinning + Mining:</b> skin what you kill while leveling, mine on the way.</li>
<li><b>Herbalism + Alchemy:</b> make potions and flasks from your own herbs, or sell the herbs when that pays more.</li>
<li><b>Mining + Blacksmithing or Engineering:</b> ore and bars feed both.</li>
<li><b>Skinning + Leatherworking:</b> leather straight into armor and kits.</li>
<li><b>Enchanting + Tailoring:</b> tailored greens can be disenchanted when they won't sell.</li>
</ul>
</section>

<section id="secondary"><h2>Cooking, Fishing and First Aid</h2>
<p>These don't take a profession slot. Cooking food gets eaten before every dungeon and raid, and its materials come from fishing and from creatures you kill anyway; see the <a href="/goldcraft/market/cooking/">Cooking</a> and <a href="/goldcraft/market/fishing/">Fishing</a> pages for what sells now. First Aid is mostly for your own use.</p>
</section>`;
  return article({
    d, market, explicit, path, toc, body,
    title: "Best professions for making gold in WoW Forever | GoldCraftForever",
    h1: "Best professions for making gold in WoW Forever",
    description: "The best professions for making gold in WoW Forever, ranked with live auction house data: how much gold each gathering profession moves a day, what each crafting profession earns, and good pairs.",
    lead: `<p class="lede">Which professions make gold in WoW Forever, ranked with what's actually selling at the auction house today.</p>`,
  });
}

// ---------------------------------------------------------------- The auction house

function ahGuide(d, market, explicit) {
  const path = "/goldcraft/guides/auction-house/";
  let moverBox = "";
  if (d) {
    const h = topHouse(d);
    const mv = movers(d, h);
    const li = (x) => `<li><b>${esc(x.name)}</b>: ${money(x.now)} now, usually ${money(x.usual)}, about ${num(x.perDay)} sold a day</li>`;
    moverBox = live(d, `<p>At the <b>${esc(where(d, h))}</b> house, items that sell every day and are far from their usual price:</p><div class="cols movers"><div><h4>Below usual (worth a look to buy)</h4><ol>${mv.down.slice(0, 5).map(li).join("") || "<li class=dim>none right now</li>"}</ol></div><div><h4>Above usual (a good time to sell)</h4><ol>${mv.up.slice(0, 5).map(li).join("") || "<li class=dim>none right now</li>"}</ol></div></div>`);
  }
  const toc = [["houses", "How the auction houses are split"], ["fees", "Fees: the cut and the deposit"], ["which", "Which house to sell at"], ["pricing", "How to price"], ["flipping", "Flipping"], ["scanning", "Scanning prices"]];
  const body = `
<section id="houses"><h2>How the auction houses are split</h2>
<p class="gd-answer">WoW Forever has no realms, so each auction house serves a whole region: one market per faction and ruleset. Alliance capitals share one market, Horde capitals share another, and the neutral Blackwater house, run by goblins in Gadgetzan, Booty Bay and Everlook, is open to both factions.</p>
<p>The rulesets (Normal, PvP, RP and RP-PvP) each have their own houses, and US and EU are separate. So the same item can have very different prices for different players: always check prices for your own region, ruleset and faction. The live numbers here are for <b>${esc(market.label)}</b> realms; pick yours above.</p>
</section>

<section id="fees"><h2>Fees: the cut and the deposit</h2>
<ul class="gd-list">
<li><b>The cut:</b> when an item sells, the house keeps <b>5%</b> at a faction house or <b>15%</b> at the neutral Blackwater house.</li>
<li><b>The deposit:</b> paid when you list, refunded when the item sells, kept if you cancel or the auction expires. Longer auctions cost a bigger deposit. The minimum deposit dropped to 1 copper in November 2026, so cheap items no longer lose a silver every time they don't sell.</li>
</ul>
<p>Worked example: an item that sells for 2 gold pays you 1g 90s at a faction house and 1g 70s at Blackwater.</p>
</section>

<section id="which"><h2>Which house to sell at</h2>
<p>Sell at your faction's house unless the neutral house pays clearly more. Because the cut is 15% instead of 5%, a price at Blackwater has to be about <b>12% higher</b> to leave you the same gold:</p>
<div class="tbl" tabindex="0" role="region" aria-label="Scrollable table"><table><thead><tr><th>Faction house price</th><th>You get (5%)</th><th>Blackwater price needed to match</th></tr></thead><tbody>
${[[10000, "1g"], [50000, "5g"], [100000, "10g"], [500000, "50g"]].map(([c, t]) => `<tr><td>${t}</td><td>${money(c * 0.95)}</td><td>${money(Math.ceil(c * 0.95 / 0.85))}</td></tr>`).join("")}
</tbody></table></div>
<p>The neutral house is also where Alliance and Horde trade with each other, so an item that's scarce for one faction can sell there for much more.</p>
</section>

<section id="pricing"><h2>How to price</h2>
<ul class="gd-list">
<li><b>Know the usual price.</b> Look past today's lowest listing to what the item has sold for over the last week or two.</li>
<li><b>Undercut a little, not a lot.</b> A copper or two under the lowest real listing sells first; a big undercut gives your margin away and drags the price down for everyone, you included.</li>
<li><b>Ignore bait.</b> One or two listings far below the rest, or a lone listing far above, aren't the market.</li>
<li><b>Match what sells.</b> Post about what the house buys in a day or two, not a week's worth: unsold stock means lost deposits and reposting.</li>
<li><b>Don't sell below vendor price.</b> If a vendor pays more than your listing would after the cut, sell to the vendor.</li>
</ul>
</section>

<section id="flipping"><h2>Flipping</h2>
<p>Buy below the usual price, relist nearer it. Check that the item sells every day, that the gap is bigger than the cut plus a little margin, and that you aren't buying more than sells in a couple of days. Spread your gold over several items rather than one.</p>
${moverBox}
</section>

<section id="scanning"><h2>Scanning prices</h2>
<p>The game lets you scan the whole auction house about once every 15 minutes, shared across all three houses for your account; searching for single items works any time. Addons build their prices from these scans, so prices for a house you haven't visited lately get old. Blizzard also publishes a snapshot of every WoW Forever auction house about once an hour, and the free <a href="/goldcraft/companion/">GoldCraft Companion</a> brings it into the game with prices other players share. The live numbers on these pages come from the same two sources: Blizzard's snapshot, and a player's scan where it's newer.</p>
</section>`;
  return article({
    d, market, explicit, path, toc, body,
    title: "WoW Forever auction house guide: fees, which house, pricing | GoldCraftForever",
    h1: "WoW Forever auction house guide",
    description: "How the WoW Forever auction house works: the 5% and 15% cut, the deposit, when the neutral Blackwater house is worth it, how to price, flipping, and items far from their usual price right now.",
    lead: `<p class="lede">Fees, which house to sell at, how to price and how to flip without getting stuck with stock.</p>`,
  });
}
