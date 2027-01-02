"""Weekly Market Watch pages, made from tools/market-watch/*.json (one file a week).
  python3 tools/market_watch.py    then tools/analytics.py and tools/stamp.py, as for any page
Each episode gets /market-watch/<slug>/ and the list at /market-watch/ puts the newest first. Set "youtube_id" only once Zack has posted the
video and it is public: until then the page shows the thumbnail without a link. Pictures live in market-watch/<slug>/ (webp, plus og.jpg)."""
import html, json, pathlib, re
root = pathlib.Path(__file__).resolve().parent.parent; W = root / "market-watch"; BASE = "https://spawnframe.dev"
E = sorted((json.loads(p.read_text("utf-8")) | {"key_date": p.stem} for p in (root / "tools/market-watch").glob("*.json")), key=lambda e: e["key_date"], reverse=True)
esc = lambda s: html.escape(str(s), quote=True)
# Checks: a page is only written when every episode file passes. Text may hold <b>, </b> and https links to the sites below, nothing else.
HOSTS = ("worldofwarcraft.blizzard.com", "us.forums.blizzard.com", "news.blizzard.com", "spawnframe.dev")
LINK = re.compile(r'<a href="(https://([^/"]+)/[^"<>]*|/[a-z0-9/-]*)">')
def rich(s, where):
    for m in LINK.finditer(s):
        if m.group(2) and m.group(2) not in HOSTS: raise SystemExit(f"{where}: link to {m.group(2)} isn't allowed")
    left = re.sub(r"</?b>|</a>", "", LINK.sub("", s))
    if "<" in left or ">" in left or s.count("</a>") != len(LINK.findall(s)) or s.count("<b>") != s.count("</b>"): raise SystemExit(f"{where}: only <b> and approved links are allowed: {s[:80]}")
    return s
def check(e):
    w = f'{e["key_date"]}.json'
    def need(ok, what):
        if not ok: raise SystemExit(f"{w}: {what}")
    need(re.fullmatch(r"[a-z]{3}-\d{1,2}-\d{4}", e["slug"]), "slug must look like dec-21-2026")
    need(e["youtube_id"] == "" or re.fullmatch(r"[\w-]{11}", e["youtube_id"]), "youtube_id must be empty or 11 characters")
    need(re.fullmatch(r"\d{1,2}:\d{2}", e["length"]), "length must look like 5:11")
    need(re.fullmatch(r"\d{4}-\d\d-\d\d", e["published"]), "published must be a date")
    need(e["poster_alt"] and e["dates"] and e["prices_to"], "poster_alt, dates and prices_to are needed")
    for n in [e["poster"] + ".webp", "og.jpg"] + [s["img"] + ".webp" for s in e["sections"] if s.get("img")]:
        need(re.fullmatch(r"[a-z0-9-]+\.(webp|jpg)", n) and (W / e["slug"] / n).is_file(), f"picture {n} is missing")
    for s in e["sections"]:
        need(not s.get("img") or s.get("alt"), f'{s["h"]}: the picture needs alt text')
        for p in s["p"]: rich(p, f'{w}, {s["h"]}')
    for n, u in e["sources"]: need(re.match(r"https://([^/]+)/", u) and re.match(r"https://([^/]+)/", u).group(1) in HOSTS, f"source {u} isn't allowed")
for e in E: check(e)
if len({e["slug"] for e in E}) != len(E): raise SystemExit("two episodes share a slug")
def page(path, title, desc, og, body, ld):
    url = f"{BASE}{path}"
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<!-- analytics:start -->
<!-- analytics:end -->
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<meta name="theme-color" content="#1b120b">
<link rel="canonical" href="{url}">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/brand/favicon-32.png" type="image/png" sizes="32x32">
<link rel="apple-touch-icon" href="/brand/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{BASE}{og}">
<meta name="twitter:card" content="summary_large_image">
<meta property="og:type" content="article">
<link rel="stylesheet" href="/goldcraft/goldcraft.css">
<link rel="stylesheet" href="/goldcraft/motion.css">
<script src="/motion.js" defer></script>
<link rel="stylesheet" href="/goldcraft/market.css">
<link rel="stylesheet" href="/market-watch/market-watch.css">
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False).replace("</", "<" + chr(92) + "/")}</script>
</head>
<body>
<!-- analytics-body:start -->
<!-- analytics-body:end -->
<!-- header:start -->
<!-- header:end -->
<main class="wrap market"><article class="gc-prose mw">
{body}
</article></main>
<!-- footer:start -->
<!-- footer:end -->
</body>
</html>
"""
def pic(e, n): return f'/market-watch/{e["slug"]}/{n}'
def video(e, first=False):
    img = f'<img src="{pic(e, e["poster"])}.webp" width="1280" height="720" alt="{esc(e["poster_alt"])}"{'' if first else ' loading="lazy"'}>'
    if not e["youtube_id"]: return f'<div class="mw-v">{img}</div>'
    return f'<a class="mw-v" href="https://www.youtube.com/watch?v={esc(e["youtube_id"])}">{img}<span class="mw-play">Watch on YouTube · {esc(e["length"])}</span></a>'
CTA = """<div class="mw-cta"><p><b>Check today's prices first.</b> These are from one past week.</p>
<p><a class="btn gold" href="/goldcraft/market/">See live prices</a> <a class="btn" href="/goldcraft/">Get the free addon</a></p></div>"""
HOW = """<h2>How to read the numbers</h2>
<ul><li>US Normal realms. Two figures in a row are Alliance, then Horde. Other regions and realm types have their own prices.</li><li>Prices come from Blizzard's auction house data, which we collect every hour. Each is the lowest listing, taken as the middle value of each day. They aren't completed sales.</li><li>Sales are the ones we can count, so the real number is at least that high.</li><li>Profit is on paper: after materials and your faction house's 5% cut (the neutral house takes 15%). It leaves out deposits, unsold items and your time.</li><li>The video's narrator is an AI voice. The goblin and the artwork are our own.</li></ul>"""
def table(t):
    return '<div class="mw-t" tabindex="0" role="region" aria-label="Price table"><table><tr>' + "".join(f'<th scope="col">{esc(c)}</th>' if c else "<td></td>" for c in t[0]) + "</tr>" + "".join(f'<tr><th scope="row">{esc(r[0])}</th>' + "".join(f"<td>{esc(c)}</td>" for c in r[1:]) + "</tr>" for r in t[1:]) + "</table></div>"
for i, e in enumerate(E):
    d = W / e["slug"]; d.mkdir(exist_ok=True); path = f'/market-watch/{e["slug"]}/'
    S = "".join(f'\n<h2>{esc(s["h"])}</h2>\n' + "".join(f"<p>{rich(p, s['h'])}</p>\n" for p in s["p"]) + (table(s["table"]) if s.get("table") else "") + (f'<img class="mw-c" src="{pic(e, s["img"])}.webp" width="1280" height="720" loading="lazy" alt="{esc(s["alt"])}">' if s.get("img") else "") for s in e["sections"])
    near = [(E[i + 1], "The week before")] if i + 1 < len(E) else []
    near += [(E[i - 1], "The week after")] if i else []
    body = f"""<section class="hero mk-hero"><p class="crumbs"><a href="/market-watch/">Market Watch</a> › Episode {e["number"]}</p>
