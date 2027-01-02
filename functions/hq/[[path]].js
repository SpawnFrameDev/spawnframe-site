// SpawnFrame HQ (2026-12-20): Zack's private stats page. The page itself is built every 2 hours by
// github.com/SpawnFrameDev/spawnframe-reports (hq.py, hq.yml) and stored in KV as "hq:page".
//
// Private by design: it is only served after Cloudflare Access has signed Zack in. Access puts a signed
// token (JWT) on every request it lets through; this function checks that token's signature against the
// team's public keys, its audience (this Access app) and its expiry. With ACCESS_TEAM or ACCESS_AUD unset,
// or any check failing, the answer is a plain 404, so the page can't leak before Access is set up.
//
// Settings (Cloudflare Pages > Settings > Variables):
//   ACCESS_TEAM  the Zero Trust team name (the part before .cloudflareaccess.com)
//   ACCESS_AUD   the Access application's "Application Audience (AUD) Tag"
// /hq/videos lists the ready-to-post Shorts (KV "video:ready") and the weekly long video (KV "video:weekly"), and
// /hq/video/<id>.mp4 serves each file (KV "video:file:<id>", kept 7 days). Same sign-in as the page.
//
//   GH_DISPATCH_TOKEN (optional, secret) fine-grained GitHub token, Actions: read and write on
//                spawnframe-reports only. Turns on the "Refresh now" button.

import { buildItems, checkChange, fileName, SERIES } from "../_lib/content.js";
import { PRACTICE_ID, practiceData, practiceFile, practiceFiles } from "../_lib/practice.js";

const NOT_FOUND = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

let certs = { team: "", at: 0, keys: [] };

function b64url(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

async function keysFor(team) {
  if (certs.team !== team || Date.now() - certs.at > 3600e3) {
    const r = await fetch(`https://${team}.cloudflareaccess.com/cdn-cgi/access/certs`);
    if (!r.ok) throw new Error("certs " + r.status);
    certs = { team, at: Date.now(), keys: (await r.json()).keys || [] };
  }
  return certs.keys;
}

async function signedIn(request, env) {
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD) return null;
  const jwt = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!jwt) return null;
  const [h, p, s] = jwt.split(".");
  if (!h || !p || !s) return null;
  try {
    const head = JSON.parse(new TextDecoder().decode(b64url(h)));
    const body = JSON.parse(new TextDecoder().decode(b64url(p)));
    if (head.alg !== "RS256") return null;
    const jwk = (await keysFor(env.ACCESS_TEAM)).find((k) => k.kid === head.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(s), new TextEncoder().encode(`${h}.${p}`));
    const aud = Array.isArray(body.aud) ? body.aud : [body.aud];
    const now = Date.now() / 1000;
    if (!ok || !aud.includes(env.ACCESS_AUD) || !(body.exp > now) || body.iss !== `https://${env.ACCESS_TEAM}.cloudflareaccess.com`) return null;
    return body.email || "signed in";
  } catch {
    return null;
  }
}

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// one stored file. The practice video's files come from the code, never from storage
const stored = (env, kind, id) => (id === PRACTICE_ID ? practiceFile(kind) : env.PRICES_KV.get(`video:${kind}:${id}`, "arrayBuffer"));

async function imageFile(env, kind, id, download) {
  if (!/^[\w-]{6,80}$/.test(id) || !env.PRICES_KV) return NOT_FOUND();
  const buf = await stored(env, kind, id);
  if (!buf) return NOT_FOUND();
  const png = new Uint8Array(buf, 0, 1)[0] === 0x89, h = { ...HEADERS, "Content-Type": png ? "image/png" : "image/jpeg" };
  if (download) h["Content-Disposition"] = `attachment; filename="${await saveName(env, id)}-${kind === "card" ? "card" : kind === "cover2" ? "thumbnail-2" : "thumbnail"}.${png ? "png" : "jpg"}"`;
  return new Response(buf, { headers: h });
}

