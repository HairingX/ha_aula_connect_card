/**
 * The family's things, each defined once: its icon, what it says, and what it holds for each
 * child, each part for all children, only some, or all but some.
 *
 * @packageDocumentation
 */

/** Which children something is for: every child, only those ticked, or all but those ticked. */
export type ReachKind = "all" | "only" | "except";

/** The choices of `ReachKind`, in the order they are offered. */
export const REACH_KINDS: readonly ReachKind[] = ["all", "only", "except"];

/** Which children something is for. */
export interface Reach {
  /** Whether it is for every child, only `children`, or every child but `children`. */
  readonly for: ReachKind;
  /** The children ticked, by id. */
  readonly children: readonly number[];
}

/** Every child: what a part of a thing is for unless it says otherwise. */
export const EVERY_CHILD: Reach = { for: "all", children: [] };

/** Tells whether something is for a child; without a reach, it is for every child. */
export function reaches(reach: Reach | undefined, child: number): boolean {
  if (reach === undefined || reach.for === "all") return true;
  return reach.children.includes(child) === (reach.for === "only");
}

/** A thing held in another, by its name, for the children it is for. */
export interface ThingPart {
  /** The name of the thing held. */
  readonly thing: string;
  /** The children it is held for. */
  readonly reach: Reach;
}

/** A thing, defined once by its name. */
export interface Thing {
  /** The thing's name, unique ignoring case. */
  readonly name: string;
  /** Its mdi icon, where one is set. */
  readonly icon: string | undefined;
  /** What it says, shown with it. */
  readonly text: string | undefined;
  /** The things it holds. */
  readonly contents: readonly ThingPart[];
}

/** Returns the key a thing is known by: its name ignoring case and spaces around it. */
export function thingKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Returns the things with every part left out that names its own thing, or a thing that holds
 * its own thing, however deep: a cycle of things is ignored.
 */
export function withoutCycles(things: readonly Thing[]): Thing[] {
  const byKey = new Map(things.map((thing) => [thingKey(thing.name), thing]));
  const holds = (start: string, target: string): boolean => {
    const seen = new Set<string>();
    const queue = [start];
    for (let key = queue.pop(); key !== undefined; key = queue.pop()) {
      if (key === target) return true;
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push(...(byKey.get(key)?.contents ?? []).map((part) => thingKey(part.thing)));
    }
    return false;
  };
  return things.map((thing) => {
    const own = thingKey(thing.name);
    const contents = thing.contents.filter((part) => !holds(thingKey(part.thing), own));
    return contents.length === thing.contents.length ? thing : { ...thing, contents };
  });
}

/** The things and their icons, to look up by name. */
export interface ThingBook {
  /** Each configured icon by its thing's key: the thing's own, else the one set for its name. */
  readonly icons: Readonly<Record<string, string>>;
  /** The things by key. */
  readonly things: ReadonlyMap<string, Thing>;
}

/**
 * Returns the book of `things`, their icons over `packIcons`, which are icons by the key of a
 * thing's name.
 */
export function thingBook(
  things: readonly Thing[],
  packIcons: Readonly<Record<string, string>>,
): ThingBook {
  const icons: Record<string, string> = { ...packIcons };
  for (const thing of things)
    if (thing.icon !== undefined) icons[thingKey(thing.name)] = thing.icon;
  return { icons, things: new Map(things.map((thing) => [thingKey(thing.name), thing])) };
}

/** What a thing's window shows for a child. */
export interface ThingDetail {
  /** The thing's name, as defined. */
  readonly name: string;
  /** What it says. */
  readonly text: string | undefined;
  /** The names of the things it holds for the child, each once, one level deep. */
  readonly contents: readonly string[];
}

/**
 * Returns what a thing holds for a child, and what it says; undefined for a thing that has
 * neither for the child, or is not defined.
 */
export function thingDetail(book: ThingBook, name: string, child: number): ThingDetail | undefined {
  const thing = book.things.get(thingKey(name));
  if (thing === undefined) return undefined;
  const named = new Map<string, string>();
  for (const part of thing.contents) {
    const key = thingKey(part.thing);
    if (!reaches(part.reach, child) || named.has(key)) continue;
    named.set(key, book.things.get(key)?.name ?? part.thing.trim());
  }
  const contents = [...named.values()];
  if (contents.length === 0 && thing.text === undefined) return undefined;
  return { name: thing.name, text: thing.text, contents };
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

/** Returns a thing to bring's icon: the configured one, else by a word in it, else a bag. */
export function packIcon(item: string, configured: Readonly<Record<string, string>>): string {
  const lower = thingKey(item);
  return (
    configured[lower] ??
    PACK_ICONS.find(([words]) => words.test(lower))?.[1] ??
    "mdi:bag-personal-outline"
  );
}
