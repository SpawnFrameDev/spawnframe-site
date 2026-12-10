// SpawnFrame: the analytics choice for visitors in the EU, EEA, UK and Switzerland.
// Google Analytics (through Google Tag Manager) counts visits everywhere else with its usual cookies.
// There, it only gets cookieless pings until you click Accept here; Decline keeps it that way.
// Ads and ad personalisation are off for everyone: this site has no ads.
// Your choice is kept in this browser (localStorage "sf-consent"); "Cookie choice" in the footer of
// the privacy page brings this back.
(function () {
  var KEY = "sf-consent";
  function choice() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function save(v) { try { localStorage.setItem(KEY, v); } catch (e) {} }
  function europe() {
    try { return /^Europe\//.test(Intl.DateTimeFormat().resolvedOptions().timeZone || ""); } catch (e) { return false; }
  }
  function apply(v) {
    if (typeof window.gtag === "function") window.gtag("consent", "update", { analytics_storage: v === "yes" ? "granted" : "denied" });
  }
  function banner(force) {
    if (!force && (choice() || !europe())) return;
    if (document.getElementById("sf-consent")) return;
    var b = document.createElement("div");
    b.id = "sf-consent";
    b.setAttribute("role", "dialog");
    b.setAttribute("aria-label", "Cookie choice");
    b.style.cssText = "position:fixed;left:16px;right:16px;bottom:16px;max-width:560px;margin:0 auto;z-index:9999;" +
      "background:#14110d;color:#eee3cf;border:1px solid #6b4f22;border-radius:8px;padding:14px 16px;" +
      "font:14px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.5)";
    b.innerHTML = 'This site counts visits with Google Analytics to see which pages help players. ' +
      'May it use analytics cookies? No ads, nothing sold. <a href="/privacy/" style="color:#e8b64c">Privacy</a>' +
      '<div style="margin-top:10px;display:flex;gap:8px;justify-content:flex-end">' +
      '<button type="button" data-v="no" style="padding:6px 14px;border-radius:5px;border:1px solid #6b4f22;background:transparent;color:#eee3cf;cursor:pointer">Decline</button>' +
      '<button type="button" data-v="yes" style="padding:6px 14px;border-radius:5px;border:1px solid #e8b64c;background:#e8b64c;color:#1b120b;font-weight:600;cursor:pointer">Accept</button></div>';
    b.addEventListener("click", function (e) {
      var v = e.target && e.target.getAttribute && e.target.getAttribute("data-v");
      if (!v) return;
      save(v); apply(v); b.remove();
    });
    document.body.appendChild(b);
  }
  window.sfCookieChoice = function () { banner(true); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { banner(false); });
  else banner(false);

  // Page controls (2026-12-10): handled here instead of onclick="" attributes, so the site's
  // Content-Security-Policy can refuse every inline handler. data-sf="menu" opens the phone menu,
  // "cookie" brings back the cookie choice, "go" (a <select>) opens the page picked.
  document.addEventListener("click", function (e) {
    var el = e.target && e.target.closest && e.target.closest("[data-sf]");
    if (!el) return;
    var what = el.getAttribute("data-sf");
    if (what === "menu") {
      var top = el.closest(".top"), open = top.classList.toggle("open");
      el.setAttribute("aria-expanded", open ? "true" : "false");
    } else if (what === "cookie") {
      e.preventDefault();
      banner(true);
    }
  });
  document.addEventListener("change", function (e) {
    var el = e.target;
    if (el && el.getAttribute && el.getAttribute("data-sf") === "go" && el.value) location.href = el.value;
  });
})();
