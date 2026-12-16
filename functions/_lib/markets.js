// The game markets the public market pages can show (2026-12-14). WoW Forever has one auction house per
// region, ruleset and faction, so "the three auction houses" only means something once the region and
// ruleset are named. Shared by the pages (functions/goldcraft/market) and the price job's item list
// (functions/api/market-ids.js), so the two can't drift apart.
// The first one is the default: most players and most shared prices. Oceanic players use the US houses.
export const MARKETS = [
  { slug: "us-normal", region: "US", ruleset: "Normal", label: "US · Normal" },
  { slug: "us-pvp", region: "US", ruleset: "PvP", label: "US · PvP" },
  { slug: "us-rp", region: "US", ruleset: "RP", label: "US · RP" },
  { slug: "us-rppvp", region: "US", ruleset: "RPPvP", label: "US · RP-PvP" },
  { slug: "eu-normal", region: "EU", ruleset: "Normal", label: "EU · Normal" },
  { slug: "eu-pvp", region: "EU", ruleset: "PvP", label: "EU · PvP" },
  { slug: "eu-rp", region: "EU", ruleset: "RP", label: "EU · RP" },
  { slug: "eu-rppvp", region: "EU", ruleset: "RPPvP", label: "EU · RP-PvP" },
];
// RP and RP-PvP added 2026-12-16, once players' RP scans confirmed Blizzard's RP houses (goldcraft-prices
// config/houses.json). Market keys spell RP-PvP "RPPvP", as the addon and Companion store it.
export const DEFAULT_MARKET = MARKETS[0];
export const BY_MARKET = Object.fromEntries(MARKETS.map((m) => [m.slug, m]));

// [market key, label, auction house cut]
export const housesOf = (m) => [
  [`${m.region}:${m.ruleset}:Alliance`, "Alliance", 0.05],
  [`${m.region}:${m.ruleset}:Horde`, "Horde", 0.05],
  [`${m.region}:${m.ruleset}:Neutral`, "Neutral", 0.15],
];
