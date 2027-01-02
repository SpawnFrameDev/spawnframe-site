// SpawnFrame site: a few named events in the Google Analytics the site already uses (same consent:
// see consent.js). They answer "did the buttons work?": nothing about who you are is added.
(function () {
  function ev(name, params) { try { if (typeof window.gtag === "function") window.gtag("event", name, params || {}); } catch (e) {} }
  window.sfEvent = ev;
  function product(href) {
    if (/goldcraftforever/i.test(href)) return "goldcraftforever";
    if (/1811600|foreverchat/i.test(href)) return "foreverchat";
    return "other";
  }
  function place(a) {
    if (a.closest(".top")) return "header";
    if (a.closest(".hero")) return "hero";
    if (a.closest(".band, .mk-cta")) return "section_end";
    if (a.closest(".card")) return "card";
    if (a.closest(".foot")) return "footer";
    return "page";
  }
  // our own accounts (2027-01-02): only these exact links count, and the page is sent as a section name, never an address
  var SOCIAL = { "https://www.youtube.com/@SpawnFrameYT": "youtube", "https://www.instagram.com/spawnframeig/": "instagram", "https://www.facebook.com/profile.php?id=61598602100841": "facebook" };
  var SECTIONS = [["/goldcraft/companion/", "companion"], ["/goldcraft/market/", "market"], ["/goldcraft/guides/", "guides"], ["/goldcraft/", "goldcraft"],
    ["/market-watch/", "market_watch"], ["/foreverchat/", "foreverchat"], ["/help/", "help"], ["/privacy/", "privacy"]];
  function section() {
    if (location.pathname === "/") return "home";
    for (var i = 0; i < SECTIONS.length; i++) if (location.pathname.indexOf(SECTIONS[i][0]) === 0) return SECTIONS[i][1];
    return "other";
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("a");
    if (!a) return;
    var h = a.getAttribute("href") || "";
    if (/curseforge\.com/.test(h)) ev("curseforge_click", { product: product(h), place: place(a), page: location.pathname });
    else if (/addons\.wago\.io/.test(h)) ev("wago_click", { product: product(h), place: place(a), page: location.pathname });
    else if (/GoldCraftCompanion-[\d.]+\.zip/.test(h)) ev("companion_download", { place: place(a), page: location.pathname });
    else if (Object.prototype.hasOwnProperty.call(SOCIAL, h)) ev("social_click", { platform: SOCIAL[h], place: place(a), section: section() });
    else if (/paypal\.me/.test(h)) ev("tip_click", { place: place(a) });
    else if (/^\/goldcraft\/start\/|^\/help\//.test(h)) ev("help_click", { place: place(a), page: location.pathname });
  }, true);

  // phone menu: close it on a link, a tap outside it, or Escape
  function closeMenu() { var t = document.querySelector(".top.open"); if (!t) return; t.classList.remove("open"); var b = t.querySelector(".menu-btn"); if (b) b.setAttribute("aria-expanded", "false"); }
  document.addEventListener("click", function (e) {
    var t = document.querySelector(".top.open"); if (!t) return;
    if (e.target.closest(".menu-btn")) return;
    if (!e.target.closest(".gnav") || e.target.closest(".gnav a")) closeMenu();
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeMenu(); });

  // the GoldCraft tour: started (first step past the first), finished (reached the last step)
  var started = false, done = false;
  document.addEventListener("gcf-tour", function (e) {
    var d = e.detail || {};
    if (!started && d.step > 1) { started = true; ev("demo_start", { product: "goldcraftforever" }); }
    if (!done && d.step === d.of) { done = true; ev("demo_complete", { product: "goldcraftforever", steps: d.of }); }
  });

  // market: auction house tabs (the profession pages are page views already)
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest(".mk-tab");
    if (t) ev("market_house", { house: t.dataset.house, page: location.pathname });
  });
  // market: shown when the shared prices couldn't be loaded, or an older copy is shown
  var st = document.querySelector("[data-market-state]");
  if (st) ev("market_data_error", { state: st.getAttribute("data-market-state"), page: location.pathname });
})();
