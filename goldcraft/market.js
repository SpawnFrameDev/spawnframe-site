// Times: pages say the clock time (true however long a page was cached); this turns each into "12 min ago"
// from the reader's own clock and keeps it current. Runs on market pages and guides. (2026-12-15)
(function () {
  var els = [].slice.call(document.querySelectorAll("time[data-ago]"));
  if (!els.length) return;
  function tick() {
    var now = Date.now();
    els.forEach(function (el) {
      var t = Date.parse(el.getAttribute("datetime")); if (isNaN(t)) return;
      var m = Math.max(0, Math.round((now - t) / 60000)), h = Math.round(m / 60);
      el.textContent = m < 1 ? "just now" : m < 60 ? m + " min ago" : h < 48 ? h + " h ago" : Math.round(h / 24) + " days ago";
      el.title = new Date(t).toLocaleString();
      el.classList.toggle("old", m >= 120);
    });
  }
  tick(); setInterval(tick, 60000);
})();

// Market pages: auction house tabs. The house shown is the one in the link (#horde), else the one
// you picked last time, else the most active house (most players sharing, then freshest scan).
(function () {
  var tabs = document.querySelector(".mk-tabs");
  if (!tabs) return;
  var NAMES = { alliance: "a", horde: "h", neutral: "n" }, BACK = { a: "alliance", h: "horde", n: "neutral" };
  var buttons = [].slice.call(tabs.querySelectorAll(".mk-tab"));
  var panels = [].slice.call(document.querySelectorAll(".mk-house[data-house]"));
  document.documentElement.classList.add("mk-tabbed");

  function show(k, remember) {
    if (!BACK[k]) return;
    buttons.forEach(function (b) { var on = b.dataset.house === k; b.classList.toggle("on", on); b.setAttribute("aria-selected", on ? "true" : "false"); b.tabIndex = on ? 0 : -1; });
    panels.forEach(function (p) {
      var on = p.dataset.house === k;
      p.hidden = !on;
      if (on) [].forEach.call(p.querySelectorAll(".rv"), function (el) { el.classList.add("in"); });
    });
    if (remember) {
      try { localStorage.setItem("gcf-house", k); } catch (e) {}
      if (history.replaceState) history.replaceState(null, "", "#" + BACK[k]);
    }
  }

  var fromLink = NAMES[(location.hash || "").slice(1).toLowerCase()];
  var saved = null; try { saved = localStorage.getItem("gcf-house"); } catch (e) {}
  show(fromLink || (BACK[saved] ? saved : tabs.dataset.default) || "a", false);

  buttons.forEach(function (b, i) {
    b.addEventListener("click", function () { show(b.dataset.house, true); });
    b.addEventListener("keydown", function (e) {
      var step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      var next = buttons[(i + step + buttons.length) % buttons.length];
      next.focus(); show(next.dataset.house, true);
    });
  });
  addEventListener("hashchange", function () { var k = NAMES[location.hash.slice(1).toLowerCase()]; if (k) show(k, true); });

  // Keep the current house when moving between market pages
  [].forEach.call(document.querySelectorAll('.mk-profs a, .market a[href^="/goldcraft/market/"]'), function (a) {
    a.addEventListener("click", function () {
      var on = tabs.querySelector(".mk-tab.on");
      if (on && a.href.indexOf("#") < 0) a.href = a.href + "#" + BACK[on.dataset.house];
    });
  });
  var pick = document.querySelector(".mk-profs select");
  if (pick) pick.onchange = function () { var on = tabs.querySelector(".mk-tab.on"); location.href = this.value + (on ? "#" + BACK[on.dataset.house] : ""); };

  // Profession bar: arrows and fades only where there's more to see; the mouse wheel scrolls it
  // sideways; the current profession is brought into view.
  var bar = document.querySelector(".mk-profs"), row = bar && bar.querySelector(".row");
  if (row) {
    var L = bar.querySelector(".scr.l"), R = bar.querySelector(".scr.r");
    var upd = function () {
      var l = row.scrollLeft > 4, r = row.scrollLeft + row.clientWidth < row.scrollWidth - 4;
      bar.classList.toggle("more-l", l); bar.classList.toggle("more-r", r);
      if (L) L.hidden = !l; if (R) R.hidden = !r;
    };
    var by = function (dir) { row.scrollBy({ left: dir * row.clientWidth * 0.7, behavior: "smooth" }); };
    if (L) L.addEventListener("click", function () { by(-1); });
    if (R) R.addEventListener("click", function () { by(1); });
    row.addEventListener("scroll", upd, { passive: true });
    addEventListener("resize", upd);
    row.addEventListener("wheel", function (e) {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && row.scrollWidth > row.clientWidth) { row.scrollLeft += e.deltaY; e.preventDefault(); }
    }, { passive: false });
    var cur = row.querySelector("a.on");
    var centre = function () {
      if (cur) { row.style.scrollBehavior = "auto"; row.scrollLeft = (cur.offsetLeft - row.offsetLeft) - row.clientWidth / 2 + cur.offsetWidth / 2; row.style.scrollBehavior = ""; }
      upd();
    };
    centre();
    addEventListener("load", centre); // again once the fonts have set the real widths
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(centre);
  }
})();

// Share one answer (2026-12-20): the phone's share sheet where there is one, else copy the link.
// The link carries utm_source=share so shared visits show up in analytics.
(function () {
  [].slice.call(document.querySelectorAll(".mk-share")).forEach(function (b) {
    b.addEventListener("click", function () {
      var url = b.getAttribute("data-url"), text = b.getAttribute("data-text");
      if (navigator.share) { navigator.share({ title: document.title, text: text, url: url }).catch(function () {}); return; }
      var done = function () { b.textContent = "Link copied"; setTimeout(function () { b.textContent = "Share"; }, 2000); };
      if (navigator.clipboard) navigator.clipboard.writeText(text + " " + url).then(done, function () { window.prompt("Copy this link:", url); });
      else window.prompt("Copy this link:", url);
    });
  });
})();
