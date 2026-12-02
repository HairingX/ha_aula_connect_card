/**
 * Reading the formatting of a post's or a message's HTML that the cards show: paragraphs, line
 * breaks, bold, italic, underline, lists and links, and nothing else.
 *
 * @packageDocumentation
 */

/** A run of text, a line break, or a part of it set bold, italic, underlined or as a link. */
export type Inline =
  | string
  | { readonly kind: "break" }
  | { readonly kind: "strong" | "em" | "u"; readonly children: readonly Inline[] }
  | { readonly kind: "link"; readonly href: string; readonly children: readonly Inline[] };

/** An item of a list: its paragraphs and the lists inside it, in order. */
export interface ListItem {
  readonly blocks: readonly Block[];
}

/** A list, numbered or with bullets, and the number a numbered one starts at. */
export interface RichList {
  readonly kind: "list";
  readonly ordered: boolean;
  readonly start?: number;
  readonly items: readonly ListItem[];
}

/** A paragraph, or a list. */
export type Block = { readonly kind: "paragraph"; readonly text: readonly Inline[] } | RichList;

const BLOCKS = new Set([
  "P",
  "DIV",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "BLOCKQUOTE",
  "PRE",
  "TABLE",
  "THEAD",
  "TBODY",
  "TFOOT",
  "TR",
  "SECTION",
  "ARTICLE",
  "HEADER",
  "FOOTER",
  "ADDRESS",
  "FIGURE",
  "FIGCAPTION",
]);
const LISTS = new Set(["UL", "OL"]);
const BLOCK_SELECTOR = [...BLOCKS, ...LISTS, "LI"].join(", ").toLowerCase();
const HEADINGS = new Set(["H1", "H2", "H3", "H4", "H5", "H6"]);
// What holds no text a reader is meant to see.
const SKIPPED = new Set([
  "SCRIPT",
  "STYLE",
  "TEMPLATE",
  "NOSCRIPT",
  "IFRAME",
  "OBJECT",
  "EMBED",
  "SVG",
  "MATH",
  "HEAD",
  "TITLE",
]);
const STYLES: Readonly<Record<string, "strong" | "em" | "u">> = {
  STRONG: "strong",
  B: "strong",
  EM: "em",
  I: "em",
  U: "u",
  INS: "u",
};
const SAFE_LINKS = new Set(["http:", "https:", "mailto:", "tel:"]);
// Deeper than this, a fragment is read as its text alone, so that no markup can exhaust the stack.
const DEEPEST = 40;

/** How many read fragments are kept: every card renders every text again each minute. */
export const RICH_CACHE_SIZE = 200;

const read = new Map<string, readonly Block[]>();

/**
 * Returns the paragraphs and lists of an HTML fragment, as Aula shows those of a post: a block
 * that holds no other block is a paragraph, a block that holds blocks only wraps them, and two
 * line breaks in a row end a paragraph. Within them only bold, italic, underline, line breaks
 * and links to the web, an email address or a phone number are kept; every other element gives
 * its text alone, and nothing of its attributes. Nothing in the fragment is run or loaded: a
 * document made by `DOMParser` has no browsing context.
 */
export function richText(html: string): readonly Block[] {
  let blocks = read.get(html);
  if (blocks === undefined) {
    if (read.size >= RICH_CACHE_SIZE) read.clear();
    blocks = parse(html);
    read.set(html, blocks);
  }
  return blocks;
}

function parse(html: string): readonly Block[] {
  if (!/[<&]/.test(html)) return plain(html);
  const body = new DOMParser().parseFromString(html, "text/html").body;
  const blocks: Block[] = [];
  readBlocks(body.childNodes, blocks, 0);
  return blocks;
}

function plain(text: string): readonly Block[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n/)
    .map((paragraph): Block => ({
      kind: "paragraph",
      text: paragraph
        .trim()
        .split("\n")
        .flatMap((line, index): Inline[] => (index === 0 ? [line] : [BREAK, line])),
    }))
    .filter((block) => block.kind === "paragraph" && seen(block.text));
}

const BREAK: Inline = { kind: "break" };

// Adds `items` to `target` one by one: a fragment may hold more than a call takes arguments.
function append<T>(target: T[], items: readonly T[]): void {
  for (const item of items) target.push(item);
}

// Whether an element holds a paragraph or a list of its own, as a <span> or <b> around them may.
function holdsBlocks(element: Element): boolean {
  return element.querySelector(BLOCK_SELECTOR) !== null;
}

