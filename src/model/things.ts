/**
 * A thing to bring: the key it is known by, and its icon.
 *
 * @packageDocumentation
 */

/** Returns the key a thing is known by: its name ignoring case and spaces around it. */
export function thingKey(name: string): string {
  return name.trim().toLowerCase();
}

/** A thing to bring's icon, by a word in it; the first that matches is taken. */
export const PACK_ICONS: readonly (readonly [RegExp, string])[] = [
  [/taske|bag/, "mdi:bag-personal"],
  [/badetøj|svøm|swim/, "mdi:swim"],
  [/håndklæde|towel/, "mdi:shower"],
  [/sko|støvle|shoe|boot/, "mdi:shoe-sneaker"],
  [/tøj|t-shirt|shirt|clothes|kit/, "mdi:tshirt-crew-outline"],
  [/madpakke|frugt|lunch|food|mad/, "mdi:food-apple-outline"],
  [/fløjte|instrument|guitar|music|musik/, "mdi:music"],
  [/bog|hæfte|atlas|book/, "mdi:book-open-variant"],
  [/regn|rain|paraply|umbrella/, "mdi:umbrella-outline"],
  [/computer|ipad|tablet|laptop|pc/, "mdi:laptop"],
  [/penge|money|cash/, "mdi:cash"],
  [/penalhus|blyant|pen/, "mdi:pencil-outline"],
  [/drikkedunk|vand|water|bottle/, "mdi:cup-water"],
  [/cykel|hjelm|bike|helmet/, "mdi:bike"],
  [/tisse|toilet|wc/, "mdi:toilet"],
  [/briller|glasses/, "mdi:glasses"],
  [/nøgle|key/, "mdi:key"],
  [/høretelefon|headphone/, "mdi:headphones"],
  [/lommeregner|calculator/, "mdi:calculator"],
  [/lineal|ruler/, "mdi:ruler"],
  [/saks|scissors/, "mdi:scissors-cutting"],
  [/tandbørste|toothbrush/, "mdi:toothbrush"],
  [/billet|ticket/, "mdi:ticket"],
  [/telefon|mobil|phone/, "mdi:cellphone"],
  [/bold|fodbold|ball/, "mdi:soccer"],
];

/** Returns a thing to bring's icon: the one sent, else by a word in its name, else a bag. */
export function packIcon(name: string, sent: string | null): string {
  const lower = thingKey(name);
  return sent ?? PACK_ICONS.find(([words]) => words.test(lower))?.[1] ?? "mdi:bag-personal-outline";
}