<h1>{esc(e["title"])}</h1>
<p class="updated">{esc(e["dates"])} · US Normal, Alliance and Horde</p></section>
<p class="mw-lead">{esc(e["summary"])}</p>
<p class="mw-old">A look back: prices here run to {esc(e["prices_to"])} and have changed since.</p>
{video(e, True)}
<dl class="mw-k">{"".join(f"<div><dt>{esc(a)}</dt><dd>{esc(b)}</dd></div>" for a, b in e["key"])}</dl>{S}
{CTA}
{HOW}
<h2>Sources</h2>
<ul>{"".join(f'<li><a href="{esc(u)}">{esc(n)}</a></li>' for n, u in e["sources"])}</ul>
<p>{" · ".join(f'<a href="/market-watch/{x["slug"]}/">{t}</a>' for x, t in near) + (" · " if near else "")}<a href="/market-watch/">All Market Watch episodes</a></p>"""
    ld = {"@context": "https://schema.org", "@type": "Article", "headline": e["title"], "description": e["description"], "datePublished": e["published"], "image": f"{BASE}{pic(e, 'og.jpg')}", "mainEntityOfPage": BASE + path, "author": {"@type": "Organization", "name": "SpawnFrame", "url": BASE}, "publisher": {"@type": "Organization", "name": "SpawnFrame", "url": BASE}}
    if e["youtube_id"]:
        m, s = e["length"].split(":")
        ld["video"] = {"@type": "VideoObject", "name": e["title"], "description": e["description"], "thumbnailUrl": f"{BASE}{pic(e, 'og.jpg')}", "uploadDate": e["published"], "duration": f"PT{int(m)}M{int(s)}S", "url": f'https://www.youtube.com/watch?v={e["youtube_id"]}'}
    (d / "index.html").write_text(page(path, f'{e["title"]} · Market Watch', e["description"], pic(e, "og.jpg"), body, ld), "utf-8")
L = "".join(f'<li><a href="/market-watch/{e["slug"]}/"><img src="{pic(e, e["poster"])}.webp" width="1280" height="720" alt=""{' loading="lazy"' if i else ''}><span class="mw-d">Episode {e["number"]} · {esc(e["dates"])}</span><b>{esc(e["title"])}</b></a><p>{esc(e["summary"])}</p></li>' for i, e in enumerate(E))
desc = "A weekly look at WoW Forever auction house prices: what moved, which crafts paid on paper and which lost money."
body = f"""<section class="hero mk-hero"><p class="crumbs"><a href="/">SpawnFrame</a> › Market Watch</p>
<h1>Market Watch</h1>
<p class="updated">What moved in the WoW Forever auction houses, one week at a time.</p></section>
<ul class="mw-l">{L}</ul>
{CTA}"""
(W / "index.html").write_text(page("/market-watch/", "Market Watch: WoW Forever prices, week by week", desc, pic(E[0], "og.jpg"), body, {"@context": "https://schema.org", "@type": "CollectionPage", "name": "Market Watch", "description": desc, "url": f"{BASE}/market-watch/"}), "utf-8")
sm = root / "sitemap.xml"; t = re.sub(r"  <url><loc>https://spawnframe\.dev/market-watch/.*?</url>\n", "", sm.read_text("utf-8"))
rows = "".join(f"  <url><loc>{BASE}{p}</loc><lastmod>{d}</lastmod></url>\n" for p, d in [("/market-watch/", E[0]["published"]), *((f'/market-watch/{e["slug"]}/', e["published"]) for e in E)])
sm.write_text(t.replace("</urlset>", rows + "</urlset>"), "utf-8"); print(len(E), "episode(s)")