// Reads `nodes` into `blocks`, a paragraph for each run of text between blocks.
function readBlocks(nodes: Iterable<Node>, blocks: Block[], depth: number): void {
  let run: Inline[] = [];
  const end = (): void => {
    const text = trimmed(run);
    if (seen(text)) blocks.push({ kind: "paragraph", text });
    run = [];
  };
  for (const node of nodes) {
    if (!(node instanceof Element)) {
      append(run, inline(node, depth));
      continue;
    }
    const tag = node.tagName.toUpperCase();
    if (SKIPPED.has(tag)) continue;
    if (tag === "BR") {
      // Two line breaks in a row, with nothing but space between, end a paragraph.
      if (lastBreak(run)) {
        run.pop();
        end();
      } else run.push(BREAK);
    } else if (depth >= DEEPEST) {
      append(run, [" ", node.textContent.replace(/\s+/g, " "), " "]);
    } else if (LISTS.has(tag)) {
      end();
      blocks.push(list(node, depth));
    } else if (BLOCKS.has(tag) || tag === "LI" || holdsBlocks(node)) {
      end();
      const inner: Block[] = [];
      readBlocks(node.childNodes, inner, depth + 1);
      append(blocks, wrapped(node, tag, inner));
    } else append(run, inline(node, depth));
  }
  end();
}

// The paragraphs of a heading are bold, as are those of a bold element around them, and those
// of a link around them lead where it does.
function wrapped(element: Element, tag: string, inner: readonly Block[]): Block[] {
  const wrap = (text: readonly Inline[]): readonly Inline[] => {
    const style = HEADINGS.has(tag) ? "strong" : STYLES[tag];
    if (style) return [{ kind: style, children: text }];
    const href = tag === "A" ? safeLink(element.getAttribute("href")) : undefined;
    return href === undefined ? text : [{ kind: "link", href, children: text }];
  };
  return inner.map((block) =>
    block.kind === "paragraph" ? { kind: "paragraph", text: wrap(block.text) } : block,
  );
}

// A list's items; what a list holds besides them, as a list nested in it directly, which mail
// programs write, belongs to the item before it.
function list(element: Element, depth: number): RichList {
  const items: { blocks: Block[] }[] = [];
  let loose: Node[] = [];
  const settle = (): void => {
    const blocks: Block[] = [];
    readBlocks(loose, blocks, depth + 1);
    loose = [];
    if (blocks.length === 0) return;
    const last = items.at(-1);
    if (last) append(last.blocks, blocks);
    else items.push({ blocks });
  };
  for (const child of element.childNodes) {
    if (child instanceof Element && child.tagName.toUpperCase() === "LI") {
      settle();
      const blocks: Block[] = [];
      readBlocks(child.childNodes, blocks, depth + 1);
      items.push({ blocks });
    } else loose.push(child);
  }
  settle();
  const ordered = element.tagName.toUpperCase() === "OL";
  const start = Number.parseInt(element.getAttribute("start") ?? "", 10);
  return {
    kind: "list",
    ordered,
    ...(ordered && Number.isFinite(start) ? { start } : {}),
    items,
  };
}

function inline(node: Node, depth: number): Inline[] {
  if (node instanceof Text) return [node.data.replace(/\s+/g, " ")];
  if (!(node instanceof Element)) return [];
  const tag = node.tagName.toUpperCase();
  if (SKIPPED.has(tag)) return [];
  if (tag === "BR") return [BREAK];
  if (depth >= DEEPEST) return [node.textContent.replace(/\s+/g, " ")];
  const children: Inline[] = [];
  for (const child of node.childNodes) append(children, inline(child, depth + 1));
  const style = STYLES[tag];
  if (style) return [{ kind: style, children }];
  if (tag === "A") {
    const href = safeLink(node.getAttribute("href"));
    return href === undefined ? children : [{ kind: "link", href, children }];
  }
  // A cell of a table is set apart from the next by a space.
  if (tag === "TD" || tag === "TH") return [" ", children, " "].flat();
  return children;
}

/** Returns `href` where it leads to the web, an email address or a phone number; else undefined. */
export function safeLink(href: string | null): string | undefined {
  if (href === null) return undefined;
  try {
    const url = new URL(href.trim());
    return SAFE_LINKS.has(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function lastBreak(run: readonly Inline[]): boolean {
  const last = run.findLast((item) => typeof item !== "string" || item.trim() !== "");
  return last !== undefined && typeof last !== "string" && last.kind === "break";
}

// Line breaks at the ends of a paragraph show nothing.
function trimmed(run: readonly Inline[]): Inline[] {
  const kept = [...run];
  const blank = (item: Inline | undefined): boolean =>
    item !== undefined && (typeof item === "string" ? item.trim() === "" : item.kind === "break");
  while (blank(kept[0])) kept.shift();
  while (blank(kept[kept.length - 1])) kept.pop();
  return kept;
}

function seen(run: readonly Inline[]): boolean {
  return run.some((item) =>
    typeof item === "string" ? item.trim() !== "" : item.kind !== "break" && seen(item.children),
  );
}
