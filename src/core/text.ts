/**
 * Turning the week plan's HTML into plain text, and names into initials.
 *
 * @packageDocumentation
 */

const BLOCKS = "p, div, li, tr, h1, h2, h3, h4, h5, h6, blockquote, pre, ul, ol, table";

/** The elements whose text no reader is meant to see, though `textContent` gives it. */
export const HIDDEN_ELEMENTS: readonly string[] = [
  "script",
  "style",
  "template",
  "noscript",
  "iframe",
  "object",
  "embed",
  "svg",
  "math",
  "head",
  "title",
];

const HIDDEN = HIDDEN_ELEMENTS.join(", ");

// Blocks shown as one paragraph whatever they hold.
const WHOLE = "ul, ol, table, pre, blockquote";

/** How many converted texts are kept: every card renders every note again each minute. */
export const TEXT_CACHE_SIZE = 500;

const converted = new Map<string, string>();
const paragraphed = new Map<string, string>();

/**
 * Returns the text of an HTML fragment, with a line break where its blocks and `<br>`s were and
 * list items marked with a bullet; the text of its styles, scripts and the like is left out.
 * Nothing in the fragment is run or loaded: a document made by `DOMParser` has no browsing
 * context.
 */
export function htmlToText(html: string): string {
  let text = converted.get(html);
  if (text === undefined) {
    if (converted.size >= TEXT_CACHE_SIZE) converted.clear();
    text = convert(html);
    converted.set(html, text);
  }
  return text;
}

/**
 * Returns the text of an HTML fragment as `htmlToText` does, but with an empty line between its
 * paragraphs, as Aula shows those of a post: the blocks that hold no other block, a list, a
 * table or a quote whole, and the text between two line breaks in a row.
 */
export function htmlToParagraphs(html: string): string {
  let text = paragraphed.get(html);
  if (text === undefined) {
    if (paragraphed.size >= TEXT_CACHE_SIZE) paragraphed.clear();
    text = convert(html, true);
    paragraphed.set(html, text);
  }
  return text;
}

// Marks where a paragraph ends, apart from a line break inside one.
const PARAGRAPH = "\u2029";

// Marks a <br>, as two in a row make an empty line, and a line break in the markup does not.
const BREAK = "\u2028";

const ENDS = new RegExp(`${PARAGRAPH}|${BREAK}\\s*${BREAK}`);

function convert(html: string, paragraphs = false): string {
  if (!/[<&]/.test(html)) {
    return paragraphs ? joined(html.split(/\n[ \t]*\n/)) : tidy(html);
  }
  const body = new DOMParser().parseFromString(html, "text/html").body;
  for (const hidden of body.querySelectorAll(HIDDEN)) hidden.remove();
  for (const br of body.querySelectorAll("br")) br.replaceWith(BREAK);
  for (const li of body.querySelectorAll("li")) li.prepend("• ");
  for (const block of body.querySelectorAll(BLOCKS)) {
    const gap = paragraphs && paragraph(block) ? PARAGRAPH : "\n";
    block.before(gap);
    block.after(gap);
  }
  const text = body.textContent;
  return paragraphs ? joined(text.split(ENDS)) : tidy(text);
}

// A block that holds blocks only wraps paragraphs, as Aula's editor wraps a whole post in one.
function paragraph(block: Element): boolean {
  if (block.parentElement?.closest(WHOLE)) return false;
  return block.matches(WHOLE) || block.querySelector(BLOCKS) === null;
}

function joined(paragraphs: readonly string[]): string {
  return paragraphs
    .map(tidy)
    .filter((text) => text !== "")
    .join("\n\n");
}

function tidy(text: string): string {
  return text
    .replaceAll(BREAK, "\n")
    .replace(/\u00a0/g, " ")
    .split("\n")
    .map((line) => line.replace(/[ \t\r\f\v]+/g, " ").trim())
    .join("\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

const NO_BREAK: Readonly<Record<string, string>> = { " ": "\u00a0", "\u2009": "\u202f" };

/**
 * Returns a text whose dashes and dots between words never begin or end a line: each is joined
 * to the words on both sides, its spaces made no-break ones and a word joiner after it, as a
 * line may break after a dash even before a no-break space.
 */
export function glue(text: string): string {
  return text.replace(
    /([ \u2009]?)([–—·])([ \u2009]?)/g,
    (_match, before: string, mark: string, after: string) =>
      `${NO_BREAK[before] ?? ""}${mark}\u2060${NO_BREAK[after] ?? ""}`,
  );
}

/** Returns the initials of a full name, as schools refer to teachers by them. */
export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
}
