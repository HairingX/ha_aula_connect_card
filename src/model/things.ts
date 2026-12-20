/**
 * A thing to bring: its icon, and the key of a name typed.
 *
 * @packageDocumentation
 */

import type { TextKey } from "../core/i18n.ts";

/**
 * Returns the key a name typed in a form is known by until Aula Connect tells one: its words
 * ignoring case and the spaces around it, as the contract states a thing's key. What Aula
 * Connect sends carries its own `key`.
 */
export function typedKey(name: string): string {
  return name.trim().toLowerCase();
}

/** The icons a thing to bring can be given, each with the word for it, the common ones first. */
export const PACK_ICON_SET: readonly (readonly [string, TextKey])[] = [
  ["mdi:bag-personal", "iconBag"],
  ["mdi:tshirt-crew-outline", "iconClothes"],
  ["mdi:shoe-sneaker", "iconShoes"],
  ["mdi:food-apple-outline", "iconFood"],
  ["mdi:cup-water", "iconBottle"],
  ["mdi:book-open-variant", "iconBook"],
  ["mdi:swim", "iconSwim"],
  ["mdi:shower", "iconTowel"],
  ["mdi:umbrella-outline", "iconRain"],
  ["mdi:snowflake", "iconWinter"],
  ["mdi:hat-fedora", "iconHat"],
  ["mdi:weather-sunny", "iconSun"],
  ["mdi:bike", "iconBike"],
  ["mdi:soccer", "iconBall"],
  ["mdi:music", "iconMusic"],
  ["mdi:laptop", "iconComputer"],
  ["mdi:pencil-outline", "iconPencil"],
  ["mdi:palette-outline", "iconPaint"],
  ["mdi:scissors-cutting", "iconScissors"],
  ["mdi:calculator", "iconCalculator"],
  ["mdi:ruler", "iconRuler"],
  ["mdi:cash", "iconMoney"],
  ["mdi:ticket", "iconTicket"],
  ["mdi:key", "iconKey"],
  ["mdi:cellphone", "iconPhone"],
  ["mdi:headphones", "iconHeadphones"],
  ["mdi:glasses", "iconGlasses"],
  ["mdi:sunglasses", "iconSunglasses"],
  ["mdi:drama-masks", "iconCostume"],
  ["mdi:party-popper", "iconParty"],
  ["mdi:gift-outline", "iconGift"],
  ["mdi:camera-outline", "iconCamera"],
  ["mdi:pine-tree", "iconForest"],
  ["mdi:leaf", "iconLeaf"],
  ["mdi:tent", "iconTent"],
  ["mdi:bed-outline", "iconSleep"],
  ["mdi:flashlight", "iconTorch"],
  ["mdi:teddy-bear", "iconToy"],
  ["mdi:toothbrush", "iconToothbrush"],
  ["mdi:toilet", "iconToilet"],
  ["mdi:pill", "iconMedicine"],
];

// Danish puts what a thing is last ("idrætstaske" is a bag), so a word is matched by its end,
// inflected or not ("støvler"); a word that only begins like a thing ("skovtur") is not one.
const ENDING = "(?:e|er|erne|en|et|ne|n|r|s)?$";

function ends(words: string): RegExp {
  return new RegExp(`(?:${words})${ENDING}`, "u");
}

function whole(words: string): RegExp {
  return new RegExp(`^(?:${words})${ENDING}`, "u");
}

