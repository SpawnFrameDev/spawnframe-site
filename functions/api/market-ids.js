// The items and houses the public market pages need (2026-12-09). Read by the hourly price job
// (github.com/SpawnFrameDev/goldcraft-prices, tools/market.py), which asks Supabase's public_market()
// for these numbers and saves them to PRICES_KV as "market", so a page view never waits on Supabase.
// Same list the market pages build from recipes.js, so the two can't drift apart.
import RECIPES from "../_lib/recipes.js";

const HOUSES = ["US:Normal:Alliance", "US:Normal:Horde", "US:Normal:Neutral"];

export async function onRequest() {
  const ids = new Set();
  for (const rows of Object.values(RECIPES.professions))
    for (const [, out, , mats] of rows) { ids.add(out); for (let i = 0; i < mats.length; i += 2) ids.add(mats[i]); }
  for (const list of Object.values(RECIPES.gathered || {})) for (const id of list) ids.add(id);
  return new Response(JSON.stringify({ ids: [...ids], houses: HOUSES }), {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" },
  });
}
