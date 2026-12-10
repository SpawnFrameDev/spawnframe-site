// Security headers for every page (2026-12-10, security plan item 3).
//
// Content-Security-Policy: scripts only from this site and Google Tag Manager / Analytics, and inline
// scripts only when they carry this response's nonce: a fresh random value per page view, added
// here to our own <script> tags. Cloudflare's bot check injects an inline script of its own and adds
// the same nonce to it by reading this header (developers.cloudflare.com, JavaScript detections).
// No inline event handlers anywhere (they're in consent.js). Styles may stay inline.
// Strict-Transport-Security: browsers use https for a year without asking again.
//
// Only pages (text/html) are touched; images, scripts and styles skip this (_routes.json).
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'nonce-{N}' https://*.googletagmanager.com https://static.cloudflareinsights.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https://www.googletagmanager.com https://*.google-analytics.com https://*.googletagmanager.com",
  "connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://cloudflareinsights.com",
  "font-src 'self'",
  "frame-src https://www.googletagmanager.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "upgrade-insecure-requests",
].join("; ");
export const HSTS = "max-age=31536000; includeSubDomains";

function nonce() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b));
}

export async function onRequest(context) {
  const res = await context.next();
  if (!(res.headers.get("Content-Type") || "").includes("text/html")) return res;
  const n = nonce();
  const out = new HTMLRewriter()
    .on("script", { element(e) { if (e.getAttribute("type") !== "application/ld+json") e.setAttribute("nonce", n); } })
    .transform(res);
  const r = new Response(out.body, out);
  r.headers.set(context.env.CSP_REPORT_ONLY === "1" ? "Content-Security-Policy-Report-Only" : "Content-Security-Policy", CSP.replace("{N}", n));
  r.headers.set("Strict-Transport-Security", HSTS);
  return r;
}