/** The icon guessed for a thing to bring by a word of its name; the first that matches is taken. */
export const PACK_ICONS: readonly (readonly [RegExp, string])[] = [
  [
    ends(
      "badetøj|svømmetøj|svømmetaske|svømning|badebukse|badedragt|bikini|swimsuit|swimming|swim",
    ),
    "mdi:swim",
  ],
  [ends("regntøj|regnjakke|regnbukse|regnslag|paraply|umbrella|raincoat"), "mdi:umbrella-outline"],
  [ends("vintertøj|flyverdragt|termotøj|vante|luffe|handske|snowsuit|glove"), "mdi:snowflake"],
  [ends("legetøj|bamse|sutteklud|tøjdyr|toy|teddy"), "mdi:teddy-bear"],
  [ends("nattøj|pyjamas|sovepose|dyne|pude|pillow"), "mdi:bed-outline"],
  [ends("håndklæde|towel|sæbe|soap|shampoo"), "mdi:shower"],
  [ends("taske|rygsæk|bag|backpack"), "mdi:bag-personal"],
  [ends("sko|støvle|shoe|boot|sneaker|sandal"), "mdi:shoe-sneaker"],
  [ends("hue|kasket"), "mdi:hat-fedora"],
  [
    ends("tøj|t-shirt|shirt|bluse|trøje|bukse|jakke|strømpe|sokke|clothes|sock"),
    "mdi:tshirt-crew-outline",
  ],
  [ends("teater|skuespil|drama|kostume|udklædning|costume"), "mdi:drama-masks"],
  [ends("fest|party|fastelavn"), "mdi:party-popper"],
  [ends("(?<!op)gave|gift|present"), "mdi:gift-outline"],
  [ends("skovtur|skov|juletræ|forest"), "mdi:pine-tree"],
  [ends("kastanje|kogle"), "mdi:leaf"],
  [whole("blad|blade"), "mdi:leaf"],
  [ends("kamera|camera|foto"), "mdi:camera-outline"],
  [ends("telt|lejrskole|camping"), "mdi:tent"],
  [ends("lommelygte|pandelampe|lygte|flashlight|torch"), "mdi:flashlight"],
  [ends("maling|farve|farveblyant|tusch|tusse|paint|crayon"), "mdi:palette-outline"],
  [
    ends("madpakke|madkasse|frugt|mad|frokost|snack|kage|lunch|food|cake"),
    "mdi:food-apple-outline",
  ],
  [ends("fløjte|instrument|guitar|violin|musik|music"), "mdi:music"],
  [ends("bog|bøger|hæfte|atlas|book"), "mdi:book-open-variant"],
  [ends("computer|ipad|tablet|laptop|chromebook"), "mdi:laptop"],
  [whole("pc"), "mdi:laptop"],
  [ends("penge|mønt|kontant|money|cash|coin"), "mdi:cash"],
  [ends("penalhus|blyant|viskelæder|pencil"), "mdi:pencil-outline"],
  [whole("pen|kuglepen"), "mdi:pencil-outline"],
  [ends("drikkedunk|dunk|vand|flaske|water|bottle"), "mdi:cup-water"],
  [ends("cykel|cykler|hjelm|løbehjul|bike|helmet|scooter"), "mdi:bike"],
  [ends("toilet"), "mdi:toilet"],
  [whole("wc|ble"), "mdi:toilet"],
  [ends("solbrille|sunglasse"), "mdi:sunglasses"],
  [ends("brille|glasse"), "mdi:glasses"],
  [ends("solcreme|sunscreen"), "mdi:weather-sunny"],
  [ends("nøgle"), "mdi:key"],
  [ends("høretelefon|headphone|earphone"), "mdi:headphones"],
  [ends("lommeregner|calculator"), "mdi:calculator"],
  [ends("lineal|ruler"), "mdi:ruler"],
  [ends("saks|scissor"), "mdi:scissors-cutting"],
  [ends("tandbørste|toothbrush"), "mdi:toothbrush"],
  [ends("billet|buskort|rejsekort|ticket"), "mdi:ticket"],
  [ends("telefon|mobil|phone"), "mdi:cellphone"],
  [ends("bold|ball"), "mdi:soccer"],
  [ends("medicin|pille|plaster|medicine"), "mdi:pill"],
];

/** Returns the icon guessed by a word of a thing's name; null where no word tells one. */
export function guessIcon(name: string): string | null {
  const words = typedKey(name)
    .split(/[^\p{L}\p{N}-]+/u)
    .filter(Boolean);
  return PACK_ICONS.find(([pattern]) => words.some((word) => pattern.test(word)))?.[1] ?? null;
}

/** Returns a thing to bring's icon: the one sent, else one guessed by its name, else a bag. */
export function packIcon(name: string, sent: string | null): string {
  return sent ?? guessIcon(name) ?? "mdi:bag-personal-outline";
}

/** How many icons are offered before the whole set is asked for. */
export const SUGGESTED = 5;

/**
 * Returns the icons first offered for a thing typed: the one guessed by its name, then those
 * `used` before, then the common ones, each once.
 */
export function iconSuggestions(name: string, used: readonly string[]): string[] {
  const guessed = guessIcon(name);
  return [
    ...new Set([
      ...(guessed === null ? [] : [guessed]),
      ...used,
      ...PACK_ICON_SET.map(([icon]) => icon),
    ]),
  ].slice(0, SUGGESTED);
}
