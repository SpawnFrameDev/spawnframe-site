"""Version-stamp the site's own CSS, JS and SVG links (?v=<hash of the file>) in every HTML page.
Cloudflare lets browsers keep these files for hours; a new stamp makes them fetch the new copy.
Run before every commit:  python3 tools/stamp.py"""
import hashlib, pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent
def stamp(m):
    attr, path = m.group(1), m.group(2)
    f = root / path.lstrip("/")
    if not f.is_file():
        return m.group(0)
    h = hashlib.md5(f.read_bytes()).hexdigest()[:8]
    return f'{attr}="{path}?v={h}"'
pat = re.compile(r'(href|src)="(/[^"?#]+\.(?:css|js|svg))(?:\?v=[0-9a-f]+)?"')
for page in root.rglob("*.html"):
    text = page.read_text(encoding="utf-8")
    new = pat.sub(stamp, text)
    if new != text:
        page.write_text(new, encoding="utf-8")
        print("stamped", page.relative_to(root))

# product versions (products.json, and goldcraft/companion.json for the Companion) into every page
import json
prod = json.loads((root / "products.json").read_text(encoding="utf-8"))
comp = json.loads((root / "goldcraft/companion.json").read_text(encoding="utf-8"))
ver = {k: v["version"] for k, v in prod.items() if isinstance(v, dict) and v.get("version")}
ver["companion"] = comp["version"]
ver["companion_size"] = f'{comp["bytes"] / 1_000_000:.1f} MB'
ver["companion_sha"] = comp["sha256"]
ver["companion_released"] = __import__("datetime").date.fromisoformat(comp["released"]).strftime("%-d %B %Y")
for k, v in prod.items():
    if isinstance(v, dict) and v.get("released"):
        ver[k + "_released"] = __import__("datetime").date.fromisoformat(v["released"]).strftime("%-d %B %Y")
comp_zip = "/goldcraft/download/" + comp["url"].rsplit("/", 1)[1]
for page in root.rglob("*.html"):
    text = page.read_text(encoding="utf-8")
    new = re.sub(r'(<span data-v="(\w+)">)[^<]*(</span>)', lambda m: m.group(1) + ver.get(m.group(2), "?") + m.group(3), text)
    new = re.sub(r"/goldcraft/download/GoldCraftCompanion-[\d.]+\.zip", comp_zip, new)
    if new != text:
        page.write_text(new, encoding="utf-8")
        print("versions", page.relative_to(root))

# ---------------------------------------------------------------- shared header and footer
# One header and footer for every page (tools/partials/), filled in between <!-- header:start/end -->
# and <!-- footer:start/end --> markers. Which link is lit and which Download button shows depend on
# the page. The market pages (a function) get the same pieces through functions/_lib/chrome.js.
DL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v12m0 0-5-5m5 5 5-5M5 20h14"/></svg>'
NAV = [("goldcraft", "/goldcraft/", "GoldCraftForever"), ("companion", "/goldcraft/companion/", "Companion"),
       ("foreverchat", "/foreverchat/", "ForeverChat"), ("market", "/goldcraft/market/", "Market"), ("guides", "/goldcraft/guides/", "Guides"), ("help", "/help/", "Help")]
def section_of(rel):
    rel = rel.replace("\\", "/")
    for pre, sec in [("goldcraft/companion/", "companion"), ("goldcraft/market/", "market"), ("goldcraft/guides/", "guides"), ("goldcraft/", "goldcraft"), ("market-watch/", "market"),
                     ("foreverchat/", "foreverchat"), ("help/", "help")]:
        if rel.startswith(pre): return sec
    return None
def download_for(sec):
    gcf = prod["goldcraftforever"]["download"]
    if sec in ("goldcraft", "market", "guides"):
        return f'<a class="btn gold hdr" href="{gcf}">{DL_ICON}Download</a>'
    if sec == "companion":
        return f'<a class="btn gold hdr" href="{comp_zip}" download>{DL_ICON}Download</a>'
    if sec == "foreverchat":
        return f'<a class="btn primary hdr" href="{prod["foreverchat"]["download"]}">{DL_ICON}Download</a>'
    return ""
def header_for(sec):
    links = "".join(f'<a href="{h}"' + (' class="on" aria-current="page"' if k == sec else "") + f'>{n}</a>' for k, h, n in NAV)
    return (root / "tools/partials/header.html").read_text(encoding="utf-8").strip().replace("{{links}}", links).replace("{{download}}", download_for(sec))
