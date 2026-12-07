// Site motion (SpawnFrame, GoldCraft, ForeverChat): header Download button, reveal on scroll, highlight, card light. Small, no libraries.
(function () {
  var d = document, root = d.documentElement;
  root.classList.add("js");
  var reduced = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  // Header: shadow once scrolled, Download button once the hero's button is out of view
  var top = d.querySelector(".top"), heroBtn = d.querySelector(".hero .btn.gold, .hero .btn.primary");
  addEventListener("scroll", function () { if (top) top.classList.toggle("scrolled", scrollY > 8); }, { passive: true });
  if (top && !heroBtn) top.classList.add("show-dl"); // pages without a hero Download: show it from the start
  if ("IntersectionObserver" in window && top && heroBtn) {
    new IntersectionObserver(function (es) { top.classList.toggle("show-dl", !es[0].isIntersecting); },
      { rootMargin: "-60px 0px 0px 0px" }).observe(heroBtn);
  }

  // Nav: mark the section you're in
  var links = [].slice.call(d.querySelectorAll('.top nav a')).filter(function (a) {
    var h = a.getAttribute("href") || ""; return h.charAt(0) === "#" || (h.indexOf("/#") === 0 && location.pathname === "/");
  });
  if ("IntersectionObserver" in window && links.length) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        links.forEach(function (a) { a.classList.toggle("on", a.getAttribute("href").replace(/^\//, "") === "#" + e.target.id); });
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    links.forEach(function (a) { var s = d.querySelector(a.getAttribute("href").replace(/^\//, "")); if (s) io.observe(s); });
  }

  // Reveal as you scroll; items in a group come in one after another
  var groups = [".features", ".houses", ".steps", ".good", ".grid", ".principles"];
  groups.forEach(function (g) {
    [].forEach.call(d.querySelectorAll(g), function (box) {
      [].forEach.call(box.children, function (el, i) { el.classList.add("rv"); el.style.setProperty("--i", i % 6); });
    });
  });
  [].forEach.call(d.querySelectorAll("section > h2, h2 + .intro, section .eyebrow, section h2, .lead, .cols, .band, .note, .cmds, .dl-note"), function (el) { el.classList.add("rv"); });
  var rv = d.querySelectorAll(".rv");
  if (!reduced && "IntersectionObserver" in window) {
    var ro = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("in"); ro.unobserve(e.target); } });
    }, { rootMargin: "0px 0px -8% 0px" });
    [].forEach.call(rv, function (el) { ro.observe(el); });
  } else {
    [].forEach.call(rv, function (el) { el.classList.add("in"); });
  }

  // The lede's highlight
  var hl = d.querySelector(".hl");
  if (hl) requestAnimationFrame(function () { requestAnimationFrame(function () { hl.classList.add("on"); }); });

  // Feature cards: the light follows the mouse
  [].forEach.call(d.querySelectorAll(".feature, .card, .cols > div"), function (c) {
    c.addEventListener("pointermove", function (e) {
      var r = c.getBoundingClientRect();
      c.style.setProperty("--mx", (e.clientX - r.left) + "px");
      c.style.setProperty("--my", (e.clientY - r.top) + "px");
    });
  });

  // Preview only: a switch to compare with motion off
  var flag = d.getElementById("preview-flag");
  if (flag) flag.querySelector("button").addEventListener("click", function () {
    var off = root.classList.toggle("no-motion");
    this.textContent = off ? "Motion: off" : "Motion: on";
  });
})();
