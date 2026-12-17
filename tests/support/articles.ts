/**
 * Hand-written article fixtures for duplicate and quality tests. The "topic" pair covers the
 * same subject in independent words: they must never be treated as duplicates.
 */

export const SOURDOUGH_A = `Baking sourdough at home starts with a healthy starter, which is simply flour and water left to ferment until wild yeast and bacteria settle in together. Feed it every day with equal weights of flour and water, and within a week it should double in size a few hours after feeding and smell pleasantly tangy rather than sharp.

When the starter is ready, mix a small spoonful into a larger bowl of flour, water and salt. Rest the dough for thirty minutes, then fold it gently every half hour for the next two hours. These folds build strength without kneading, so the loaf holds its shape and traps big, irregular bubbles as it bakes.

Shape the dough, place it in a floured basket and refrigerate overnight. A cold, slow rise develops flavour and makes the dough easier to score. Bake in a preheated heavy pot with the lid on for twenty minutes, then remove the lid and finish until the crust is deep brown and the base sounds hollow when tapped.`;

export const SOURDOUGH_B = `Many beginners worry that bread made with wild yeast is complicated, yet the method is mostly patience. A jar on the counter, a spoon and a kitchen scale are enough to grow a culture that will raise every loaf you make for years afterwards.

My routine is simple: discard most of the jar each morning, add fresh flour and lukewarm water, and wait. Bubbles on the surface and a yoghurt-like aroma tell you the culture is active. Resist the urge to rush it; a sluggish jar usually just needs a warmer spot or a different flour such as wholemeal rye.

On baking day I prefer a wetter dough, stretched and folded in the bowl rather than kneaded on the table. After a long rest in the fridge the loaf goes into a very hot Dutch oven. The steam trapped inside gives the crackling crust that people photograph, and the open crumb inside rewards the wait.`;

export const COMMUTING = `Cycling to work changed my mornings more than I expected. The route I settled on follows a canal path for most of the way, which means no traffic lights, very few cars and a steady view of herons standing in the shallows. Twenty minutes of pedalling wakes me up better than coffee ever did.

The practical details matter, though. A good rear light, mudguards and a waterproof jacket that packs small make the difference between a pleasant ride and a miserable one. I keep a spare shirt at the office and a small pump under the saddle, because a flat tyre in the rain is the quickest way to hate the whole idea.

Over a year the savings added up as well. No parking fees, no fuel and far fewer sick days. The only real cost was the first month, when my legs complained, but that faded faster than I thought it would.`;

/** SOURDOUGH_A with case, punctuation and a handful of word swaps: the same article reworked lightly. */
export const SOURDOUGH_A_LIGHTLY_EDITED = SOURDOUGH_A.replace(
  "Baking sourdough at home starts",
  "BAKING SOURDOUGH AT HOME, starts",
)
  .replace("simply flour", "just flour")
  .replace("pleasantly tangy", "nicely tangy")
  .replace("finish until", "carry on until");

export const SPAM_BODY = `Buy now!!! Click here for a limited time offer: https://bit.ly/a1 https://bit.ly/a2 https://cheap.xyz/pills https://cheap.xyz/casino https://cheap.xyz/money. Make money fast and earn big with our work from home plan. Act now, 100% free, no credit check, casino bonus inside!`;

export const KEYWORD_STUFFED = `${"cheap flights ".repeat(40)}book the best cheap flights today with our cheap flights finder and cheap flights deals`;

export const GIBBERISH =
  "asdkjh qwrtpl zxcvbn mnbvcx lkjhgf poiuyt rewqas fdsazx cvbnmk jhgfds tyuiop hjklzx bnmqwe rtyuio";
