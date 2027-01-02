"""Load every page of the site at phone and desktop width: screenshot, console errors, failed requests,
and an axe-core accessibility pass (serious and critical issues only).

    python3 tools/site_check.py https://<branch>.spawnframe-site.pages.dev  [out-dir]

Needs Playwright (pip) and axe-core (npm i axe-core; set AXE=/path/to/axe.min.js if it isn't in
./node_modules or /tmp/node_modules). Uses the installed Chrome. Free, runs locally, no service.
"""
import json, os, sys, pathlib
from playwright.sync_api import sync_playwright

BASE = sys.argv[1].rstrip("/")
OUT = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else "/tmp/site_check")
OUT.mkdir(parents=True, exist_ok=True)
PAGES = ["/", "/goldcraft/", "/goldcraft/companion/", "/goldcraft/start/", "/goldcraft/market/",
         "/goldcraft/market/alchemy/", "/market-watch/", "/market-watch/dec-21-2026/", "/goldcraft/guides/", "/goldcraft/market/herbalism/", "/foreverchat/", "/help/", "/privacy/", "/no-such-page/"]
SIZES = {"desktop": (1366, 900), "phone": (390, 844)}
AXE = next((p for p in [os.environ.get("AXE"), "node_modules/axe-core/axe.min.js", "/tmp/node_modules/axe-core/axe.min.js"] if p and os.path.exists(p)), None)

proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
report = []
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", proxy={"server": proxy} if proxy else None)
    for name, (w, h) in SIZES.items():
        ctx = b.new_context(viewport={"width": w, "height": h}, ignore_https_errors=True,
                            is_mobile=(name == "phone"), has_touch=(name == "phone"))
        for path in PAGES:
            pg = ctx.new_page()
            errs, bad = [], []
            pg.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.on("response", lambda r: bad.append(f"{r.status} {r.url}") if r.status >= 400 and "spawnframe" in r.url and "no-such-page" not in r.url else None)
            pg.goto(BASE + path, wait_until="networkidle", timeout=45000)
            pg.evaluate("document.querySelectorAll('.rv').forEach(e => e.classList.add('in'))")
            pg.wait_for_timeout(400)
            overflow = pg.evaluate("document.documentElement.scrollWidth > window.innerWidth + 1")
            shot = OUT / f"{name}{path.strip('/').replace('/', '_') or '_home'}.png"
            pg.screenshot(path=str(shot), full_page=True)
            a11y = []
            if AXE:
                pg.evaluate(pathlib.Path(AXE).read_text("utf-8"))   # a script tag would be refused by the site's own security header
                res = pg.evaluate("async () => (await axe.run(document, {resultTypes: ['violations']})).violations"
                                  ".filter(v => v.impact === 'serious' || v.impact === 'critical')"
                                  ".map(v => v.id + ' (' + v.nodes.length + '): ' + v.nodes.slice(0, 2).map(n => n.target.join(' ')).join(' | '))")
                a11y = res
            report.append({"page": path, "size": name, "console": errs[:5], "failed": bad[:5], "overflow_x": overflow, "a11y": a11y})
            pg.close()
        ctx.close()
    b.close()

(OUT / "report.json").write_text(json.dumps(report, indent=1))
for r in report:
    flags = [k for k in ("console", "failed", "a11y") if r[k]] + (["overflow_x"] if r["overflow_x"] else [])
    print(f"{r['size']:7} {r['page']:30} {'OK' if not flags else 'CHECK: ' + ', '.join(flags)}")
    for k in ("console", "failed", "a11y"):
        for line in r[k]:
            print(f"        {k}: {line[:220]}")
