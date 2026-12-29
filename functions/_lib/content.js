// HQ Content Manager data (2026-12-29). Turns what the video jobs already save in KV into one list of items.
//   video:ready    text and market data for videos whose files are still kept
//   video:history  one record per video; the analytics job fills in youtube_id / instagram_id when it finds a post
//   video:weekly   the long Market Watch episodes
//   content:items  (new) lasting details per video: series, topic, planned time, sources, checks. Text only, never expires
//   content:status (new) what Zack records himself: approval, and per platform a state, link and time
// A post the analytics job really found always wins over a hand-set state, so a live video can't look unposted.

export const SERIES = {
  weekly: "Weekly Market Watch", daily: "Daily Market Watch", gold: "Gold Academy", myths: "Gold-Making Myths",
  hotfix: "Hotfix Watch", academy: "WoW Forever Academy", class: "Class Spotlight", coming: "What's Coming",
};
export const PLATFORMS = ["youtube", "instagram", "tiktok"];
export const STATES = ["unposted", "scheduled", "published", "na", "unconfirmed"];
const HOSTS = { youtube: /^(www\.|m\.)?youtube\.com$|^youtu\.be$/, instagram: /^(www\.)?instagram\.com$/, tiktok: /^(www\.|vm\.)?tiktok\.com$/ };
// one video, one key: youtu.be/ID, /shorts/ID and /watch?v=ID are the same post
const postKey = (url) => { const y = /(?:youtu\.be\/|\/shorts\/|[?&]v=)([\w-]+)/.exec(url || ""); return y ? "yt:" + y[1] : (url || "").replace(/\/$/, ""); };
const SLOT = { "9am": 9, "1pm": 13, "7pm": 19, manual: 12 };

// "2026-12-29" + hour in New York -> seconds since 1970, right on both sides of a clock change
export function etTime(date, hour) {
  const guess = Date.parse(`${date}T${String(hour).padStart(2, "0")}:00:00Z`);
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric" })
    .formatToParts(new Date(guess)).map((x) => [x.type, x.value]));
  return (guess + (guess - Date.UTC(+p.year, p.month - 1, +p.day, +p.hour))) / 1000;
}

const seconds = (s) => { const m = /^(\d+):(\d\d)$/.exec(s || ""); return m ? m[1] * 60 + +m[2] : null; };

