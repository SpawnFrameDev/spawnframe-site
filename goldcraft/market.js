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

  // The current profession stays in view in the scrolling bar
  var cur = document.querySelector(".mk-profs a.on");
  if (cur && cur.scrollIntoView) { var row = cur.parentNode; row.scrollLeft = cur.offsetLeft - row.clientWidth / 2 + cur.clientWidth / 2; }
})();