// Long videos (the weekly Market Watch) are over KV's 25 MB a value, so they're stored in pieces:
// "video:parts:<id>" = {size, chunk, parts}, then "video:part:<id>:0", ":1" and so on.
async function longVideo(env, id, info, request, download) {
  const h = { ...HEADERS, "Content-Type": "video/mp4", "Accept-Ranges": "bytes" }, size = info.size;
  const part = (i, type) => env.PRICES_KV.get(`video:part:${id}:${i}`, type);
  if (download) {
    h["Content-Disposition"] = `attachment; filename="${download.replace(/[^\w .-]/g, "")}"`;
    const { readable, writable } = new FixedLengthStream(size);
    (async () => {
      for (let i = 0; i < info.parts; i++) {
        const st = await part(i, "stream");
        if (!st) return writable.abort("missing piece");
        await st.pipeTo(writable, { preventClose: true });
      }
      await writable.close();
    })().catch(() => {});
    return new Response(readable, { headers: h });
  }
  const m = /bytes=(\d*)-(\d*)/.exec(request.headers.get("Range") || "") || [0, "0", ""];
  const start = m[1] ? +m[1] : Math.max(0, size - +m[2]);
  if (!(start >= 0 && start < size)) return new Response(null, { status: 416, headers: { ...h, "Content-Range": `bytes */${size}` } });
  // answer with at most 4 MB from one piece; the player asks again for the rest
  const i = Math.floor(start / info.chunk), want = m[1] && m[2] ? +m[2] : size - 1;
  const end = Math.min(want, size - 1, (i + 1) * info.chunk - 1, start + 4 * 1024 * 1024 - 1);
  const buf = await part(i, "arrayBuffer");
  if (!buf || end < start) return NOT_FOUND();
  return new Response(buf.slice(start - i * info.chunk, end + 1 - i * info.chunk), { status: 206, headers: { ...h, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) } });
}

async function videoFile(env, id, request, download) {
  if (!/^[\w-]{6,80}$/.test(id) || !env.PRICES_KV) return NOT_FOUND();
  const info = id === PRACTICE_ID ? null : await env.PRICES_KV.get("video:parts:" + id, "json");
  if (info) return longVideo(env, id, info, request, download);
  const buf = await stored(env, "file", id);
  if (!buf) return NOT_FOUND();
  const size = buf.byteLength;
  const h = { ...HEADERS, "Content-Type": "video/mp4", "Accept-Ranges": "bytes" };
  if (download) h["Content-Disposition"] = `attachment; filename="${download.replace(/[^\w .-]/g, "")}"`;
  const m = /bytes=(\d*)-(\d*)/.exec(request.headers.get("Range") || "");
  if (m && !download) {
    const start = m[1] ? +m[1] : size - +m[2];
    const end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
    if (!(start >= 0 && start <= end)) return new Response(null, { status: 416, headers: { ...h, "Content-Range": `bytes */${size}` } });
    return new Response(buf.slice(start, end + 1), { status: 206, headers: { ...h, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) } });
  }
  return new Response(buf, { headers: { ...h, "Content-Length": String(size) } });
}

function copyBox(label, text) {
  return `<div class="cp"><div class="cl">${esc(label)} <button type="button" data-copy>Copy</button></div><textarea readonly rows="${Math.min(8, String(text).split("\n").length + 2)}">${esc(text)}</textarea></div>`;
}