export function buildItems({ ready = [], history = [], weekly = [], items = {}, status = {} }, now) {
  const out = [], pack = Object.fromEntries(ready.map((r) => [r.id, r]));
  const found = {   // links to posts the analytics job found
    youtube: (h, long) => h.youtube_id && { state: "published", url: `https://www.youtube.com/${long ? "watch?v=" : "shorts/"}${h.youtube_id}`, at: h.youtube_published || null, how: "found" },
    instagram: (h) => h.instagram_id && { state: "published", url: `https://www.instagram.com/p/${h.instagram_id}/`, at: h.instagram_published || null, how: "found" },
    tiktok: (h) => h.tiktok_published && { state: "published", url: h.tiktok_url || null, at: h.tiktok_published, how: "found" },
  };
  const platforms = (h, id, x, archived, long) => Object.fromEntries(PLATFORMS.map((p) => {
    const hand = (status[id] || {})[p], live = found[p](h, long);
    if (live) return [p, { ...live, url: live.url || (hand && hand.url) || null }];
    if (hand) return [p, { ...hand, how: "recorded" }];
    if ((x.na || []).includes(p) || (long && p !== "youtube")) return [p, { state: "na" }];
    return [p, { state: archived || (x.unconfirmed || []).includes(p) ? "unconfirmed" : "unposted" }];
  }));
  for (const w of weekly) {
    const x = items[w.id] || {};
    out.push({
      id: w.id, ref: null, form: "long", series: "weekly", also: x.also || [], topic: x.topic || "", origin: "original",
      title: (w.titles || [])[0] || w.name, name: w.name, seconds: seconds(w.length), when: x.when || w.snapshot,
      prices: "live", checked: w.snapshot, approved: !!(status[w.id] || {}).approved || x.approved || false, archived: false,
      files: { video: `/hq/video/${w.id}.mp4`, cover: `/hq/cover/${w.id}`, captions: `/hq/captions/${w.id}`, mb: w.mb, name: x.file || w.name },
      text: { titles: w.titles || [], description: w.description, tags: x.tags, pinned: x.pinned, community: x.community, endscreen: x.endscreen },
      playlist: x.playlist || SERIES.weekly, related: x.related || null, sources: x.sources || [], checks: x.checks || "", notes: w.notes || [],
      market: null, episode: w.id, platforms: platforms(w, w.id, x, false, true), views: x.views ?? null,
    });
  }
  for (const h of history) {
    if (h.status === "skipped") continue;
    const r = pack[h.id] || {}, x = items[h.id] || {}, archived = h.category !== "animated";   // the silent videos stopped Dec 28
    const has = !!pack[h.id] && !(r.expires && r.expires < now) && !archived;
    const pl = platforms(h, h.id, x, archived, false);
    if (archived && PLATFORMS.every((p) => pl[p].state !== "published")) continue;   // made, never posted, no longer wanted
    out.push({
      id: h.id, ref: h.ref || null, form: "short", series: x.series || (h.category === "watch" ? "hotfix" : "daily"), also: x.also || [],
      topic: x.topic || h.item, origin: x.origin || (h.template === "weekly-clip" ? "clip" : "original"),
      title: x.title || r.youtube?.title || h.hook || h.item, name: h.item, seconds: h.duration_s || null,
      when: x.when || etTime(h.date, SLOT[h.slot] ?? 12), prices: x.prices || "live", checked: x.checked || h.snapshot || r.snapshot || null,
      approved: !!(status[h.id] || {}).approved || x.approved || false, archived,
      files: { video: has ? `/hq/video/${h.id}.mp4` : null, cover: has ? `/hq/cover/${h.id}` : null, captions: has && x.captions ? `/hq/captions/${h.id}` : null, mb: r.bytes ? Math.round(r.bytes / 1e6) : null, name: x.file || h.id },
      text: has ? { titles: [r.youtube?.title], description: r.youtube?.description, instagram: r.instagram?.caption, tiktok: r.tiktok?.caption, tiktokSettings: r.tiktok?.settings, tags: x.tags, pinned: x.pinned } : null,
      playlist: x.playlist || SERIES[x.series || "daily"], related: x.related || (r.episode ? { title: r.episode.name, url: `https://www.youtube.com/watch?v=${r.episode.youtube_id}` } : null),
      sources: x.sources || [], checks: x.checks || r.checks?.figures || "", notes: r.risks || [],
      market: has && r.houses && Object.keys(r.houses).length ? { houses: r.houses, cost: r.material_cost, materials: r.materials, at: r.when } : null,
      episode: x.episode || null, platforms: pl, views: x.views ?? null,
    });
  }
  return out.sort((a, b) => a.when - b.when);
}

// One change from the page: {id, approved:true} or {id, platform, state, url?, when?}. Returns [new status, error].
export function applyChange(status, items, c) {
  const it = items.find((i) => i.id === c.id);
  if (!it) return [null, "That video isn't in the list."];
  const next = { ...status, [c.id]: { ...(status[c.id] || {}) } }, at = Math.floor(Date.now() / 1000);
  if (c.approved !== undefined) { next[c.id].approved = c.approved ? at : null; return [next, null]; }
  if (!PLATFORMS.includes(c.platform) || !STATES.includes(c.state)) return [null, "Unknown platform or status."];
  if (it.platforms[c.platform].how === "found") return [null, "This post was found live by the stats job, so its status can't be changed here."];
  let url = null;
  if (c.url) {
    let u; try { u = new URL(c.url); } catch { return [null, "That link isn't a full web address."]; }
    if (u.protocol !== "https:" || !HOSTS[c.platform].test(u.hostname)) return [null, `That isn't a ${c.platform} link.`];
    url = u.origin + u.pathname + (u.searchParams.get("v") ? "?v=" + encodeURIComponent(u.searchParams.get("v")) : "");
    const twin = items.find((i) => i.id !== c.id && i.platforms[c.platform].url && postKey(i.platforms[c.platform].url) === postKey(url));
    if (twin) return [null, `That link is already saved for "${twin.title}".`];
  }
  const when = c.state === "scheduled" && Number.isFinite(c.when) ? c.when : null;
  if (c.state === "scheduled" && !when) return [null, "Pick a time for a scheduled post."];
  next[c.id][c.platform] = { state: c.state, url, when, at };
  if (c.state === "published" || c.state === "scheduled") next[c.id].approved = next[c.id].approved || at;   // posting it is approving it
  return [next, null];
}
