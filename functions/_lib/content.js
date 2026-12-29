// HQ Content Manager data (2026-12-29, revised after the COO's code review). Joins what the video jobs save in KV into one list.
//   video:ready / video:history / video:weekly   as before
//   content:items            lasting details per video (series, topic, planned time, checks, facts, sources). Text only
//   content:event:<id>:<n>   one key per change Zack records, never overwritten. The current state is the events read in order,
//                            so two quick saves, or two open tabs, can't wipe each other out, and the history is always there
// Rules: unknown is never "not posted"; approval is its own act, for one version of a video; recording a post never approves it;
// a missing, stale or future check blocks "ready".

export const SERIES = {
  weekly: "Weekly Market Watch", daily: "Daily Market Watch", gold: "Gold Academy", myths: "Gold-Making Myths",
  hotfix: "Hotfix Watch", academy: "WoW Forever Academy", class: "Class Spotlight", coming: "What's Coming",
};
export const PLATFORMS = ["youtube", "instagram", "tiktok"];
export const STATES = ["unposted", "scheduled", "published", "nolink", "unconfirmed", "na"];
const NAME = { youtube: "YouTube", instagram: "Instagram", tiktok: "TikTok" }, TIKTOK = "spawnframe.dev";
const SLOT = { "9am": 9, "1pm": 13, "7pm": 19, manual: 12 };
export const ID = /^[\w-]{4,80}$/;

// "2026-12-29" + hour in New York -> seconds since 1970, right on both sides of a clock change
export function etTime(date, hour) {
  const guess = Date.parse(`${date}T${String(hour).padStart(2, "0")}:00:00Z`);
  if (!Number.isFinite(guess)) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric" })
    .formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  return (guess + (guess - Date.UTC(+p.year, p.month - 1, +p.day, +p.hour))) / 1000;
}

// A post's link -> {key, url} in one standard form, or {error}. Profile pages, home pages and short links are refused.
export function postLink(platform, text) {
  let u;
  try { u = new URL(String(text).trim()); } catch { return { error: "That isn't a full web address." }; }
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, ""), path = u.pathname, n = NAME[platform];
  if (u.protocol !== "https:" || u.username || u.port) return { error: "The link must start with https://" };
  if (platform === "youtube") {
    const id = host === "youtu.be" ? path.slice(1) : host === "youtube.com" ? (/^\/(?:shorts|live|embed)\/([^/]+)\/?$/.exec(path) || [])[1] || (path === "/watch" ? u.searchParams.get("v") : "") : "";
    if (!/^[\w-]{11}$/.test(id || "")) return { error: "That isn't a link to one YouTube video." };
    return { key: "youtube:" + id, url: "https://www.youtube.com/watch?v=" + id };
  }
  if (platform === "instagram") {
    const m = host === "instagram.com" && /^\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/([\w-]{5,40})\/?$/.exec(path);
    if (!m) return { error: /\/share\//.test(path) ? "That's a share link. Open it, then copy the full address of the post." : "That isn't a link to one Instagram post." };
    return { key: "instagram:" + m[1], url: `https://www.instagram.com/p/${m[1]}/` };
  }
  if (host === "vm.tiktok.com" || host === "vt.tiktok.com" || (host === "tiktok.com" && path.startsWith("/t/"))) return { error: "That's a short TikTok link. Open it, then copy the full address of the video." };
  const m = host === "tiktok.com" && /^\/@([\w.]+)\/(?:video|photo)\/(\d{8,25})\/?$/.exec(path);
  if (!m) return { error: `That isn't a link to one ${n} video.` };
  if (m[1].toLowerCase() !== TIKTOK) return { error: `That video is on @${m[1]}, not @${TIKTOK}.` };
  return { key: "tiktok:" + m[2], url: `https://www.tiktok.com/@${TIKTOK}/video/${m[2]}` };
}

