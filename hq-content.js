// HQ Content Manager page script (2026-12-29). Private data arrives with the signed-in page; this file holds none.
(function (root) {
  "use strict";
  const PF = { youtube: "YouTube", instagram: "Instagram", tiktok: "TikTok" };
  const ST = { unposted: "Not posted", scheduled: "Scheduled", published: "Posted", nolink: "Posted, link missing", unconfirmed: "Not confirmed", na: "Not planned" };
  const BUCKETS = { ready: "Ready to publish", scheduled: "Scheduled", review: "Needs review", check: "Needs a check", partial: "Partly published", done: "Fully published", unknown: "Not confirmed", gone: "Files expired", skipped: "Not planned" };
  const MAIN = ["ready", "scheduled", "review", "check", "partial", "done"], CK = { live: "Prices", facts: "Facts", dated: "Dated report" };
  const TZ = { timeZone: "America/New_York" };
  const day = (t) => new Date(t * 1000).toLocaleDateString("en-CA", TZ);
  const list = (i) => Object.values(i.platforms).filter((p) => p.state !== "na");
  const posted = (p) => p.state === "published" || p.state === "nolink";
  // still to post somewhere: this is what the checks protect
  const waiting = (i, now) => list(i).some((p) => p.state === "unposted" || (p.state === "scheduled" && p.when > now));

  // Why a video can't be posted yet. The server lists what's missing, failed or of the wrong kind (i.blocks); the clock adds the rest.
  // Live prices: checked the same New York day. Facts: within 24 hours. Dated report: any time.
  function checkProblems(i, now) {
    return [...i.blocks, ...i.checks.map((c) => {
      const n = CK[c.type];
      if (!n) return "";
      if (!c.at) return `${n}: no check time is recorded.`;
      if (c.at > now + 300) return `${n}: the check time is in the future, so it can't be trusted.`;
      if (c.type === "live" && day(c.at) !== day(now)) return `Prices were last checked ${ago(now - c.at)} ago. They need a check today.`;
      if (c.type === "facts" && now - c.at > 86400) return `Facts were last checked ${ago(now - c.at)} ago. They need a new check.`;
      return "";
    }), ...(i.facts.some((f) => f.at > now + 300) ? ["Facts: a claim's check time is in the future, so it can't be trusted."] : []),
    ...(i.checks.some((c) => c.type === "facts") && i.facts.some((f) => f.at && now - f.at > 86400) ? ["Facts: at least one claim was checked more than 24 hours ago."] : [])].filter(Boolean);
  }
  function bucket(i, now) {
    const s = list(i), pub = s.filter(posted).length, sure = s.filter((p) => p.state === "published").length;
    if (!s.length) return "skipped";
    if (sure === s.length) return "done";
    if (i.archived || !waiting(i, now)) return pub && !i.archived ? "partial" : "unknown";   // nothing left to post, but something isn't confirmed
    if (pub) return "partial";
    if (!i.files.video) return "gone";
    if (checkProblems(i, now).length || i.incomplete) return "check";   // never ready, whatever was approved
    if (i.approval !== "approved") return "review";
    if (s.every((p) => p.state === "scheduled")) return "scheduled";
    return "ready";
  }
  const inQueue = (i, now) => !i.archived && !["done", "skipped"].includes(bucket(i, now));
  function warnings(i, now) {
    const w = [], names = (f) => Object.keys(PF).filter((p) => f(i.platforms[p])).map((p) => PF[p]).join(" and ");
    if (i.archived || bucket(i, now) === "done") return w;
    if (waiting(i, now)) {
      if (i.approval === "changed" && i.files.video) w.push("The video, thumbnails, captions or text changed after you approved it. It needs a new review.");
      else if (i.approval !== "approved") w.push(i.approval === "withdrawn" ? "You withdrew your approval." : "You haven't approved this version yet.");
      if (i.incomplete) w.push(i.incomplete);
      w.push(...checkProblems(i, now));
      if (!i.files.video) w.push("The video file is no longer on HQ.");
    }
    const past = names((p) => p.state === "scheduled" && p.when <= now), un = names((p) => p.state === "unconfirmed"), nl = names((p) => p.state === "nolink");
    if (past) w.push(`${past}: the planned time has passed. Did it post?`);
    if (un) w.push(`${un}: not confirmed. Check the profile before posting.`);
    if (nl) w.push(`${nl}: add the link when you have it.`);
    return w;
  }
  function select(items, f, now) {
    return items.filter((i) => (f.view === "queue" ? inQueue(i, now) : f.view === "long" ? i.form === "long" : f.view === "short" ? i.form === "short"
        : f.view === "published" ? Object.values(i.platforms).some(posted) : true)
      && (!f.bucket || bucket(i, now) === f.bucket)
      && (!f.series || i.series === f.series || i.also.includes(f.series))
      && (!f.platform || (f.state ? i.platforms[f.platform].state === f.state : i.platforms[f.platform].state !== "na"))
      && (!f.from || day(i.when) >= f.from) && (!f.to || day(i.when) <= f.to)
      && (!f.q || (i.title + " " + i.topic + " " + i.name).toLowerCase().includes(f.q.toLowerCase())))
      .sort((a, b) => f.view === "queue" ? a.when - b.when : b.when - a.when);
  }
  const time = (t) => new Date(t * 1000).toLocaleTimeString("en-US", { ...TZ, hour: "numeric", minute: "2-digit" }).replace(":00", "");
  const dayName = (t, now) => day(t) === day(now) ? "Today" : day(t) === day(now + 86400) ? "Tomorrow" : new Date(t * 1000).toLocaleDateString("en-US", { ...TZ, weekday: "short", month: "short", day: "numeric" });
  const ago = (s) => s < 3600 ? `${Math.max(1, Math.round(s / 60))} min` : s < 172800 ? `${Math.round(s / 3600)} hours` : `${Math.round(s / 86400)} days`;
  const len = (s) => s ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  root.HQContent = { bucket, select, warnings, checkProblems, inQueue, BUCKETS };
  if (!root.document || !root.document.getElementById("hq-data")) return;

  const D = JSON.parse(document.getElementById("hq-data").textContent), $ = (s, e = document) => e.querySelector(s), t0 = Date.now();
  let items = D.items, f = { view: "queue" }, open = null, busy = false;
  const SER = D.series, dlg = $("#pkg"), clock = () => D.now + Math.floor((Date.now() - t0) / 1000);   // keeps moving while the page is open
  // KV can take up to a minute to show a save everywhere: for two minutes, trust what the server just answered over an older page load
  try { const r = JSON.parse(sessionStorage.getItem("hq-saved") || "[]").filter((x) => D.now - x.at < 120); items = items.map((i) => { const k = r.find((x) => x.item.id === i.id); return k && k.item.rev > i.rev ? k.item : i; }); } catch { /* private mode */ }
  const remember = (item) => { try { const r = JSON.parse(sessionStorage.getItem("hq-saved") || "[]").filter((x) => x.item.id !== item.id && clock() - x.at < 120); sessionStorage.setItem("hq-saved", JSON.stringify([...r, { at: clock(), item }])); } catch { /* private mode */ } };

  const full = (t) => new Date(t * 1000).toLocaleString("en-US", { ...TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
  const when = (v) => typeof v === "number" ? full(v) : v ? (/T/.test(v) ? full(Date.parse(v) / 1000) : v) : "";
  const chip = (p, x, now) => `<span class="pf ${x.state}"><i></i>${PF[p]}: ${x.state === "scheduled" && x.when <= now ? "Time passed" : ST[x.state]}</span>`;
  const chips = (i, now) => Object.keys(PF).filter((p) => i.platforms[p].state !== "na").map((p) => chip(p, i.platforms[p], now)).join("") || `<span class="pf na"><i></i>Not planned anywhere</span>`;
  const cover = (i) => i.files.covers[0] ? `<img src="${esc(i.files.covers[0])}" alt="" loading="lazy">` : `<span class="nocover">${esc(i.name)}</span>`;
  function card(i, now) {
    const b = bucket(i, now), w = warnings(i, now);
    return `<button type="button" class="card ${i.form}" data-open="${esc(i.id)}">
<span class="th">${cover(i)}${i.seconds ? `<span class="len">${len(i.seconds)}</span>` : ""}</span>
<span class="bd"><span class="meta"><b class="b ${b}">${BUCKETS[b]}</b> ${dayName(i.when, now)}, ${time(i.when)}</span>
<strong>${esc(i.title)}</strong>
<span class="ser">${esc(SER[i.series])}${i.origin === "clip" ? " · clip" : i.origin === "remake" ? " · remake" : ""}${i.views != null ? ` · ${i.views.toLocaleString("en-US")} views on YouTube` : ""}</span>
${w.length ? `<span class="wn">${esc(w[0])}${w.length > 1 ? ` (+${w.length - 1} more)` : ""}</span>` : ""}
<span class="pfs">${chips(i, now)}</span></span></button>`;
  }
  function draw() {
    const now = clock(), n = (b) => items.filter((i) => bucket(i, now) === b).length;
    const tile = (k) => `<button type="button" data-b="${k}" aria-pressed="${f.bucket === k}"><b>${n(k)}</b><span>${BUCKETS[k]}</span></button>`;
    $("#tiles").innerHTML = MAIN.map(tile).join("");
    $("#more").innerHTML = Object.keys(BUCKETS).filter((k) => !MAIN.includes(k) && (n(k) || f.bucket === k)).map((k) => `<button type="button" data-b="${k}" aria-pressed="${f.bucket === k}">${BUCKETS[k]}: ${n(k)}</button>`).join("");
    document.querySelectorAll("[data-v]").forEach((b) => b.setAttribute("aria-pressed", String(!f.bucket && b.dataset.v === f.view)));
    const found = select(items, f, now); let last = "", h = "";
    for (const i of found) { const d = day(i.when); if (d !== last) { h += `${last ? "</div>" : ""}<h2>${dayName(i.when, now)}${d < day(now) && f.view === "queue" ? " <small>still to finish</small>" : ""}</h2><div class="grid">`; last = d; } h += card(i, now); }
    $("#list").innerHTML = h ? h + "</div>" : `<p class="empty">${f.view === "queue" && !f.bucket ? "Nothing is waiting to be posted." : "No videos match these filters."}</p>`;
    $("#count").textContent = `${found.length} ${found.length === 1 ? "video" : "videos"}`;
  }

  const box = (t, v, rows) => v ? `<div class="cp"><div class="cl">${esc(t)}<button type="button" data-copy>Copy</button></div><textarea readonly rows="${rows || Math.min(9, String(v).split("\n").length + 1)}">${esc(v)}</textarea></div>` : "";
  const a = (x) => x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a>` : esc(x.title);
  const local = (t) => new Date(t * 1000).toLocaleString("sv-SE", { ...TZ, dateStyle: "short", timeStyle: "short" }).replace(" ", "T");   // for the time boxes
  // what must be right before posting, and what can wait
  function steps(i, p) {
    const must = ["You approved this version", "Prices or facts are checked for what it shows", `It isn't on ${PF[p]} already`, "Audience setting fits this video", p === "tiktok" ? "Content disclosure and AI label are on" : "AI voice line is in the text", "Captions match the voice and aren't covered"], may = [];
    if (p === "youtube") { may.push("Tags", "Playlist", "Pinned comment"); if (i.related) may.push("Related video"); if (i.form === "long") { must.push("Captions file uploaded", "Chapters show"); may.push("End screen and cards"); } else may.push("Captions file"); }
    return `<details class="gt"><summary>Checklist</summary><ul>${must.map((s) => `<li><label><input type="checkbox"> ${esc(s)} <b class="rq">Required</b></label></li>`).join("")}${may.map((s) => `<li><label><input type="checkbox"> ${esc(s)} <span class="dim">Can wait</span></label></li>`).join("")}</ul><p class="dim">Ticks are for you while posting. They aren't saved.</p></details>`;
  }
  function platformBox(i, p, now) {
    const x = i.platforms[p], t = i.text || {}, fresh = x.state === "unposted" || x.state === "scheduled";
    const texts = p === "youtube" ? (t.titles || []).map((v, k) => box(k ? `Other title ${k}` : "Title", v, 2)).join("") + box("Description", t.description) + box("Tags (optional)", (t.tags || []).join(", "), 2) + box("Pinned comment", t.pinned, 3)
        + (i.playlist ? `<p class="k"><b>Playlist</b> ${esc(i.playlist)}</p>` : "") + (i.related ? `<p class="k"><b>Related video</b> ${a(i.related)}</p>` : "")
      : p === "instagram" ? box("Caption", t.instagram) : box("Caption", t.tiktok) + (t.tiktokSettings ? `<p class="k"><b>Settings</b> ${esc(t.tiktokSettings)}</p>` : "");
    return `<section class="pbox" data-p="${p}"><h3>${PF[p]} <span class="pf ${x.state}"><i></i>${ST[x.state]}</span></h3>
${posted(x) ? `<p class="dup">Already on ${PF[p]}. Don't post it again.${x.url ? ` <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">Open post</a>` : ""}${x.at ? ` Posted ${esc(when(x.at))}.` : ""}</p>` : x.state === "unconfirmed" ? `<p class="dup">We don't know if this is on ${PF[p]}. Check the profile first, then record it here.</p>` : x.state === "scheduled" ? `<p class="dup">Planned for ${esc(full(x.when))}. Nothing posts by itself.</p>` : ""}
${texts ? (fresh ? texts + steps(i, p) : `<details><summary>Show the text anyway</summary>${texts}</details>`) : ""}
${x.how === "found" ? `<p class="dim">Found by the stats job.</p><form class="rec" data-wrong="${esc(x.foundId)}"><button class="plain">Wrong match</button><span class="msg" role="status"></span></form>` : `<form class="rec"><label>Status <select name="state">${Object.entries(ST).map(([k, v]) => `<option value="${k}"${k === x.state ? " selected" : ""}>${v}</option>`).join("")}</select></label>
<label class="u">Link to the post <input name="url" type="url" inputmode="url" autocomplete="off" placeholder="Paste the full link" value="${esc(x.url || "")}"></label>
<label class="w">Planned time (New York) <input name="when" type="datetime-local" value="${x.when ? local(x.when) : ""}"></label>
<label class="p">Posted at (optional) <input name="posted" type="datetime-local" value="${typeof x.at === "number" ? local(x.at) : ""}"></label>
<label class="p">Minutes it took you (optional) <input name="minutes" type="number" min="0" max="600" inputmode="numeric"></label><button>Save</button><span class="msg" role="status"></span></form>`}</section>`;
  }
  const APPR = { none: "Not approved yet", approved: "Approved by you", changed: "Changed since you approved it", withdrawn: "Approval withdrawn" };
  function pkg(i) {
    const now = clock(), kin = items.filter((k) => i.episode && k.episode === i.episode && k.id !== i.id), t = i.text || {}, b = bucket(i, now), m = i.market, nm = esc(i.files.name), na = "not available", v = (x) => esc(x || na);
    return `<header><div><p class="meta"><b class="b ${b}">${BUCKETS[b]}</b> Planned ${dayName(i.when, now)}, ${time(i.when)} ET · ${esc(SER[i.series])}</p><h2 id="pt">${esc(i.title)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
${warnings(i, now).map((w) => `<p class="warn">${esc(w)}</p>`).join("")}
<div class="top ${i.form}"><div class="media" data-media>${cover(i)}${i.files.video ? `<button type="button" data-play>Load preview${i.files.mb ? ` (${i.files.mb} MB)` : ""}</button>` : ""}</div>
<div class="side">${!i.archived ? `<p class="ap"><span>${APPR[i.approval]}${i.approval === "approved" && i.approvedAt ? `, ${esc(full(i.approvedAt))}` : ""}</span>${i.approval === "approved" ? `<button type="button" class="plain" data-approve="0">Withdraw</button>` : i.files.video && !i.incomplete ? `<button type="button" class="go" data-approve="1">Approve this version</button>` : ""}<span class="msg" role="status" data-apmsg></span></p>` : ""}
${i.files.video ? `<p class="dls"><a class="go" href="${esc(i.files.video)}?download=1" download="${nm}.mp4">Download video</a>${i.files.covers.map((c, k) => `<a href="${esc(c)}?download=1" download="${nm}-thumbnail${k ? "-" + (k + 1) : ""}.jpg">Thumbnail${i.files.covers.length > 1 ? " " + (k + 1) : ""}</a>`).join("")}${i.files.captions ? `<a href="${esc(i.files.captions)}" download="${nm}.srt">Captions (SRT)</a>` : ""}</p>` : `<p class="dim">The files have expired. The record and links stay here.</p>`}
<p class="k"><b>Topic</b> ${esc(i.topic)}</p>${i.also.length ? `<p class="k"><b>Also in</b> ${i.also.map((s) => esc(SER[s])).join(", ")}</p>` : ""}
${i.checks.map((c) => `<p class="k"><b>${esc(CK[c.type] || "Unknown check")}</b> ${c.result === "pass" ? "passed" : c.result === "fail" ? "FAILED" : "no result"}, ${c.at ? esc(full(c.at)) : "never"}${c.scope ? ` · ${esc(c.scope)}` : ""}</p>`).join("") || `<p class="k"><b>Checks</b> none recorded</p>`}
${i.sources.length ? `<p class="k"><b>Sources</b> ${i.sources.map(a).join("; ")}</p>` : ""}${i.ref ? `<p class="k"><b>Ref</b> ${esc(i.ref)}</p>` : ""}
${i.notes.length ? `<ul class="notes">${i.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` : ""}</div></div>
${i.facts.length ? `<details class="mk"><summary>Facts and sources (${i.facts.length})</summary>${i.facts.map((x) => `<p class="k"><b>${esc(x.label)}</b> ${esc(x.claim)}<br><span class="dim">${[a(x.source), x.published && "published " + esc(x.published), (x.result === "pass" ? "passed" : x.result === "fail" ? "FAILED" : "no result") + (x.at ? " " + esc(full(x.at)) : ""), esc(x.scope)].filter(Boolean).join(" · ")}</span></p>`).join("")}</details>` : ""}
${kin.length ? `<h3>${i.form === "long" ? "Shorts from this episode" : "Same episode"}</h3><div class="kin">${kin.map((k) => `<button type="button" data-open="${esc(k.id)}">${esc(k.title)} <span class="pfs">${chips(k, now)}</span></button>`).join("")}</div>` : ""}
<div class="pboxes">${Object.keys(PF).filter((p) => i.form === "short" || i.platforms[p].state !== "na").map((p) => platformBox(i, p, now)).join("")}</div>
${t.endscreen || t.community ? `<section class="pbox">${t.endscreen ? `<p class="k"><b>End screen</b> ${esc(t.endscreen)}</p>` : ""}${box("Community post (optional)", t.community)}</section>` : ""}
${m ? `<details class="mk"><summary>Market data${m.at ? ` (${esc(m.at)})` : ""}</summary><div class="t"><table><tr><th>House</th><th>Now</th><th>Usual</th><th>Against usual</th><th>Profit now</th><th>Profit at usual price</th><th>Counted sales a day</th><th>Listings</th></tr>${m.houses.map((x) => `<tr><td>${esc(x.house)}</td><td>${v(x.now)}</td><td>${v(x.usual)}</td><td>${x.vs == null ? na : (x.vs > 0 ? "+" : "") + x.vs + "%"}</td><td>${v(x.profitNow)}</td><td>${v(x.profitUsual)}</td><td>${x.sold == null ? na : "at least " + x.sold.toLocaleString("en-US")}</td><td>${x.listings == null ? na : x.listings.toLocaleString("en-US")}</td></tr>`).join("")}</table></div><p class="dim">${m.market ? esc(m.market) + ". " : ""}Materials: ${v(m.materials.join(" + "))}, ${v(m.cost)} a craft. Profit is potential: lowest listings, after materials and that house's cut (5% at the Alliance and Horde houses, 15% at the neutral house). Deposits aren't included. Counted sales are a minimum for a typical day.</p></details>` : ""}
${i.log.length ? `<details class="mk"><summary>History (${i.log.length})</summary>${[...i.log].reverse().map((e) => `<p class="k dim">${esc(full(e.at))}: ${e.approve === true ? "approved" : e.approve === false ? "approval withdrawn" : `${PF[e.platform]} set to ${ST[e.state]}`}${e.minutes != null ? `, ${e.minutes} min` : ""}</p>`).join("")}</details>` : ""}`;
  }
  function fields(r) { const s = r.elements.state.value; $(".u", r).hidden = s !== "published"; $(".w", r).hidden = s !== "scheduled"; r.querySelectorAll(".p").forEach((x) => x.hidden = s !== "published" && s !== "nolink"); }
  function show(id) { open = items.find((i) => i.id === id); if (!open) return; dlg.innerHTML = pkg(open); dlg.querySelectorAll("form.rec:not([data-wrong])").forEach(fields); if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }

  async function save(c, find) {
    if (busy) return; busy = true;
    const say = (t) => { const m = find(); if (m) m.textContent = t; }, lock = (on) => dlg.querySelectorAll("form.rec button,[data-approve]").forEach((b) => b.disabled = on);
    lock(true); say("Saving…"); let r;
    c.change = crypto.randomUUID ? crypto.randomUUID().slice(0, 18) : Math.random().toString(36).slice(2).padEnd(12, "0");
    try {
      if (D.preview) r = root.HQPreviewSave(c, clock());
      else { const q = await fetch("/hq/content/status" + location.search, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(c), signal: AbortSignal.timeout(20000) }); r = (q.headers.get("Content-Type") || "").includes("json") ? await q.json() : { error: "Not saved. Your sign-in may have ended: reload the page." }; }
    } catch { r = { error: "Not saved. Check your connection, then try again." }; }
    busy = false; lock(false);
    if (r.item) { items = items.map((i) => i.id === r.item.id ? r.item : i); if (!r.error) remember(r.item); draw(); const y = dlg.scrollTop; show(r.item.id); dlg.scrollTop = y; }
    say(r.error || (D.preview ? "Saved in this preview only." : "Saved."));
  }
  // "2027-01-02T13:00" typed as New York time -> seconds since 1970
  function etSeconds(v) { const g = Date.parse(v + ":00Z"); if (!g) return null; const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { ...TZ, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(new Date(g)).map((x) => [x.type, x.value])); return (g + (g - Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute))) / 1000; }

  document.addEventListener("click", (e) => {
    const q = (s) => e.target.closest(s); let b;
    if ((b = q("[data-open]"))) return show(b.dataset.open);
    if (q("[data-close]") || e.target === dlg) return dlg.close();
    if ((b = q("[data-b]"))) { f = { ...f, bucket: f.bucket === b.dataset.b ? "" : b.dataset.b }; f.view = f.bucket ? "all" : "queue"; return draw(); }
    if ((b = q("[data-v]"))) { f = { ...f, view: b.dataset.v, bucket: "" }; return draw(); }
    if ((b = q("[data-approve]"))) return save({ id: open.id, approve: b.dataset.approve === "1", version: open.version }, () => $("[data-apmsg]", dlg));
    if (q("[data-play]")) { $("[data-media]", dlg).innerHTML = `<video src="${esc(open.files.video)}" controls autoplay playsinline></video>`; return; }
    if ((b = q("[data-copy]"))) { const t = b.closest(".cp").querySelector("textarea"), ok = () => { b.textContent = "Copied"; setTimeout(() => b.textContent = "Copy", 1500); }; navigator.clipboard ? navigator.clipboard.writeText(t.value).then(ok, () => t.select()) : t.select(); return; }
    if (q("[data-clear]")) { f = { view: f.view }; $("#filters").reset(); $("#filters").elements.state.disabled = true; draw(); }
  });
  dlg.addEventListener("close", () => { dlg.innerHTML = ""; open = null; draw(); });   // stops any video
  $("#filters").addEventListener("input", (e) => { f = { ...f, [e.target.name]: e.target.value }; $("#filters").elements.state.disabled = !f.platform; if (!f.platform) { f.state = ""; $("#filters").elements.state.value = ""; } draw(); });
  $("#filters").addEventListener("submit", (e) => e.preventDefault());
  dlg.addEventListener("change", (e) => { if (e.target.name === "state") fields(e.target.form); });
  dlg.addEventListener("submit", (e) => {
    e.preventDefault(); const r = e.target, p = r.closest("[data-p]").dataset.p, x = open.platforms[p], find = () => $(`[data-p="${p}"] .msg`, dlg);
    if (r.dataset.wrong) return save({ id: open.id, platform: p, state: "unconfirmed", rejects: r.dataset.wrong, seen: x.seen }, find);
    const g = r.elements, s = g.state.value, done = s === "published" || s === "nolink";
    save({ id: open.id, platform: p, state: s, seen: x.seen, url: s === "published" ? g.url.value.trim() : "", when: s === "scheduled" && g.when.value ? etSeconds(g.when.value) : null, posted: done && g.posted.value ? etSeconds(g.posted.value) : null, minutes: done && g.minutes.value !== "" ? Number(g.minutes.value) : null }, find);
  });
  setInterval(() => { if (!dlg.open) draw(); }, 60000);   // ages and "needs a check" stay true on a page left open
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !dlg.open) draw(); });
  draw();
})(typeof window === "undefined" ? globalThis : window);
