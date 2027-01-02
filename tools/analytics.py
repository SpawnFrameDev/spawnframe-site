"""Put the Google Tag Manager container (GTM-K89J6D5Z) and the consent defaults in every page:
the static .html pages and the market pages built by functions/goldcraft/market/[[path]].js.
Safe to run again: it replaces what's between the markers. Run it after adding a page:
  python3 tools/analytics.py
Consent: ads off everywhere; analytics on, except in the EU/EEA/UK/CH, where it waits for Accept on
the banner from consent.js (Google gets only cookieless pings until then). The privacy page says so."""
import pathlib
import re

root = pathlib.Path(__file__).resolve().parent.parent
GTM = "GTM-K89J6D5Z"
REGIONS = ("AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE "
           "IS LI NO GB CH").split()
DENY_ADS = "ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied'"

HEAD = "\n".join([
    "<!-- analytics:start -->",
    "<script>",
    "window.dataLayer = window.dataLayer || [];",
    "function gtag(){dataLayer.push(arguments);}",
    f"gtag('consent', 'default', {{{DENY_ADS}, analytics_storage: 'denied', region: {REGIONS!r}, wait_for_update: 500}});",
    f"gtag('consent', 'default', {{{DENY_ADS}, analytics_storage: 'granted'}});",
    "try { var c = localStorage.getItem('sf-consent'); if (c) gtag('consent', 'update', {analytics_storage: c === 'yes' ? 'granted' : 'denied'}); } catch (e) {}",
    "(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});"
    "var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';"
    "j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);"
    f"}})(window,document,'script','dataLayer','{GTM}');",
    "</script>",
    '<script src="/consent.js" defer></script>',
    '<script src="/events.js" defer></script>',   # click tracking: leaving it out here used to drop it from every page (fixed 2027-01-02)
    "<!-- analytics:end -->",
])
BODY = "\n".join([
    "<!-- analytics-body:start -->",
    f'<noscript><iframe src="https://www.googletagmanager.com/ns.html?id={GTM}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>',
    "<!-- analytics-body:end -->",
])

head_re = re.compile(r"<!-- analytics:start -->.*?<!-- analytics:end -->\n?", re.S)
body_re = re.compile(r"<!-- analytics-body:start -->.*?<!-- analytics-body:end -->\n?", re.S)


def put(text):
    text = head_re.sub("", text)
    text = body_re.sub("", text)
    # as high in <head> as possible (right after the charset line), and first thing in <body>
    text = re.sub(r'(<head>\n<meta charset="utf-8">\n)', lambda m: m.group(1) + HEAD + "\n", text, count=1)
    if "<!-- analytics:start -->" not in text:
        text = text.replace("<head>\n", "<head>\n" + HEAD + "\n", 1)
    text = re.sub(r"(<body[^>]*>\n)", lambda m: m.group(1) + BODY + "\n", text, count=1)
    return text


pages = list(root.rglob("*.html")) + [root / "functions/goldcraft/market/[[path]].js"]
for page in pages:
    if "node_modules" in page.parts or not page.is_file():
        continue
    text = page.read_text(encoding="utf-8")
    if "<head>" not in text:
        continue
    new = put(text)
    if page.suffix == ".js":   # the market pages take their file versions from constants that stamp.py keeps
        new = new.replace('"/consent.js"', '"/consent.js?v=${CONSENT_V}"').replace('"/events.js"', '"/events.js?v=${EVENTS_V}"')
    if "/events.js" not in new:
        raise SystemExit(f"click tracking is missing from {page}")
    if "<!-- analytics:start -->" not in new or "<!-- analytics-body:start -->" not in new:
        raise SystemExit(f"couldn't place the tag in {page}")
    if new != text:
        page.write_text(new, encoding="utf-8")
        print("tagged", page.relative_to(root))