const str = (v, n = 6000) => (typeof v === "string" ? v.slice(0, n) : "");
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const safeUrl = (v) => { try { const u = new URL(v); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; } };
const link = (x) => (x && typeof x === "object" ? { title: str(x.title, 200), url: safeUrl(x.url) } : { title: str(x, 200), url: null });
export const fileName = (s, fallback) => (str(s, 90).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || fallback);
const seconds = (s) => { const m = /^(\d+):(\d\d)$/.exec(s || ""); return m ? m[1] * 60 + +m[2] : null; };
// a check is {type: "live" | "facts" | "dated", at, scope, result: "pass" | "fail"}. Nothing is dropped or assumed: an unknown type or
// a missing result stays visible and blocks "ready"
const checks = (list) => (Array.isArray(list) ? list : []).map((c) => ({ type: str(c?.type, 20), at: num(c?.at), scope: str(c?.scope, 200), result: str(c?.result, 20) }));
const LABELS = ["Confirmed", "Seen in game", "Reported", "Our view"];
// Which checks a video must have. Prices on screen need a price check, and series about the game need a facts check.
// "dated" (a report about a past week) only stands in for live prices in the weekly episode and its clips
export function needs(i) {
  const recap = i.series === "weekly" || i.origin === "clip", price = recap ? ["live", "dated"] : ["live"], out = [];
  if (i.market || ["weekly", "daily"].includes(i.series)) out.push(price);
  if (i.facts.length || ["hotfix", "academy", "class", "coming"].includes(i.series)) out.push(["facts"]);
  return out.length ? out : [["live", "facts"]];   // gold lessons and myths: at least one of the two
}
// Everything about the checks that doesn't depend on the clock. The page adds the time rules
function blocks(i) {
  const N = { live: "Prices", facts: "Facts", dated: "Dated report" }, out = [];
  if (!i.checks.length) out.push("No check is recorded. Ask Claude for one before posting.");
  for (const c of i.checks) {
    if (!N[c.type]) out.push(`A check has an unknown type${c.type ? ` ("${c.type}")` : ""}, so it doesn't count.`);
    else if (c.result === "fail") out.push(`${N[c.type]}: the check failed. Don't post this version.`);
    else if (c.result !== "pass") out.push(`${N[c.type]}: no passing result is recorded.`);
    else if (!c.scope) out.push(`${N[c.type]}: it isn't recorded what was checked.`);
  }
  if (i.checks.length) for (const any of needs(i)) if (!i.checks.some((c) => any.includes(c.type))) out.push(`This video needs a ${any.map((t) => ({ live: "price", facts: "facts", dated: "dated report" })[t]).join(" or ")} check, and none is recorded.`);
  if (i.checks.some((c) => c.type === "facts") && !i.facts.length) out.push("Facts: no claims are listed, so there's nothing to show what was checked.");
  for (const f of i.facts) {
    const t = `"${f.claim || "Unnamed claim"}"`;
    if (f.result === "fail") out.push(`Failed fact: ${t}. Remove or reword it.`);
    else if (f.result !== "pass") out.push(`No passing result for ${t}.`);
    else if (!f.claim || !LABELS.includes(f.label) || !f.scope || !f.at) out.push(`The record for ${t} is incomplete.`);
    else if (["Confirmed", "Reported"].includes(f.label) && !f.source.url) out.push(`No source link for ${t}.`);
  }
  return out;
}
// one version = everything that will be posted, and the exact files. If any of it changes, an earlier approval no longer counts.
// Check times and results aren't part of it: repeating a check on the day must not cancel an approval
export function version(o) {
  const t = JSON.stringify(o); let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

const FOUND = {   // posts the stats job matched to a video by its Ref line
  youtube: (h) => h.youtube_id && { id: h.youtube_id, url: `https://www.youtube.com/watch?v=${h.youtube_id}`, at: h.youtube_published },
  instagram: (h) => h.instagram_id && { id: h.instagram_id, url: `https://www.instagram.com/p/${h.instagram_id}/`, at: h.instagram_published },
  tiktok: (h) => h.tiktok_published && { id: "seen", url: safeUrl(h.tiktok_url), at: h.tiktok_published },
};

function platforms(h, evs, x, unsure, only) {
  return Object.fromEntries(PLATFORMS.map((p) => {
    const mine = evs.filter((e) => e.platform === p), last = mine.at(-1), found = FOUND[p](h), seen = last ? last.n : "";
    const wrong = found && mine.some((e) => e.rejects === found.id);
    if (found && !wrong) return [p, { state: found.url ? "published" : "nolink", url: found.url || (last && last.url) || null, at: str(found.at, 40) || null, how: "found", foundId: found.id, seen }];
    if (last) return [p, { state: last.state, url: last.url || null, when: num(last.when), at: last.posted || null, how: "recorded", seen }];
    if ((x.na || []).includes(p) || (only && p !== only)) return [p, { state: "na", seen }];
    return [p, { state: wrong || unsure || (x.unconfirmed || []).includes(p) ? "unconfirmed" : "unposted", seen }];
  }));
}

// files: the KV names that exist right now ("video:file:<id>"...) with the fingerprint each was uploaded with (a Map), or null when not read
export function buildItems({ ready = [], history = [], weekly = [], items = {}, events = [], files = null }, now) {
  const out = [], pack = Object.fromEntries(ready.map((r) => [r.id, r])), by = {};
  for (const e of [...events].sort((a, b) => (a.n < b.n ? -1 : 1))) (by[e.id] ||= []).push(e);
  const has = (kind, id, guess) => (files ? files.has(`video:${kind}:${id}`) : guess);
  // the files' fingerprints. A file uploaded without one can't be told apart from another version, so it can't be approved
  const media = (id) => (files ? [...files].filter(([k]) => { const p = k.split(":"); return p[2] === id && ["file", "parts", "part", "cover", "cover2", "captions"].includes(p[1]); }).map(([k, v]) => [k, v || ""]).sort((a, b) => (a[0] < b[0] ? -1 : 1)) : []);
  const finish = (i, evs) => {
    const m = i.archived ? [] : media(i.id), t = i.text;
    i.version = version([m, i.title, t, i.files.name, i.form, i.series, i.also, i.topic, i.origin, i.episode, i.playlist, i.related, i.notes, i.market, i.sources, i.facts.map((f) => [f.claim, f.label, f.source, f.scope])]);
    i.blocks = i.archived ? [] : blocks(i);
    const gaps = [!m.length || m.some(([, v]) => !v) ? "files" : "", !t || !(t.titles || []).length || !t.description ? "YouTube text" : "", i.form === "short" && !(t && t.instagram) ? "Instagram caption" : "", i.form === "short" && !(t && t.tiktok) ? "TikTok caption" : "", !i.known ? "details" : ""].filter(Boolean);
    i.incomplete = !i.archived && i.files.video && gaps.length ? `The package isn't complete (${gaps.join(", ")}). Ask Claude to upload it again.` : "";
    delete i.known;
    const ap = evs.filter((e) => e.approve !== undefined).at(-1);
    i.approval = !ap ? "none" : !ap.approve ? "withdrawn" : ap.version === i.version ? "approved" : "changed"; i.approvedAt = ap && ap.approve ? ap.at : null;
    return i;
  };
  const base = (id, x, evs) => {
    return { known: !!SERIES[x.series], also: (x.also || []).filter((s) => SERIES[s]), facts: (Array.isArray(x.facts) ? x.facts : []).slice(0, 60).map((f) => f || {}).map((f) => ({ claim: str(f.claim, 300), label: str(f.label, 30), source: link(f.source), published: str(f.published, 40), at: num(f.at), result: str(f.result, 20), scope: str(f.scope, 200) })),
      sources: (Array.isArray(x.sources) ? x.sources : []).map(link), related: x.related ? link(x.related) : null, views: num(x.views), viewsAt: str(x.viewsAt, 40),
      log: evs.slice(-30).map((e) => ({ at: e.at, platform: e.platform || null, state: e.state || null, approve: e.approve, url: e.url || null, minutes: num(e.minutes) })), rev: evs.length };
  };
  const covers = (id, guess) => ["cover", "cover2"].filter((k) => has(k, id, guess && k === "cover")).map((k) => `/hq/${k}/${id}`);
  for (const w of weekly) {
    if (!ID.test(w.id || "")) continue;
    const x = items[w.id] || {}, evs = by[w.id] || [], file = has("parts", w.id, !(num(w.snapshot) && w.snapshot + 20 * 86400 < now)) || has("file", w.id, false), titles = (w.titles || []).map((t) => str(t, 200)).filter(Boolean);
    out.push(finish({
      id: w.id, ref: null, form: "long", series: "weekly", topic: str(x.topic, 200), origin: "original", title: titles[0] || str(w.name, 200), name: str(w.name, 200), seconds: seconds(w.length),
      when: num(x.when) || num(w.snapshot), checks: checks(x.checks), archived: false,
      files: { video: file ? `/hq/video/${w.id}.mp4` : null, covers: covers(w.id, true), captions: has("captions", w.id, true) ? `/hq/captions/${w.id}` : null, mb: num(w.mb), name: fileName(x.file || w.name, w.id) },
      text: { titles, description: str(w.description), tags: x.tags || [], pinned: str(x.pinned), community: str(x.community), endscreen: str(x.endscreen, 500) },
      playlist: str(x.playlist, 200) || SERIES.weekly, notes: (w.notes || []).map((n) => str(n, 300)), market: null, episode: w.id,
      ...base(w.id, x, evs), platforms: platforms(w, evs, x, false, "youtube"),
    }, evs));
  }
  for (const h of history) {
    if (h.status === "skipped" || !ID.test(h.id || "")) continue;
    const r = pack[h.id] || {}, x = items[h.id] || {}, evs = by[h.id] || [], archived = h.category !== "animated", series = SERIES[x.series] ? x.series : h.category === "watch" ? "hotfix" : "daily";
    const live = !!pack[h.id] && !archived, file = live && has("file", h.id, !(num(r.expires) && r.expires < now)), pl = platforms(h, evs, x, archived);
    if (archived && PLATFORMS.every((p) => !["published", "nolink"].includes(pl[p].state))) continue;   // made, never posted, no longer wanted
    const titles = [r.youtube?.title, ...(x.titles || [])].map((t) => str(t, 200)).filter((t, i, a) => t && a.indexOf(t) === i), t = (v) => str(v) || "";
    const item = {
      id: h.id, ref: str(h.ref, 60) || null, form: "short", series, topic: str(x.topic, 200) || str(h.item, 200), origin: ["original", "clip", "remake"].includes(x.origin) ? x.origin : h.template === "weekly-clip" ? "clip" : "original",
      title: str(x.title, 200) || titles[0] || str(h.hook, 200) || str(h.item, 200), name: str(h.item, 200), seconds: num(h.duration_s), when: num(x.when) || etTime(h.date, SLOT[h.slot] ?? 12), archived,
      checks: checks(x.checks),
      files: { video: file ? `/hq/video/${h.id}.mp4` : null, covers: live ? covers(h.id, file) : [], captions: live && has("captions", h.id, false) ? `/hq/captions/${h.id}` : null, mb: num(r.bytes) ? Math.round(r.bytes / 1e6) : null, name: fileName(x.file, h.id) },
      text: live ? { titles, description: t(r.youtube?.description), instagram: t(r.instagram?.caption), tiktok: t(r.tiktok?.caption), tiktokSettings: t(r.tiktok?.settings), tags: x.tags || [], pinned: str(x.pinned) } : null,
      playlist: str(x.playlist, 200) || SERIES[series], notes: (r.risks || []).map((n) => str(n, 300)),
      market: live && r.houses && Object.keys(r.houses).length ? { at: str(r.when, 60), market: str(r.market, 60), materials: (r.materials || []).map((m) => str(m, 100)), cost: str(r.material_cost, 100),
        houses: Object.entries(r.houses).map(([house, m]) => ({ house: str(house, 40), now: str(m.now, 30), usual: str(m.usual, 30), vs: num(m.vs_usual), profitNow: str(m.profit_now, 30), profitUsual: str(m.profit_usual, 30), sold: num(m.sold_a_day_at_least), listings: num(m.listings) })) } : null,
      episode: str(x.episode, 80) || null, ...base(h.id, x, evs), platforms: pl,
    };
    if (!item.related && r.episode) item.related = link({ title: r.episode.name, url: `https://www.youtube.com/watch?v=${r.episode.youtube_id}` });
    out.push(finish(item, evs));
  }
  return out.sort((a, b) => a.when - b.when);
}

// Checks one change sent by the page. Returns {event} to store, {error}, or {conflict:true} when the page was out of date.
//   {change, id, approve: true|false, version}
//   {change, id, platform, state, url?, when?, posted?, minutes?, seen, rejects?}
export function checkChange(items, c, now) {
  if (!c || typeof c !== "object" || !ID.test(c.id || "") || !/^[\w-]{8,40}$/.test(c.change || "")) return { error: "That change can't be read." };
  const it = items.find((i) => i.id === c.id);
  if (!it) return { error: "That video isn't in the list." };
  const e = { id: c.id, at: Math.floor(now), n: `${String(Math.floor(now * 1000)).padStart(15, "0")}-${c.change}` };
  if (c.approve !== undefined) {
    if (typeof c.approve !== "boolean") return { error: "That change can't be read." };
    if (c.version !== it.version) return { conflict: true };
    if (c.approve && it.incomplete) return { error: it.incomplete };
    return { event: { ...e, approve: c.approve, version: it.version } };
  }
  if (!PLATFORMS.includes(c.platform) || !STATES.includes(c.state)) return { error: "Unknown platform or status." };
  const p = it.platforms[c.platform], n = NAME[c.platform];
  if ((c.seen || "") !== p.seen) return { conflict: true };
  if (p.how === "found" && c.rejects !== p.foundId) return { error: `The stats job found this post on ${n}. If it matched the wrong video, use "Wrong match".` };
  e.platform = c.platform; e.state = c.state;
  if (c.rejects !== undefined) { if (p.how !== "found" || c.rejects !== p.foundId) return { error: "There's no match to correct." }; e.rejects = p.foundId; }
  if (c.url) {
    const l = postLink(c.platform, c.url);
    if (l.error) return l;
    const twin = items.find((i) => i.platforms[c.platform].url && i.id !== c.id && postLink(c.platform, i.platforms[c.platform].url).key === l.key);
    if (twin) return { error: `That post is already saved for "${twin.title}".` };
    e.url = l.url;
  }
  if (c.state === "published" && !e.url) return { error: `Add the ${n} link, or choose "Posted, link missing".` };
  if (c.state !== "published" && e.url) return { error: 'A link only goes with "Posted".' };
  if (c.state === "scheduled") { if (!num(c.when)) return { error: "Pick a time for a scheduled post." }; if (c.when < now) return { error: "That time has already passed." }; e.when = c.when; }
  if (c.posted) { if (!num(c.posted) || c.posted > now + 300) return { error: "The posting time can't be in the future." }; e.posted = c.posted; }
  if (c.minutes !== undefined && c.minutes !== null) { if (!num(c.minutes) || c.minutes < 0 || c.minutes > 600) return { error: "Minutes must be between 0 and 600." }; e.minutes = c.minutes; }
  return { event: e };
}
