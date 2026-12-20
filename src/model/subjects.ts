/**
 * Subject names. Aula's lessons often carry an abbreviation ("IDR"), the week plan's notes a full
 * name ("Idræt"): one namer writes the abbreviations out, and both are one subject by the key
 * Aula Connect gives it. Subject names are the school's and are never translated.
 *
 * @packageDocumentation
 */

/** How a lesson at the time of another goes into it: where they overlap, at the same time, or never. */
export type MergeMode = "overlap" | "equal" | "never";

/** What the configuration gives a lesson title as Aula has it: a name, a colour, how it merges. */
export interface SubjectName {
  /** The lesson's title in Aula, such as "UUV". */
  readonly aula: string;
  /** The name to show, such as "Bevægelse"; the title itself turns writing it out off. */
  readonly name?: string | undefined;
  /** The subject's colour, for every title of the subject; null for none, over the built-in one. */
  readonly color?: string | null | undefined;
  /** How the subject's lessons go into another lesson at their time. */
  readonly merge?: MergeMode | undefined;
}

/**
 * Danish school subjects shown, by the key Aula Connect gives each subject: its name, then the
 * abbreviations and other names Aula uses for it, split by ",", the subjects by ";".
 */
export const DANISH_SUBJECTS =
  "dansk:Dansk,DAN,DA,DSK;matematik:Matematik,MAT,MA;engelsk:Engelsk,ENG,EN;tysk:Tysk,TYS,TY;fransk:Fransk,FRA,FR;spansk:Spansk,SPA;idræt:Idræt,IDR,ID;svømning:Svømning,SVØ;naturteknologi:Natur/teknologi,N/T,NT,NAT,Natur og teknologi;historie:Historie,HIS,HI;kristendomskundskab:Kristendomskundskab,KRI,KR,Kristendom;samfundsfag:Samfundsfag,SAM;geografi:Geografi,GEO,GE;biologi:Biologi,BIO;fysikkemi:Fysik/kemi,FYS,FK,Fysik-kemi;musik:Musik,MUS,MU;billedkunst:Billedkunst,BIL,BK;madkundskab:Madkundskab,MAD,MK,Hjemkundskab;håndværkogdesign:Håndværk og design,HÅN,HD,H&D,HDÅ;klassenstid:Klassens tid,KLT,KT,KLA;understøttendeundervisning:Understøttende undervisning,UUV,UU;valgfag:Valgfag,VAL;børnehaveklasse:Børnehaveklasse,BHK;lektiecafé:Lektiecafé,LEK;teknologiforståelse:Teknologiforståelse,TEK;2lærere:2 lærere,2Lær";

// A class marker standing alone at the start or end of a title: "3.B", "3b", "0A", "(6.A)".
const CLASS_MARKER = /^\(?\d{1,2}\.?\s?[a-zæøå]\)?\s+|\s+\(?\d{1,2}\.?\s?[a-zæøå]\)?$/iu;

// A title as written, without a class marker standing alone at its start or end.
function plainTitle(raw: string): string {
  return raw.trim().replace(CLASS_MARKER, "");
}

// A title as it is looked up among the names written: its words, case-folded.
function folded(raw: string): string {
  return plainTitle(raw).toLocaleLowerCase("da");
}

/** A subject as shown, and the key it is matched by. */
export interface SubjectLabel {
  /** The name to show. */
  readonly name: string;
  /** The text as Aula or the week plan has it. */
  readonly raw: string;
  /** The key of `name`: the same for every name of one subject. */
  readonly key: string;
  /** A short name, where the name has no room: Aula's own abbreviation or the built-in one. */
  readonly short: string;
  /** The subject's colour: the configured one, else the built-in one. */
  readonly color: string | undefined;
  /** How its lessons go into another lesson at their time: a second teacher's where they overlap. */
  readonly merge: MergeMode;
}

/**
 * Returns a subject's label from the text Aula or the week plan has for it, the key Aula Connect
 * gives its subject, and whether it is a second teacher in another lesson.
 */
export type SubjectNamer = (raw: string, key?: string | null, support?: boolean) => SubjectLabel;

const ROWS = DANISH_SUBJECTS.split(";").map((row) => {
  const [key = "", names = ""] = row.split(":");
  return { key, names: names.split(",") };
});

// The subjects' colours, in their order: a second teacher has none, as it goes into a lesson.
const COLORS =
  "e57373 64b5f6 81c784 ffd54f 9fa8da ff8a65 4db6ac 4dd0e1 aed581 ffb74d a1887f 90a4ae 4fc3f7 66bb6a 9575cd ba68c8 f06292 dce775 bcaaa4 ce93d8 b0bec5 80cbc4 ffcc80 fff176 5c6bc0".split(
    " ",
  );

const COLOR = new Map(
  ROWS.flatMap(({ key }, index) => {
    const color = COLORS[index];
    return color ? [[key, `#${color}`] as const] : [];
  }),
);

// Each built-in subject's name, by its key.
const NAME = new Map(ROWS.map(({ key, names: [name = key] }) => [key, name] as const));

// Each built-in subject's first abbreviation, by its key.
const ABBREVIATION = new Map(
  ROWS.map(({ key, names: [name = key, first = name] }) => [key, first] as const),
);

// The key of a built-in subject, by each name written for it, case-folded.
const WRITTEN = new Map(
  ROWS.flatMap(({ key, names }) => names.map((name) => [folded(name), key] as const)),
);

/**
 * Returns a namer: the configured names first, then the built-in Danish ones unless `expand` is
 * false, else the text without a class marker standing alone at its start or end. Only whole
 * titles are named. A subject keeps the key Aula Connect gives it either way, so that "IDR" and
 * "Idræt" are one subject whether written out or not; where none is given, the built-in name
 * written gives it, else the title itself.
 */
export function subjectNamer(overrides: readonly SubjectName[], expand = true): SubjectNamer {
  // A configured row names a built-in subject by any of its names, else the title written.
  const rowKey = (aula: string): string => WRITTEN.get(folded(aula)) ?? folded(aula);
  const configured = new Map(
    overrides.flatMap((item) => (item.name ? [[folded(item.aula), item.name.trim()]] : [])),
  );
  // A colour or a way to merge is the subject's, whichever of its titles it was given for; a
  // later row gives only what it says.
  const bySubject = new Map<string, Pick<SubjectName, "color" | "merge">>();
  for (const item of overrides) {
    const key = rowKey(item.aula);
    const before = bySubject.get(key);
    bySubject.set(key, {
      color: item.color === undefined ? before?.color : item.color,
      merge: item.merge ?? before?.merge,
    });
  }
  const named = new Map<string, SubjectLabel>();
  return (raw, given = null, support = false) => {
    const cached = `${raw}\u0000${given ?? ""}\u0000${String(support)}`;
    let label = named.get(cached);
    if (!label) {
      const plain = plainTitle(raw);
      const key = given ?? WRITTEN.get(folded(raw)) ?? folded(raw);
      const own = configured.get(folded(raw));
      // The class is the child's own, so its marker says nothing; Aula's title stays the tooltip.
      const full = own ?? NAME.get(key) ?? plain;
      const name = expand ? full : (own ?? plain);
      const set = bySubject.get(key) ?? bySubject.get(folded(raw));
      label = {
        name,
        raw,
        key,
        short:
          plain !== name && plain.length <= 4 ? plain : (ABBREVIATION.get(key) ?? name.slice(0, 3)),
        color: set?.color === null ? undefined : (set?.color ?? COLOR.get(key)),
        merge: set?.merge ?? (support ? "overlap" : "equal"),
      };
      named.set(cached, label);
    }
    return label;
  };
}
