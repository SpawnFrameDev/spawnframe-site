// Evergreen intros for the profession market pages (written 2026-12-14, ported 2026-12-20).
// Nothing here depends on today's prices or on where prices come from: the page states that itself.
// Each profession earns differently, so each says what its money actually comes from.

export const INTRO = {
  Alchemy: [
    "Alchemists make potions, elixirs, flasks and transmutes. All of them get used up, so demand comes back every raid night and every leveling session. That renewal is what alchemy money rests on.",
    "Three things decide whether a recipe is worth making. Herbs are most of the cost, and their prices move with how many gatherers are out. The number that sell a day decides how many you can actually move. The auction house keeps 5% (15% at the Neutral house). Transmutes and some flasks have cooldowns, so how often one character can make them caps their profit, however good it looks.",
    "If you also gather herbs, compare a recipe's profit with simply selling the herbs: the tables below buy every material at today's auction or vendor price, so they answer the question for someone buying, not farming.",
  ],
  Cooking: [
    "Cooking is the cheapest profession to level, and food never stops being eaten: buff food for dungeons and raids, plain food for leveling. Its money mostly comes from two places: buff food that groups buy before every run, and raw meat and fish that other cooks buy to level.",
    "Common food often sells at little or no profit, because many players level cooking and list what they make. The useful signal is a recipe that both shows a profit and has measured sales. Profit with no sales measured is a guess about demand.",
    "Many cooking materials come from fishing or from creatures you kill anyway. The tables buy every material at the auction house or a vendor, so if you farm your own, what you keep is higher (the Fishing page shows what raw fish sells for).",
  ],
  Enchanting: [
    "Most enchanting money never passes through the auction house. An enchant goes straight onto another player's gear, so there's nothing to list: that trade happens in trade chat and in person, and none of it shows up here.",
    "What the auction house does show is two smaller markets: enchanting materials (dusts, essences and shards, which come from disenchanting gear) and the few things enchanters make that can be sold, like oils, wands and rods. This page covers those two, not enchanting as a whole.",
    "If you disenchant, the real question is whether an item is worth more as materials than as itself. That depends on the item's level and quality and on the odds of each result, which this page doesn't model.",
  ],
};

// one short, contextual product line per profession (no pop-ups, one link)
export const PRODUCT = {
  Alchemy: "GoldCraftForever does this for your own character: which potions you can make with the herbs in your bags, what to buy and up to what price, and which house to post at.",
  Cooking: "GoldCraftForever does this for your own character: which recipes you know that make money, what your farmed meat and fish are worth raw versus cooked, and a shopping list for the rest.",
  Enchanting: "GoldCraftForever's Disenchant tab does the part this page can't: for the gear in your bags, it compares what each piece sells for with what disenchanting it is likely to give.",
};

// Enchanting materials shown on the Enchanting page (dusts, essences, shards, crystal)
export const ENCHANT_MATS = [10940, 11083, 11137, 11176, 16204, 10938, 10939, 10998, 11082, 11134, 11135, 11174, 11175,
  16202, 16203, 10978, 11084, 11138, 11139, 11177, 11178, 14343, 14344, 20725];