// The weekly Market Watch (KV "video:weekly", newest first): one long video with its thumbnail, titles, description and captions.
function weeklyCard(v, now) {
  const yt = v.youtube_id ? `<p class="warn"><b>Already posted.</b> <a href="https://www.youtube.com/watch?v=${esc(v.youtube_id)}">See it on YouTube</a>. Don't post it again.</p>`
    : now - v.snapshot > 12 * 3600 ? `<p class="warn">Prices were last checked ${ago(now - v.snapshot)} ago. Ask Claude for a same-day check before posting.</p>` : "";
  return `<section class="v"><h2>${esc(v.name)} <small>YouTube, long video · ${esc(v.length)}</small></h2>
<p class="dim">Covers ${esc(v.covers)}. ${esc(v.market)}. Figures checked ${esc(v.checked)}.</p>${yt}
<video class="wide" src="/hq/video/${esc(v.id)}.mp4" poster="/hq/cover/${esc(v.id)}" controls playsinline preload="metadata"></video>
<p><a class="dl" href="/hq/video/${esc(v.id)}.mp4?download=1">Download video (${esc(v.mb)} MB)</a> <a class="dl" href="/hq/cover/${esc(v.id)}?download=1">Download thumbnail</a> <a class="dl" href="/hq/captions/${esc(v.id)}">Download captions</a></p>
${(v.titles || []).map((t, i) => copyBox(i ? `Title, option ${i + 1}` : "Title", t)).join("")}${copyBox("Description", v.description)}
${(v.notes || []).length ? `<ul class="dim">${v.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}</section>`;
}

function ago(sec) {
  const m = Math.round(sec / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

async function videosPage(env) {
  const now = Date.now() / 1000;
  const all = (env.PRICES_KV && (await env.PRICES_KV.get("video:ready", "json"))) || [];
  const history = (env.PRICES_KV && (await env.PRICES_KV.get("video:history", "json"))) || [];
  const weekly = (env.PRICES_KV && (await env.PRICES_KV.get("video:weekly", "json"))) || [];
  const byId = Object.fromEntries(history.map((h) => [h.id, h]));
  const isPosted = (v) => ["youtube", "instagram", "tiktok"].some((p) => byId[v.id]?.[p + "_id"] || byId[v.id]?.[p + "_published"]);
  const fresh = all.filter((v) => !(v.expires && v.expires < now) && v.format === "animated");   // the silent videos stopped Dec 28, 2026
  const list = [...fresh.filter((v) => !isPosted(v)), ...fresh.filter(isPosted)];   // posted ones last, marked
  const posted = (h, p) => h && (h[p + "_id"] || h[p + "_published"])
    ? `<b style="color:#3DDC97">posted</b>${h[p + "_published"] ? " " + esc(h[p + "_published"]) : ""}`
    : `<span style="color:#FFB020">${p === "tiktok" ? "not recorded" : "not posted yet"}</span>`;
  const slotName = { "9am": "9 AM", "1pm": "1 PM", "7pm": "7 PM" };
  const bestCard = {};
  for (const v of list) if (v.images) {
    const d = new Date(v.made * 1000).toLocaleDateString("en-US", { timeZone: "America/New_York" });
    if (!bestCard[d] || v.score > bestCard[d].score) bestCard[d] = v;
  }
  const strongest = new Set(Object.values(bestCard).map((v) => v.id));
  const cards = list.map((v) => {
    const made = new Date(v.made * 1000).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    const rows = Object.entries(v.houses || {}).map(([h, x]) => `<tr><td>${esc(h)}</td><td>${esc(x.now)}</td><td>${esc(x.usual)} (${x.vs_usual > 0 ? "+" : ""}${x.vs_usual}%)</td><td>${esc(x.profit_now)}</td><td>${esc(x.profit_usual)}</td><td>≥${x.sold_a_day_at_least}</td><td>${x.listings ?? "?"}</td></tr>`).join("");
    const age = now - v.snapshot, h = byId[v.id];
    const stale = age > 2 * 3600
      ? `<p class="warn">Prices are ${ago(age)} old. They may have moved since: check the <a href="https://spawnframe.dev/goldcraft/market/?market=${esc(v.market_slug || "")}">market page</a> before posting, or skip this one.</p>` : "";
    return `<section class="v"><h2>${esc(slotName[v.slot] || v.slot)} · ${esc(v.item)} <small>${esc(v.market)} · ${esc(v.category_label)} </small></h2>
<p class="dim">Made ${esc(made)} ET from the ${esc(v.when)} snapshot (${ago(age)} old now). Ref ${esc(v.ref || v.id)}. Checks: figures ${esc(v.checks?.figures)}, layout ${esc(v.checks?.layout)}.</p>
<p class="dim">YouTube: ${posted(h, "youtube")} · Instagram: ${posted(h, "instagram")} · TikTok: ${posted(h, "tiktok")}</p>${isPosted(v) ? `<p class="warn"><b>Already posted.</b> Don't post this video again. Only use it for a platform that still says "not posted yet" or "not recorded", after checking that profile.</p>` : stale}
<div class="row"><video src="/hq/video/${esc(v.id)}.mp4" controls playsinline preload="metadata"></video>
<div class="info"><p><b>${esc(v.headline)}</b> ${esc(v.why)}.</p>
${v.material_cost ? `<p class="dim">${esc(v.profession)}: ${esc((v.materials || []).join(" + "))} (${esc(v.material_cost)} a craft). Best house: Alliance → ${esc(v.best_house?.Alliance)}, Horde → ${esc(v.best_house?.Horde)}.</p>` : ""}
${v.episode ? `<p>Clip from <a href="https://www.youtube.com/watch?v=${esc(v.episode.youtube_id)}">${esc(v.episode.name)}</a>. On YouTube, open this Short in Studio, then set <b>Related video</b> to that episode.</p>` : ""}
<p class="dim">Risks: ${esc((v.risks || []).join("; ") || "none flagged")}</p>
<a class="dl" href="/hq/video/${esc(v.id)}.mp4?download=1">Download video</a></div></div>
${rows ? `<div class="t"><table><tr><th>House</th><th>Now</th><th>Usual</th><th>Profit now</th><th>Profit usual</th><th>Sold/day</th><th>Listings</th></tr>${rows}</table></div>` : ""}
${v.images ? `<div class="imgs"><div><img src="/hq/card/${esc(v.id)}" alt="Market card"><a class="dl" href="/hq/card/${esc(v.id)}?download=1">Download card</a>${strongest.has(v.id) ? ` <span class="best">Today's strongest card: post this one</span>` : ""}</div>
<div><img src="/hq/cover/${esc(v.id)}" alt="Cover" class="cov"><a class="dl" href="/hq/cover/${esc(v.id)}?download=1">Download cover</a></div></div>
${copyBox("Instagram card caption", v.card_caption)}` : ""}
${copyBox("YouTube title", v.youtube?.title)}${copyBox("YouTube description", v.youtube?.description)}${copyBox("Instagram caption", v.instagram?.caption)}${v.tiktok?.caption ? copyBox("TikTok caption", v.tiktok.caption) + `<p class="dim">TikTok settings: ${esc(v.tiktok.settings)}</p>` : ""}
<p class="dim">Links: YouTube → spawnframe.dev/yt (channel profile link). Instagram → spawnframe.dev/ig (bio). TikTok → spawnframe.dev/tt (bio). Facebook → spawnframe.dev/fb (page links).</p></section>`;
  }).join("") || `<p class="dim">No Shorts ready right now.</p>`;
  const status = (h) => h.status === "skipped" ? "skipped"
    : h.youtube_id || h.instagram_id || h.tiktok_published ? "published"
    : h.made && now - h.made > 7 * 86400 ? "expired" : "ready";
  const recent = history.filter((h) => h.made && now - h.made < 14 * 86400).sort((x, y) => y.made - x.made).map((h) =>
    `<tr><td>${esc(h.date)}</td><td>${esc(slotName[h.slot] || h.slot)}</td><td>${esc(h.item || "–")}</td><td>${status(h)}</td>`
    + `<td>${h.youtube_id ? `<a href="https://www.youtube.com/shorts/${esc(h.youtube_id)}">${esc(h.youtube_id)}</a>` : "–"}</td>`
    + `<td>${h.instagram_id ? `<a href="https://www.instagram.com/p/${esc(h.instagram_id)}/">${esc(h.instagram_id)}</a>` : "–"}</td>`
    + `<td>${h.pool ? `${h.pool.distinct} distinct of ${h.pool.qualified}` : "–"}</td></tr>`).join("") || `<tr><td colspan="7" class="dim">Nothing yet.</td></tr>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Ready to post · SpawnFrame HQ</title>
<style>body{margin:0;background:#060A12;color:#C5D1E0;font:15px/1.5 system-ui,sans-serif}main{max-width:980px;margin:0 auto;padding:22px 16px 60px}
h1{color:#F4F7FB;font-size:24px;margin:0 0 4px}h2{color:#F4F7FB;font-size:18px;margin:0 0 6px}h2 small{color:#8A99B0;font-weight:500;font-size:14px}
a{color:#00E5FF}.dim{color:#8A99B0;font-size:13px}.v{background:#0B1324;border:1px solid #233354;border-radius:14px;padding:16px;margin:18px 0}
.row{display:flex;gap:16px;flex-wrap:wrap}video{width:240px;max-width:100%;border-radius:10px;background:#000}video.wide{width:100%;max-width:720px;aspect-ratio:16/9;display:block}.v p .dl{margin-right:6px}.info{flex:1;min-width:240px}
.dl{display:inline-block;background:#00E5FF;color:#06121c;font-weight:700;text-decoration:none;border-radius:8px;padding:9px 14px;margin-top:6px}
.t{overflow-x:auto;margin:12px 0}table{border-collapse:collapse;font-size:13px;width:100%}td,th{text-align:left;padding:5px 8px;border-bottom:1px solid #233354;white-space:nowrap}th{color:#8A99B0}
.warn{background:#2a1d08;border:1px solid #6b4a12;color:#FFD48A;border-radius:8px;padding:8px 10px;font-size:13px}.imgs{display:flex;gap:16px;flex-wrap:wrap;margin:12px 0}.imgs img{display:block;width:240px;border-radius:10px;margin-bottom:6px}.imgs img.cov{width:135px}.best{display:inline-block;color:#06121c;background:#FFB020;border-radius:6px;padding:3px 8px;font-size:12px;font-weight:700;margin-top:6px}.cp{margin:10px 0}.cl{font-size:13px;color:#8A99B0;margin-bottom:4px}textarea{width:100%;box-sizing:border-box;background:#060A12;color:#F4F7FB;border:1px solid #233354;border-radius:8px;padding:8px;font:13px/1.45 system-ui;resize:vertical}
button{background:#131F38;color:#00E5FF;border:1px solid #233354;border-radius:6px;padding:2px 10px;font:inherit;font-size:12px;cursor:pointer;margin-left:6px}</style></head>
<body><main><p><a href="/hq/">← HQ</a> · <a href="/hq/content">Try the new Content Manager</a></p><h1>Ready to post</h1>
<p class="dim">Made from WoW Forever market data. Review each one, then post it yourself: download the video, upload it to YouTube Shorts, Instagram Reels and TikTok, and paste the title and captions. Videos are kept for 7 days.</p>
${weekly.length ? `<h2 style="margin-top:24px">Weekly Market Watch</h2>${weekly.slice(0, 2).map((v) => weeklyCard(v, now)).join("")}<h2 style="margin-top:28px">Shorts</h2>` : ""}
${cards}
<h2 style="margin-top:28px">Last 14 days</h2>
<div class="t"><table><tr><th>Date</th><th>Slot</th><th>Item</th><th>Status</th><th>YouTube</th><th>Instagram</th><th>Stories that qualified</th></tr>${recent}</table></div>
<p class="dim">Skipped = no story passed the score and checks for that slot (no weak videos to fill a quota). Expired = not posted within 7 days; the file is gone. "Posted" is filled in once the analytics job finds the post by its Ref line.</p>
<script>document.addEventListener("click",e=>{const b=e.target.closest("[data-copy]");if(!b)return;const t=b.closest(".cp").querySelector("textarea");navigator.clipboard.writeText(t.value).then(()=>{b.textContent="Copied";setTimeout(()=>b.textContent="Copy",1500)},()=>{t.select()})});</script>
</main></body></html>`;
}

