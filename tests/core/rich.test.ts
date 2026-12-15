import { describe, expect, it } from "vitest";

import {
  RICH_CACHE_SIZE,
  richText,
  safeLink,
  type Block,
  type RichList,
} from "../../src/core/rich.ts";

function paragraph(text: string): Block {
  return { kind: "paragraph", text: [text] };
}

function list(ordered: boolean, items: readonly (readonly Block[])[]): RichList {
  return { kind: "list", ordered, items: items.map((blocks) => ({ blocks })) };
}

describe("richText", () => {
  it("keeps bold, italic, underline, line breaks and links within a post's paragraphs", () => {
    const html =
      "<div><div><p><strong>Kære forældre</strong></p><p></p>" +
      '<p>Vi <em>følger</em> <u>op</u>.<br><b>Tak</b> og <i>hej</i>. Læs <a href="https://example.com/brev">brevet</a>.</p>' +
      "</div></div>";
    expect(richText(html)).toEqual([
      { kind: "paragraph", text: [{ kind: "strong", children: ["Kære forældre"] }] },
      {
        kind: "paragraph",
        text: [
          "Vi ",
          { kind: "em", children: ["følger"] },
          " ",
          { kind: "u", children: ["op"] },
          ".",
          { kind: "break" },
          { kind: "strong", children: ["Tak"] },
          " og ",
          { kind: "em", children: ["hej"] },
          ". Læs ",
          { kind: "link", href: "https://example.com/brev", children: ["brevet"] },
          ".",
        ],
      },
    ]);
  });

  it("keeps lists, numbered or not, and an item's paragraphs and lists in order", () => {
    const html =
      "<p>Husk:</p><ul><li>Madpakke<ul><li>Gulerod</li></ul>og drikkedunk</li><li><p>Drikkedunk</p>med vand</li></ul>" +
      '<ol><li>Først</li></ol><p>Pause</p><ol start="2"><li>Så</li></ol>';
    expect(richText(html)).toEqual([
      paragraph("Husk:"),
      list(false, [
        [paragraph("Madpakke"), list(false, [[paragraph("Gulerod")]]), paragraph("og drikkedunk")],
        [paragraph("Drikkedunk"), paragraph("med vand")],
      ]),
      list(true, [[paragraph("Først")]]),
      paragraph("Pause"),
      { ...list(true, [[paragraph("Så")]]), start: 2 },
    ]);
  });

  it("keeps a list nested directly in a list, as mail programs write it, with the item before it", () => {
    expect(richText("<ul><li>a</li><ul><li>inde</li></ul><li>b</li></ul>")).toEqual([
      list(false, [[paragraph("a"), list(false, [[paragraph("inde")]])], [paragraph("b")]]),
    ]);
    expect(richText("<ul>Løs tekst<li>Leg</li><p>Afsnit</p></ul>")).toEqual([
      list(false, [[paragraph("Løs tekst")], [paragraph("Leg"), paragraph("Afsnit")]]),
    ]);
    expect(richText('<ol start="x"><li>a</li></ol><ul start="3"><li>b</li></ul>')).toEqual([
      list(true, [[paragraph("a")]]),
      list(false, [[paragraph("b")]]),
    ]);
  });

  it("keeps paragraphs and lists inside a bold, a link or a span apart, bold and leading where those do", () => {
    expect(
      richText(
        '<span><p>Et</p><p>To</p></span><b><p>Fed</p></b><a href="https://example.com"><p>Link</p></a>' +
          '<a href="javascript:x"><p>Intet</p></a><p><span><ul><li>x</li><li>y</li></ul></span></p>',
      ),
    ).toEqual([
      paragraph("Et"),
      paragraph("To"),
      { kind: "paragraph", text: [{ kind: "strong", children: ["Fed"] }] },
      {
        kind: "paragraph",
        text: [{ kind: "link", href: "https://example.com/", children: ["Link"] }],
      },
      paragraph("Intet"),
      list(false, [[paragraph("x")], [paragraph("y")]]),
    ]);
  });

  it("reads a fragment larger than a call takes arguments", () => {
    const huge = `<p><span>${"a<b></b>".repeat(80000)}</span></p>`;
    expect(richText(huge)).toHaveLength(1);
  });

  it("makes a paragraph of each block holding no other, and of the text between two line breaks", () => {
    expect(
      richText("<div>Kære børn.&nbsp;</div>\n<div>Vi tændte juletræet.</div><p>&nbsp;</p>"),
    ).toEqual([
      { kind: "paragraph", text: ["Kære børn. "] },
      { kind: "paragraph", text: ["Vi tændte juletræet."] },
    ]);
    expect(richText("Hej<br> <br>Vi ses<br>i morgen<br>")).toEqual([
      { kind: "paragraph", text: ["Hej"] },
      { kind: "paragraph", text: ["Vi ses", { kind: "break" }, "i morgen"] },
    ]);
    expect(richText("<h2>Program</h2><p>Kl. 8</p>")).toEqual([
      { kind: "paragraph", text: [{ kind: "strong", children: ["Program"] }] },
      { kind: "paragraph", text: ["Kl. 8"] },
    ]);
    expect(
      richText(
        "<table><tr><td>Man</td><td>Idræt</td></tr><tr><td>Tirs</td><td>Dansk</td></tr></table>",
      ),
    ).toEqual([
      { kind: "paragraph", text: ["Man", " ", " ", "Idræt"] },
      { kind: "paragraph", text: ["Tirs", " ", " ", "Dansk"] },
    ]);
  });

  it("reads a list in a heading, a comment and a break in bold", () => {
    expect(richText("<h3>Plan<ul><li>Leg</li></ul></h3>")).toEqual([
      { kind: "paragraph", text: [{ kind: "strong", children: ["Plan"] }] },
      list(false, [[paragraph("Leg")]]),
    ]);
    expect(richText("<p>A<!-- note -->B <b>fed<br>linje<script>x</script></b></p>")).toEqual([
      {
        kind: "paragraph",
        text: ["A", "B ", { kind: "strong", children: ["fed", { kind: "break" }, "linje"] }],
      },
    ]);
  });

  it("keeps a plain text's paragraphs and lines", () => {
    expect(richText("Hej\r\nmed dig\r\n\r\n\r\nVi ses")).toEqual([
      { kind: "paragraph", text: ["Hej", { kind: "break" }, "med dig"] },
      { kind: "paragraph", text: ["Vi ses"] },
    ]);
    expect(richText("   ")).toEqual([]);
  });

  it("keeps nothing that runs, loads or styles, only the text of what it does not show", () => {
    const html =
      '<p style="color:red" onclick="alert(1)">Se <span class="x">her</span>' +
      '<img src="https://example.com/x.png" onerror="alert(1)"><script>alert(1)</script>' +
      '<style>p{}</style><iframe src="https://example.com"></iframe>' +
      '<a href="javascript:alert(1)">ikke</a> <a href=" data:text/html,x">heller</a> <a>ingen</a> ' +
      '<a href="mailto:skole@example.com">skriv</a> <a href="tel:+4512345678">ring</a></p>';
    expect(richText(html)).toEqual([
      {
        kind: "paragraph",
        text: [
          "Se ",
          "her",
          "ikke",
          " ",
          "heller",
          " ",
          "ingen",
          " ",
          { kind: "link", href: "mailto:skole@example.com", children: ["skriv"] },
          " ",
          { kind: "link", href: "tel:+4512345678", children: ["ring"] },
        ],
      },
    ]);
  });

  it("reads a fragment nested too deep for its markup as its text", () => {
    const deep = `${"<div>".repeat(60)}<b>Dybt</b>${"</div>".repeat(60)}`;
    expect(richText(deep)).toEqual([{ kind: "paragraph", text: ["Dybt"] }]);
    const bold = `<p>${"<b>".repeat(60)}Fed${"</b>".repeat(60)}</p>`;
    expect(JSON.stringify(richText(bold))).toContain('"Fed"');
    const lists = `${"<ul><li>".repeat(60)}Inderst${"</li></ul>".repeat(60)}`;
    expect(JSON.stringify(richText(lists))).toContain("Inderst");
  });

  it("reads each text once while it keeps it", () => {
    expect(richText("<p>Igen</p>")).toBe(richText("<p>Igen</p>"));
  });

  it("keeps reading once it has read more texts than it keeps", () => {
    for (let n = 0; n <= RICH_CACHE_SIZE; n += 1) richText(`<p>${String(n)}</p>`);
    expect(richText("<p>0</p>")).toEqual([{ kind: "paragraph", text: ["0"] }]);
  });
});

describe("safeLink", () => {
  it("lets through the web, an email address and a phone number, and nothing else", () => {
    expect(safeLink("https://example.com/a b")).toBe("https://example.com/a%20b");
    expect(safeLink("http://example.com")).toBe("http://example.com/");
    expect(safeLink("javascript:alert(1)")).toBeUndefined();
    expect(safeLink("/relative")).toBeUndefined();
    expect(safeLink(null)).toBeUndefined();
  });
});
