/**
 * The keys Aula Connect gives subjects and things, made as it makes them, for the made-up data.
 *
 * @packageDocumentation
 */

const SUBJECTS =
  "Dansk,DAN,DA,DSK;Matematik,MAT,MA;Engelsk,ENG,EN;Tysk,TYS,TY;Fransk,FRA,FR;Spansk,SPA;Idræt,IDR,ID;Svømning,SVØ;Natur/teknologi,N/T,NT,NAT,Natur og teknologi;Historie,HIS,HI;Kristendomskundskab,KRI,KR,Kristendom;Samfundsfag,SAM;Geografi,GEO,GE;Biologi,BIO;Fysik/kemi,FYS,FK,Fysik-kemi;Musik,MUS,MU;Billedkunst,BIL,BK;Madkundskab,MAD,MK,Hjemkundskab;Håndværk og design,HÅN,HD,H&D,HDÅ;Klassens tid,KLT,KT,KLA;Understøttende undervisning,UUV,UU;Valgfag,VAL;Børnehaveklasse,BHK;Lektiecafé,LEK;Teknologiforståelse,TEK;2 lærere,2Lær";

const CLASS_MARKER = /^\(?\d{1,2}\.?\s?[a-zæøå]\)?\s+|\s+\(?\d{1,2}\.?\s?[a-zæøå]\)?$/iu;

const plain = (title: string): string => title.trim().replace(CLASS_MARKER, "");
const titleKey = (title: string): string =>
  plain(title)
    .toLowerCase()
    .replace(/&/g, "og")
    .replace(/[\s./-]/g, "");

const BUILT_IN = new Map(
  SUBJECTS.split(";").flatMap((row) => {
    const names = row.split(",");
    return names.map((alias) => [titleKey(alias), names[0] ?? alias] as const);
  }),
);

/** Returns the key Aula Connect gives a subject's title: `IDR`, `3.B IDR` and `Idræt` alike. */
export function subjectKeyOf(title: string): string {
  return titleKey(BUILT_IN.get(titleKey(title)) ?? plain(title));
}

/** Returns the key Aula Connect knows a thing by. */
export function thingKeyOf(name: string): string {
  return name.trim().toLowerCase();
}

/** The subject key of a second teacher in another lesson. */
export const SUPPORT_KEY = subjectKeyOf("2 lærere");