// The Content Manager (2026-12-29): every video as a small card, its full package one click away. hq-content.js draws it.
// Changes are kept one key each, never rewritten. Two places keep them apart from the real records: any address other than
// spawnframe.dev (Cloudflare's preview copies), and the practice page /hq/content?test=1 with its own made-up video.
const practice = (url) => url.hostname !== "spawnframe.dev" || url.searchParams.get("test") === "1";
const eventPrefix = (test) => (test ? "content-test:event:" : "content:event:");
async function names(env, prefix, max = 6) {
  const out = []; let cursor;
  do { const r = await env.PRICES_KV.list({ prefix, cursor }); out.push(...r.keys); cursor = r.list_complete ? null : r.cursor; } while (cursor && --max > 0);
  if (cursor) throw new Error("too many keys under " + prefix);   // never show a half-read history as the truth
  return out;
}
async function contentData(env, test, now) {
  const get = (k, d) => env.PRICES_KV.get(k, "json").then((v) => v || d), events = names(env, eventPrefix(test)).then((k) => k.map((x) => x.metadata).filter(Boolean));
  if (test) return { ...practiceData(now, new Date(now * 1000).toLocaleDateString("en-CA", { timeZone: "America/New_York" })), events: await events, files: practiceFiles() };
  const [ready, history, weekly, items, ev, files] = await Promise.all([get("video:ready", []), get("video:history", []), get("video:weekly", []), get("content:items", {}), events, names(env, "video:")]);
  return { ready, history, weekly, items, events: ev, files: new Map(files.map((k) => [k.name, k.metadata?.sha256 || ""])) };
}
// "wow-forever-iron-strut-engineering" for a download, from the video's saved details
async function saveName(env, id) { if (id === PRACTICE_ID) return id; const x = ((await env.PRICES_KV.get("content:items", "json")) || {})[id]; return fileName(x && x.file, id); }

