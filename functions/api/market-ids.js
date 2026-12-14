// The items and houses the public market pages need (2026-12-09). Read by the hourly price job
// (github.com/SpawnFrameDev/goldcraft-prices, tools/market.py), which asks Supabase's public_market()
// for these numbers and saves them to PRICES_KV, one key per market ("market:us-normal", ...), so a page
// view never waits on Supabase. Same lists the market pages use, so the two can't drift apart.
// "houses" stays the US Normal three for older copies of the job; "markets" lists every page market.
import RECIPES from "../_lib/recipes.js";
import { MARKETS, DEFAULT_MARKET, housesOf } from "../_lib/markets.js";

export async function onRequest() {
  const ids = new Set();
  for (const rows of Object.values(RECIPES.professions))
    for (const [, out, , mats] of rows) { ids.add(out); for (let i = 0; i < mats.length; i += 2) ids.add(mats[i]); }
  for (const list of Object.values(RECIPES.gathered || {})) for (const id of list) ids.add(id);
  const body = {
    ids: [...ids],
    houses: housesOf(DEFAULT_MARKET).map((h) => h[0]),
    markets: Object.fromEntries(MARKETS.map((m) => [m.slug, housesOf(m).map((h) => h[0])])),
  };
  return new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" },
  });
}
