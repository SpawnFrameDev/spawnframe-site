// SpawnFrame HQ (2026-12-20): Zack's private stats page. The page itself is built every 2 hours by
// github.com/SpawnFrameDev/spawnframe-reports (hq.py, hq.yml) and stored in KV as "hq:page".
//
// Private by design: it is only served after Cloudflare Access has signed Zack in. Access puts a signed
// token (JWT) on every request it lets through; this function checks that token's signature against the
// team's public keys, its audience (this Access app) and its expiry. With ACCESS_TEAM or ACCESS_AUD unset,
// or any check failing, the answer is a plain 404, so the page can't leak before Access is set up.
//
// Settings (Cloudflare Pages > Settings > Variables):
//   ACCESS_TEAM  the Zero Trust team name (the part before .cloudflareaccess.com)
//   ACCESS_AUD   the Access application's "Application Audience (AUD) Tag"
//   GH_DISPATCH_TOKEN (optional, secret) fine-grained GitHub token, Actions: read and write on
//                spawnframe-reports only. Turns on the "Refresh now" button.

const NOT_FOUND = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

let certs = { team: "", at: 0, keys: [] };

function b64url(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

async function keysFor(team) {
  if (certs.team !== team || Date.now() - certs.at > 3600e3) {
    const r = await fetch(`https://${team}.cloudflareaccess.com/cdn-cgi/access/certs`);
    if (!r.ok) throw new Error("certs " + r.status);
    certs = { team, at: Date.now(), keys: (await r.json()).keys || [] };
  }
  return certs.keys;
}

async function signedIn(request, env) {
  if (!env.ACCESS_TEAM || !env.ACCESS_AUD) return null;
  const jwt = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!jwt) return null;
  const [h, p, s] = jwt.split(".");
  if (!h || !p || !s) return null;
  try {
    const head = JSON.parse(new TextDecoder().decode(b64url(h)));
    const body = JSON.parse(new TextDecoder().decode(b64url(p)));
    if (head.alg !== "RS256") return null;
    const jwk = (await keysFor(env.ACCESS_TEAM)).find((k) => k.kid === head.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(s), new TextEncoder().encode(`${h}.${p}`));
    const aud = Array.isArray(body.aud) ? body.aud : [body.aud];
    const now = Date.now() / 1000;
    if (!ok || !aud.includes(env.ACCESS_AUD) || !(body.exp > now) || body.iss !== `https://${env.ACCESS_TEAM}.cloudflareaccess.com`) return null;
    return body.email || "signed in";
  } catch {
    return null;
  }
}

export async function onRequest({ request, env, params }) {
  if (!(await signedIn(request, env))) return NOT_FOUND();
  const sub = (params.path || []).join("/");
  const url = new URL(request.url);

  if (sub === "refresh" && request.method === "POST") {
    // only from this site's own button (the Access cookie alone isn't enough against another site posting here)
    if (request.headers.get("Origin") !== url.origin || !env.GH_DISPATCH_TOKEN) return NOT_FOUND();
    const r = await fetch("https://api.github.com/repos/SpawnFrameDev/spawnframe-reports/actions/workflows/hq.yml/dispatches", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`, Accept: "application/vnd.github+json", "User-Agent": "spawnframe-hq" },
      body: JSON.stringify({ ref: "main" }),
    });
    return Response.redirect(`${url.origin}/hq/?refresh=${r.ok ? "started" : "failed"}`, 303);
  }
  if (sub !== "" || request.method !== "GET") return NOT_FOUND();

  let page = env.PRICES_KV ? await env.PRICES_KV.get("hq:page") : null;
  if (!page) {
    page = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>SpawnFrame HQ</title>
<body style="background:#060A12;color:#C5D1E0;font:16px system-ui;padding:24px">The first HQ page hasn't been built yet. It appears after the HQ workflow's first run.</body>`;
  }
  const state = url.searchParams.get("refresh");
  const note = state === "started" ? "Refreshing: reload in about a minute."
    : state === "failed" ? "Couldn't start a refresh. The next scheduled one still runs." : "";
  const button = env.GH_DISPATCH_TOKEN
    ? `<form method="post" action="/hq/refresh" style="margin:14px 0 0"><button style="background:#0B1324;color:#00E5FF;border:1px solid #233354;border-radius:8px;padding:8px 14px;font:inherit;cursor:pointer">Refresh now</button>${note ? ` <span style="color:#8A99B0;font-size:13px">${note}</span>` : ""}</form>`
    : "";
  return new Response(page.replace("<!--refresh-->", button), { headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8" } });
}
