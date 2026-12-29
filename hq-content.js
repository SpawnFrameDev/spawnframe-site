// HQ Content Manager page script (2026-12-29). Private data arrives with the signed-in page; this file holds none.
(function (root) {
  "use strict";
  const PF = { youtube: "YouTube", instagram: "Instagram", tiktok: "TikTok" };
  const ST = { unposted: "Not posted", scheduled: "Scheduled", published: "Published", na: "Not used", unconfirmed: "Not confirmed" };
  const BUCKETS = { ready: "Ready to publish", scheduled: "Scheduled", review: "Needs review", price: "Needs price check", partial: "Partly published", done: "Fully published" };
  const PRICE_HOURS = 10;

  // Where a video stands. "Not confirmed" never counts as "not posted".
  function bucket(i, now) {
    const s = Object.values(i.platforms).map((p) => p.state).filter((x) => x !== "na");
    const pub = s.filter((x) => x === "published").length;
    if (pub && pub === s.length) return "done";
    if (pub) return i.archived ? "done" : "partial";
    if (!i.approved) return "review";
    if (stale(i, now)) return "price";
    if (s.length && s.every((x) => x === "scheduled")) return "scheduled";
    return "ready";
  }
  const stale = (i, now) => i.prices === "live" && !!i.checked && now - i.checked > PRICE_HOURS * 3600 && Object.values(i.platforms).some((p) => p.state === "unposted" || p.state === "scheduled");
  const inQueue = (i, now) => !i.archived && bucket(i, now) !== "done";
  function warnings(i, now) {
    const w = [];
    if (inQueue(i, now) && stale(i, now)) w.push(`Prices checked ${ago(now - i.checked)} ago. Get a new check before posting.`);
    if (inQueue(i, now) && !i.files.video) w.push("The video file is no longer on HQ.");
    const un = Object.keys(i.platforms).filter((p) => i.platforms[p].state === "unconfirmed");
    if (un.length && !i.archived) w.push(`${un.map((p) => PF[p]).join(" and ")}: not confirmed. Check the profile before posting.`);
    return w;
  }
  function select(items, f, now) {
    return items.filter((i) => (f.view === "queue" ? inQueue(i, now) : f.view === "long" ? i.form === "long" : f.view === "short" ? i.form === "short"
        : f.view === "published" ? Object.values(i.platforms).some((p) => p.state === "published") : true)
      && (!f.bucket || (bucket(i, now) === f.bucket && (f.bucket === "done" || !i.archived)))
      && (!f.series || i.series === f.series || i.also.includes(f.series))
      && (!f.platform || (f.state ? i.platforms[f.platform].state === f.state : i.platforms[f.platform].state !== "na"))
      && (!f.from || day(i.when) >= f.from) && (!f.to || day(i.when) <= f.to)
      && (!f.q || (i.title + " " + i.topic + " " + i.name).toLowerCase().includes(f.q.toLowerCase())))
      .sort((a, b) => f.view === "queue" ? a.when - b.when : b.when - a.when);
  }
  const TZ = { timeZone: "America/New_York" };
  const day = (t) => new Date(t * 1000).toLocaleDateString("en-CA", TZ);
  const time = (t) => new Date(t * 1000).toLocaleTimeString("en-US", { ...TZ, hour: "numeric", minute: "2-digit" }).replace(":00", "");
  const dayName = (t, now) => day(t) === day(now) ? "Today" : day(t) === day(now + 86400) ? "Tomorrow" : new Date(t * 1000).toLocaleDateString("en-US", { ...TZ, weekday: "short", month: "short", day: "numeric" });
  const ago = (s) => s < 3600 ? `${Math.max(1, Math.round(s / 60))} min` : s < 172800 ? `${Math.round(s / 3600)} hours` : `${Math.round(s / 86400)} days`;
  const len = (s) => s ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "";
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  root.HQContent = { bucket, select, warnings, inQueue, stale, BUCKETS };
  if (!root.document || !root.document.getElementById("hq-data")) return;

  const D = JSON.parse(document.getElementById("hq-data").textContent), $ = (s, e = document) => e.querySelector(s);
  let items = D.items, now = D.now, f = { view: "queue" }, open = null;
  const SER = D.series, app = $("#app"), dlg = $("#pkg");

  const chip = (p, x) => `<span class="pf ${x.state}"><i></i>${PF[p]}<span class="sr"> ${ST[x.state]}</span></span>`;
  const cover = (i, big) => i.files.cover ? `<img src="${esc(i.files.cover)}" alt="" loading="lazy">` : `<span class="nocover">${esc(i.name)}</span>`;
  function card(i) {
    const b = bucket(i, now), w = warnings(i, now);
    return `<button type="button" class="card ${i.form}" data-open="${esc(i.id)}">
<span class="th">${cover(i)}${i.seconds ? `<span class="len">${len(i.seconds)}</span>` : ""}</span>
<span class="bd"><span class="meta"><b class="b ${b}">${BUCKETS[b]}</b> ${dayName(i.when, now)}, ${time(i.when)}</span>
<strong>${esc(i.title)}</strong>
<span class="ser">${esc(SER[i.series])}${i.origin === "clip" ? " · clip" : i.origin === "remake" ? " · remake" : ""}${i.views != null ? ` · ${i.views.toLocaleString("en-US")} views` : ""}</span>
${w.length ? `<span class="wn">${esc(w[0])}</span>` : ""}
<span class="pfs">${Object.keys(PF).filter((p) => i.platforms[p].state !== "na").map((p) => chip(p, i.platforms[p])).join("")}</span></span></button>`;
  }
  function draw() {
    const live = items.filter((i) => !i.archived), n = (b) => live.filter((i) => bucket(i, now) === b).length + (b === "done" ? items.filter((i) => i.archived).length : 0);
    $("#tiles").innerHTML = Object.entries(BUCKETS).map(([k, t]) => `<button type="button" data-b="${k}" aria-pressed="${f.bucket === k}"><b>${n(k)}</b><span>${t}</span></button>`).join("");
    document.querySelectorAll("[data-v]").forEach((b) => b.setAttribute("aria-pressed", String(!f.bucket && b.dataset.v === f.view)));
    const list = select(items, f, now); let last = "", h = "";
    for (const i of list) { const d = day(i.when); if (d !== last) { h += `${last ? "</div>" : ""}<h2>${dayName(i.when, now)}${day(i.when) < day(now) && f.view === "queue" ? " <small>still to finish</small>" : ""}</h2><div class="grid">`; last = d; } h += card(i); }
    $("#list").innerHTML = h ? h + "</div>" : `<p class="empty">${f.view === "queue" && !f.bucket ? "Nothing is waiting to be posted." : "No videos match these filters."}</p>`;
    $("#count").textContent = `${list.length} ${list.length === 1 ? "video" : "videos"}`;
  }

  const box = (t, v, rows) => v ? `<div class="cp"><div class="cl">${esc(t)}<button type="button" data-copy>Copy</button></div><textarea readonly rows="${rows || Math.min(9, String(v).split("\n").length + 1)}">${esc(v)}</textarea></div>` : "";
  const isNew = (p) => p.state === "unposted" || p.state === "scheduled";
  function platformBox(i, p) {
    const x = i.platforms[p], t = i.text || {};
    const texts = p === "youtube" ? (t.titles || []).filter(Boolean).map((v, k) => box(k ? `Other title ${k}` : "Title", v, 2)).join("") + box("Description", t.description) + box("Tags", (t.tags || []).join(", "), 2) + box("Pinned comment", t.pinned, 3)
        + (i.playlist ? `<p class="k"><b>Playlist</b> ${esc(i.playlist)}</p>` : "") + (i.related ? `<p class="k"><b>Related video</b> ${i.related.url ? `<a href="${esc(i.related.url)}" target="_blank" rel="noopener">${esc(i.related.title)}</a>` : esc(i.related.title)}</p>` : "")
      : p === "instagram" ? box("Caption", t.instagram) : box("Caption", t.tiktok) + (t.tiktokSettings ? `<p class="k"><b>Settings</b> ${esc(t.tiktokSettings)}</p>` : "");
    const lock = !isNew(x) && texts;
    return `<section class="pbox" data-p="${p}"><h3>${PF[p]} <span class="pf ${x.state}"><i></i>${ST[x.state]}</span></h3>
${x.state === "published" ? `<p class="dup">Already on ${PF[p]}. Don't post it again.${x.url ? ` <a href="${esc(x.url)}" target="_blank" rel="noopener">Open post</a>` : " No link saved yet."}</p>` : x.state === "unconfirmed" ? `<p class="dup">We don't know if this is on ${PF[p]}. Check the profile first, then record it here.</p>` : ""}
${lock ? `<details><summary>Show the text anyway</summary>${texts}</details>` : texts}
${x.how === "found" ? `<p class="dim">Found by the stats job, so there is nothing to record.</p>` : `<form class="rec"><label>Status <select name="state">${Object.entries(ST).map(([k, v]) => `<option value="${k}"${k === x.state ? " selected" : ""}>${v}</option>`).join("")}</select></label>
<label class="u">Link <input name="url" type="url" inputmode="url" placeholder="Paste the post's link" value="${esc(x.url || "")}"></label>
<label class="w" hidden>Time (New York) <input name="when" type="datetime-local"></label><button>Save</button><span class="msg" role="status"></span></form>`}</section>`;
  }
  const GATES = ["Prices and claims were checked for each house shown", "It isn't already on this platform", "Audience setting is right for this video", "AI and brand disclosures are on where the platform asks", "Captions match the voice and nothing covers them", "The links and profile link work"];
  function pkg(i) {
    const kin = items.filter((k) => i.episode && k.episode === i.episode && k.id !== i.id), t = i.text || {}, b = bucket(i, now), m = i.market;
    const steps = i.form === "long" ? ["Upload the video and thumbnail", "Paste title, description and tags", "Upload the captions file", "Set playlist, end screen and cards", "Check the chapters show", "Post, then pin the comment"]
      : ["Upload, paste title and description", "Add the playlist (tags are optional)", "Post, then pin the comment", i.related ? "Set the related video" : null, "Post on Instagram and TikTok", "Save each link here"].filter(Boolean);
    return `<header><div><p class="meta"><b class="b ${b}">${BUCKETS[b]}</b> ${dayName(i.when, now)}, ${time(i.when)} ET · ${esc(SER[i.series])}</p><h2 id="pt">${esc(i.title)}</h2></div><button type="button" class="x" data-close aria-label="Close">×</button></header>
${warnings(i, now).map((w) => `<p class="warn">${esc(w)}</p>`).join("")}
<div class="top ${i.form}"><div class="media" data-media>${cover(i, 1)}${i.files.video ? `<button type="button" data-play>Load preview${i.files.mb ? ` (${i.files.mb} MB)` : ""}</button>` : ""}</div>
<div class="side">${!i.approved && b === "review" ? `<p class="ap"><button type="button" class="go" data-approve>Approve this video</button></p>` : ""}
${i.files.video ? `<p class="dls"><a class="go" href="${esc(i.files.video)}${D.preview ? "" : "?download=1"}" download="${esc(i.files.name)}.mp4">Download video</a>${i.files.cover ? `<a href="${esc(i.files.cover)}${D.preview ? "" : "?download=1"}" download="${esc(i.files.name)}-thumbnail.jpg">Thumbnail</a>` : ""}${i.files.captions ? `<a href="${esc(i.files.captions)}" download="${esc(i.files.name)}.srt">Captions (SRT)</a>` : ""}</p>` : `<p class="dim">The files have expired. The record and links stay here.</p>`}
${inQueue(i, now) ? `<ol class="steps">${steps.map((s) => `<li>${s}</li>`).join("")}</ol><details class="gt"><summary>Before you post: ${GATES.length} checks</summary><ul class="steps">${GATES.map((s) => `<li>${s}</li>`).join("")}</ul></details>` : ""}
<p class="k"><b>Topic</b> ${esc(i.topic)}</p>${i.also.length ? `<p class="k"><b>Also in</b> ${i.also.map((s) => esc(SER[s])).join(", ")}</p>` : ""}${i.ref ? `<p class="k"><b>Ref</b> ${esc(i.ref)}</p>` : ""}
${i.checks ? `<p class="k"><b>Checks</b> ${esc(i.checks)}</p>` : ""}${i.sources.length ? `<p class="k"><b>Sources</b> ${i.sources.map((s) => s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : esc(s.title || s)).join("; ")}</p>` : ""}</div></div>
${kin.length ? `<h3>${i.form === "long" ? "Shorts from this episode" : "Same episode"}</h3><div class="kin">${kin.map((k) => `<button type="button" data-open="${esc(k.id)}">${esc(k.title)} <span class="pfs">${Object.keys(PF).filter((p) => k.platforms[p].state !== "na").map((p) => chip(p, k.platforms[p])).join("")}</span></button>`).join("")}</div>` : ""}
<div class="pboxes">${Object.keys(PF).filter((p) => i.platforms[p].state !== "na").map((p) => platformBox(i, p)).join("")}</div>
${t.endscreen || t.community ? `<section class="pbox">${t.endscreen ? `<p class="k"><b>End screen</b> ${esc(t.endscreen)}</p>` : ""}${box("Community post (optional)", t.community)}</section>` : ""}
${m ? `<details class="mk"><summary>Market data (${esc(m.at)})</summary><div class="t"><table><tr><th>House</th><th>Now</th><th>Usual</th><th>Profit now</th><th>Sold a day</th></tr>${Object.entries(m.houses).map(([h, x]) => `<tr><td>${esc(h)}</td><td>${esc(x.now)}</td><td>${esc(x.usual)}</td><td>${esc(x.profit_now)}</td><td>at least ${Number(x.sold_a_day_at_least).toLocaleString("en-US")}</td></tr>`).join("")}</table></div><p class="dim">Materials: ${esc((m.materials || []).join(" + "))}, ${esc(m.cost)} a craft. Profit is potential, from lowest listings.</p></details>` : ""}`;
  }
  function show(id) { open = items.find((i) => i.id === id); if (!open) return; dlg.innerHTML = pkg(open); if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }
  async function save(c, msg) {
    let r;
    if (D.preview) r = root.HQPreviewSave(c);
    else try { const a = await fetch("/hq/content/status", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(c) }); r = await a.json(); } catch { r = { error: "Not saved. Check your connection and try again." }; }
    if (r.error) { if (msg) msg.textContent = r.error; return; }
    items = items.map((i) => i.id === r.item.id ? r.item : i); draw(); const y = dlg.scrollTop; show(r.item.id); dlg.scrollTop = y;
    const m = c.platform && $(`[data-p="${c.platform}"] .msg`, dlg); if (m) m.textContent = D.preview ? "Saved in this preview only." : "Saved.";
  }
  // "2027-01-02T13:00" typed as New York time -> seconds since 1970
  function etSeconds(v) { const g = Date.parse(v + ":00Z"); if (!g) return null; const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { ...TZ, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(new Date(g)).map((x) => [x.type, x.value])); return (g + (g - Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute))) / 1000; }

  document.addEventListener("click", (e) => {
    const q = (s) => e.target.closest(s); let b;
    if ((b = q("[data-open]"))) return show(b.dataset.open);
    if (q("[data-close]") || e.target === dlg) return dlg.close();
    if ((b = q("[data-b]"))) { f = { ...f, bucket: f.bucket === b.dataset.b ? "" : b.dataset.b }; f.view = f.bucket ? "all" : "queue"; return draw(); }
    if ((b = q("[data-v]"))) { f = { ...f, view: b.dataset.v, bucket: "" }; return draw(); }
    if (q("[data-approve]")) return save({ id: open.id, approved: true });
    if (q("[data-play]")) { $("[data-media]", dlg).innerHTML = `<video src="${esc(open.files.video)}" controls autoplay playsinline></video>`; return; }
    if ((b = q("[data-copy]"))) { const t = b.closest(".cp").querySelector("textarea"); const ok = () => { b.textContent = "Copied"; setTimeout(() => b.textContent = "Copy", 1500); }; navigator.clipboard ? navigator.clipboard.writeText(t.value).then(ok, () => t.select()) : t.select(); return; }
    if (q("[data-clear]")) { f = { view: f.view }; $("#filters").reset(); draw(); }
  });
  dlg.addEventListener("close", () => { dlg.innerHTML = ""; });   // stops any video
  $("#filters").addEventListener("input", (e) => { f = { ...f, [e.target.name]: e.target.value }; $("[name=state]").disabled = !f.platform; if (!f.platform) f.state = ""; draw(); });
  $("#filters").addEventListener("submit", (e) => e.preventDefault());
  dlg.addEventListener("change", (e) => { if (e.target.name === "state") { const r = e.target.form; $(".w", r).hidden = e.target.value !== "scheduled"; } });
  dlg.addEventListener("submit", (e) => { e.preventDefault(); const r = e.target, p = r.closest("[data-p]").dataset.p; save({ id: open.id, platform: p, state: r.elements.state.value, url: r.elements.url.value.trim(), when: r.elements.when.value ? etSeconds(r.elements.when.value) : null }, $(".msg", r)); });
  draw();
})(typeof window === "undefined" ? globalThis : window);
