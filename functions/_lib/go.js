// Short addresses for videos and posts (2026-12-20): spawnframe.dev/yt, /ig, /tt, /r, /dc, optionally followed by a
// profession (/yt/cooking), gcf / companion, or watch (the weekly Market Watch). They redirect with UTM tags so visits from each channel show up in
// analytics: links in YouTube Shorts descriptions and comments aren't clickable, so a short typed address on the
// video's end card (and the channel's profile link) is how a viewer gets here.
const PLACES = { "": "/goldcraft/market/", gcf: "/goldcraft/", companion: "/goldcraft/companion/", watch: "/market-watch/" };
export const go = (source, medium) => ({ request, params }) => {
  const url = new URL(request.url);
  const where = ((params.path || [])[0] || "").toLowerCase();
  const path = PLACES[where] || (/^[a-z][a-z-]{2,15}$/.test(where) ? `/goldcraft/market/${where}/` : PLACES[""]);
  const q = new URLSearchParams({ utm_source: source, utm_medium: medium, utm_campaign: "spawnframe-" + source });
  return new Response(null, { status: 302, headers: { Location: `${url.origin}${path}?${q}`, "Cache-Control": "no-store" } });
};