FOOTER = (root / "tools/partials/footer.html").read_text(encoding="utf-8").strip()
def put(text, name, block, old_pat):
    s, e = f"<!-- {name}:start -->", f"<!-- {name}:end -->"
    wrapped = f"{s}\n{block}\n{e}"
    if s in text:
        return re.sub(re.escape(s) + r".*?" + re.escape(e), lambda m: wrapped, text, count=1, flags=re.S)
    return re.sub(old_pat, lambda m: wrapped, text, count=1, flags=re.S)
for page in root.rglob("*.html"):
    rel = str(page.relative_to(root))
    if rel.startswith(("tools/", "node_modules/")) or rel.endswith(".html.js"): continue
    text = page.read_text(encoding="utf-8")
    if "<header" not in text and "<!-- header:start -->" not in text: continue
    sec = section_of(rel)
    new = put(text, "header", header_for(sec), r'<header class="top">.*?</header>')
    new = put(new, "footer", FOOTER, r'<footer class="foot">.*?</footer>')
    if new != text:
        page.write_text(new, encoding="utf-8")
        print("chrome", rel)
lib = root / "functions/_lib/chrome.js"
js = ("// Made by tools/stamp.py from tools/partials/: the shared header and footer for the market pages. Don't edit by hand.\n"
      f"export const HEADER = {json.dumps(pat.sub(stamp, header_for('market')))};\nexport const GUIDES_HEADER = {json.dumps(pat.sub(stamp, header_for('guides')))};\nexport const FOOTER = {json.dumps(FOOTER)};\n")
if not lib.exists() or lib.read_text(encoding="utf-8") != js:
    lib.write_text(js, encoding="utf-8"); print("chrome functions/_lib/chrome.js")

# the market pages are built by a function: keep its stylesheet versions in step too
fn = root / "functions/goldcraft/market/[[path]].js"
if fn.is_file():
    text = fn.read_text(encoding="utf-8")
    h = lambda f: hashlib.md5((root / f).read_bytes()).hexdigest()[:8]
    new = re.sub(r'const CSS_V = "[0-9a-f]+"', f'const CSS_V = "{h("goldcraft/market.css")}"', text)
    new = re.sub(r'const MOTION_V = "[0-9a-f]+"', f'const MOTION_V = "{h("goldcraft/motion.css")}"', new)
    new = re.sub(r'const MOTION_JS_V = "[0-9a-f]+"', f'const MOTION_JS_V = "{h("motion.js")}"', new)
    new = re.sub(r'const EVENTS_V = "[0-9a-f]+"', f'const EVENTS_V = "{h("events.js")}"', new)
    new = re.sub(r'const CONSENT_V = "[0-9a-f]+"', f'const CONSENT_V = "{h("consent.js")}"', new)
    new = re.sub(r'const MARKET_JS_V = "[0-9a-f]+"', f'const MARKET_JS_V = "{h("goldcraft/market.js")}"', new)
    new = re.sub(r'/goldcraft/goldcraft\.css\?v=[0-9a-f]+', f'/goldcraft/goldcraft.css?v={h("goldcraft/goldcraft.css")}', new)
    if new != text:
        fn.write_text(new, encoding="utf-8")
        print("stamped", fn.relative_to(root))

# the guides are built by a function too
gfn = root / "functions/goldcraft/guides/[[path]].js"
if gfn.is_file():
    text = gfn.read_text(encoding="utf-8")
    h = lambda f: hashlib.md5((root / f).read_bytes()).hexdigest()[:8]
    new = re.sub(r'const GUIDES_CSS_V = "[0-9a-z]+"', f'const GUIDES_CSS_V = "{h("goldcraft/guides.css")}"', text)
    new = re.sub(r'/goldcraft/goldcraft\.css\?v=[0-9a-f]+', f'/goldcraft/goldcraft.css?v={h("goldcraft/goldcraft.css")}', new)
    if new != text:
        gfn.write_text(new, encoding="utf-8")
        print("stamped", gfn.relative_to(root))

# stamp again: the header and footer may have brought in unstamped links
for page in root.rglob("*.html"):
    text = page.read_text(encoding="utf-8")
    new = pat.sub(stamp, text)
    if new != text:
        page.write_text(new, encoding="utf-8")