export function contentPage(items, now, extra = {}) {
  const json = JSON.stringify({ items, now, series: SERIES, ...extra }).replace(/</g, "\\u003c");
  const opt = (o) => Object.entries(o).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Content Manager · SpawnFrame HQ</title>
<link rel="stylesheet" href="/hq-content.css"></head><body><main id="app"><p style="margin:0 0 6px"><a href="/hq/">← HQ</a></p><h1>Content Manager</h1>${extra.practice ? `<p class="warn">Practice page. Changes here are kept apart from the real records.</p>` : ""}
<div id="tiles" role="group" aria-label="Videos by status"></div><div id="more" role="group" aria-label="Other statuses"></div>
<div class="bar" role="group" aria-label="View"><button type="button" data-v="queue">Publishing queue</button><button type="button" data-v="long">Long videos</button><button type="button" data-v="short">Shorts</button><button type="button" data-v="published">Published</button><button type="button" data-v="all">All</button></div>
<details class="fold"><summary>Filter</summary><form id="filters"><label>Series<select name="series"><option value="">All series</option>${opt(SERIES)}</select></label>
<label>Platform<select name="platform"><option value="">All platforms</option><option value="youtube">YouTube</option><option value="instagram">Instagram</option><option value="tiktok">TikTok</option></select></label>
<label>Status there<select name="state" disabled><option value="">Any status</option><option value="unposted">Not posted</option><option value="scheduled">Scheduled</option><option value="published">Posted</option><option value="nolink">Posted, link missing</option><option value="unconfirmed">Not confirmed</option></select></label>
<label>From<input type="date" name="from"></label><label>To<input type="date" name="to"></label><label>Search<input type="search" name="q" placeholder="Title or topic"></label><button type="button" data-clear>Clear</button></form></details>
<p class="dim" id="count" role="status" style="margin:12px 0 0"></p><div id="list"></div></main>
<dialog id="pkg" aria-labelledby="pt"></dialog><script type="application/json" id="hq-data">${json}</script><script src="/hq-content.js"></script></body></html>`;
}

export async function onRequest({ request, env, params }) {
  if (!(await signedIn(request, env))) return NOT_FOUND();
  const sub = (params.path || []).join("/");
  const url = new URL(request.url);

  if (sub === "refresh" && request.method === "POST") {
    // only from this site's own button (the Access cookie alone isn't enough against another site posting here)
    if (request.headers.get("Origin") !== url.origin || !env.GH_DISPATCH_TOKEN) return NOT_FOUND();
    const r = await fetch("https://api.github.com/repos/SpawnFrameDev/spawnframe-reports/actions/workflows/hq.yml/dispatches", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`, Accept: "application/vnd.github+json", "User-Agent": "spawnframe-hq" },
      body: JSON.stringify({ ref: "main" }),
    });
    return Response.redirect(`${url.origin}/hq/?refresh=${r.ok ? "started" : "failed"}`, 303);
  }
  if (request.method === "GET" && sub === "videos") {
    return new Response(await videosPage(env), { headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8" } });
  }
  if (request.method === "GET" && sub === "content" && env.PRICES_KV) {
    const now = Math.floor(Date.now() / 1000), test = practice(url);
    return new Response(contentPage(buildItems(await contentData(env, test, now), now), now, test ? { practice: true } : {}), { headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8" } });
  }
  if (request.method === "POST" && sub === "content/status" && env.PRICES_KV) {
    // same rule as the refresh button: only this site's own page may post here
    const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...HEADERS, "Content-Type": "application/json" } });
    if (request.headers.get("Origin") !== url.origin || !(request.headers.get("Content-Type") || "").startsWith("application/json")) return NOT_FOUND();
    const text = await request.text(); let c;
    if (text.length > 4000) return json({ error: "That change is too long." }, 413);
    try { c = JSON.parse(text); } catch { return json({ error: "That change can't be read." }, 400); }
    const test = practice(url), now = Date.now() / 1000, sec = Math.floor(now), data = await contentData(env, test, sec), items = buildItems(data, sec), one = (l) => l.find((i) => i.id === c?.id);
    const done = data.events.some((e) => e.id === c?.id && c.change && e.n.endsWith("-" + c.change));
    if (done) return json({ item: one(items) });   // the same save sent twice counts once
    const r = checkChange(items, c, now);
    if (r.conflict) return json({ error: "This video changed since you opened it, so nothing was saved. The latest is shown now: check it, then save again.", item: one(items) }, 409);
    if (r.error) return json({ error: r.error }, 400);
    try { await env.PRICES_KV.put(`${eventPrefix(test)}${r.event.id}:${r.event.n}`, "", { metadata: r.event }); } catch { return json({ error: "Not saved. Cloudflare didn't accept it: try again in a minute." }, 503); }
    return json({ item: one(buildItems({ ...data, events: [...data.events, r.event] }, sec)) });
  }
  // no .png/.jpg on these addresses: _routes.json sends any path ending in an image extension to static files,
  // so it would never reach this function (and its sign-in check)
  const im = /^(card|cover2?)\/([\w-]+)$/.exec(sub);
  if (request.method === "GET" && im) return imageFile(env, im[1], im[2], url.searchParams.has("download"));
  const cm = /^captions\/([\w-]{6,80})$/.exec(sub);
  if (request.method === "GET" && cm && env.PRICES_KV) {
    const t = await stored(env, "captions", cm[1]);
    return t ? new Response(t, { headers: { ...HEADERS, "Content-Type": "application/x-subrip; charset=utf-8", "Content-Disposition": `attachment; filename="${await saveName(env, cm[1])}.srt"` } }) : NOT_FOUND();
  }
  const vm = /^video\/([\w-]+)\.mp4$/.exec(sub);
  if (request.method === "GET" && vm) {
    return videoFile(env, vm[1], request, url.searchParams.has("download") ? `${await saveName(env, vm[1])}.mp4` : "");
  }
  if (sub !== "" || request.method !== "GET") return NOT_FOUND();

  let page = env.PRICES_KV ? await env.PRICES_KV.get("hq:page") : null;
  if (!page) {
    page = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>SpawnFrame HQ</title>
<body style="background:#060A12;color:#C5D1E0;font:16px system-ui;padding:24px">The first HQ page hasn't been built yet. It appears after the HQ workflow's first run.</body>`;
  }
  const state = url.searchParams.get("refresh");
  const note = state === "started" ? "Refreshing: reload in about a minute."
    : state === "failed" ? "Couldn't start a refresh. The next scheduled one still runs." : "";
  const button = env.GH_DISPATCH_TOKEN
    ? `<form method="post" action="/hq/refresh" style="margin:14px 0 0"><button style="background:#0B1324;color:#00E5FF;border:1px solid #233354;border-radius:8px;padding:8px 14px;font:inherit;cursor:pointer">Refresh now</button>${note ? ` <span style="color:#8A99B0;font-size:13px">${note}</span>` : ""}</form>`
    : "";
  const manager = `<p style="margin:14px 0 0"><a href="/hq/content" style="color:#00E5FF">Content Manager (trial)</a></p>`;
  return new Response(page.replace("<!--refresh-->", manager + button), { headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8" } });
}
