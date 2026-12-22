import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { AulaConnectNewsCard } from "../../src/cards/news-card.ts";
import { postsOf, markPostSeen } from "../../src/core/api.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Post } from "../../src/core/types.ts";
import { newsView } from "../../src/model/news.ts";
import { present, sendingOffContract, wsError } from "../fake-hass.ts";
import { fileAt, POSTS, UNREAD } from "../fixtures/family.ts";
import { all, mount, unmountAll } from "../fixtures/mount.ts";
import { CHILDREN, seeingUnread } from "../fixtures/week.ts";
import { find, settled, tap, texts, windowText } from "./family-helpers.ts";
import { after, checks, outcomes, UNKNOWN } from "./outcome-helpers.ts";

const NEWS = "aula-connect-news-card";
const OVERVIEW = "aula-connect-overview-card";
const IDA = present(CHILDREN[0]);
const OSKAR = present(CHILDREN[1]);
const READ_POSTS = postsOf(POSTS);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
});

afterEach(() => {
  unmountAll();
  forget();
  window.localStorage.clear();
  vi.useRealTimers();
});

describe("the news feed", () => {
  it("lists the posts in Aula's order, the new and the important marked", async () => {
    const today = {
      ...POSTS.posts[2],
      id: 9004,
      title: "Frugt i dag",
      time: "2026-10-29T08:00:00+01:00",
      html: "Æbler\nog pærer",
    };
    const { card } = await mount(NEWS, "thu-1000", {
      commands: {
        "aula_connect/post/subscribe": () => ({ ...POSTS, posts: [today, ...POSTS.posts] }),
      },
    });
    expect(card).toBeInstanceOf(AulaConnectNewsCard);
    expect(texts(card, ".news-when")).toEqual(["I dag", "I går", "Tirsdag", "20. okt."]);
    expect(texts(card, ".news-title")).toEqual([
      "Frugt i dag",
      "Juleklip for hele skolen fredag Ulæst Vigtigt",
      "Kor for 3.-5. klasse Ulæst",
      "Skolefoto torsdag",
    ]);
    expect(texts(card, ".news-excerpt")[0]).toBe("Æbler og pærer");
    expect(texts(card, ".news-excerpt")[1]).toBe(
      "Kære forældre Fredag klipper hele skolen julepynt i 3. og 4. lektion. Husk en saks og gerne lidt glanspapir. Hilsen kontoret",
    );
    expect(all(card, ".news-item.is-unread")).toHaveLength(2);
    expect(texts(card, ".news-list > li")).toContain("Uge 43");
    expect(
      find(card, ".week-break", undefined, HTMLElement).nextElementSibling?.textContent,
    ).toContain("Skolefoto torsdag");
    expect(all(card, ".news-clip")).toHaveLength(1);
    expect(texts(card, ".news-by > span:last-child")).toEqual([
      "Oskar · Karen Lund",
      "Ida og Oskar · Kontoret",
      "Ida · Mette Juhl",
      "Oskar · Karen Lund",
    ]);
    expect(all(card, ".news-item")[2]?.querySelectorAll(".news-faces .face")).toHaveLength(1);
  });

  it("opens a post whole, with when it is important until, its files and its groups", async () => {
    const { card } = await mount(NEWS, "thu-1000", {
      commands: { "aula_connect/post/subscribe": () => POSTS },
    });
    await tap(card, '[data-detail="post|9001"]');
    expect(windowText(card)).toContain("Juleklip for hele skolen fredag");
    expect(windowText(card)).toContain("I går 09.15");
    expect(windowText(card)).toContain("Bakkedal Skole");
    expect(texts(card, "dialog .label")).toEqual(["Ulæst", "Vigtigt til 30. okt."]);
    expect(windowText(card)).toContain("Husk en saks");
    expect(windowText(card)).toContain("Hele skolen");
    expect(windowText(card)).not.toContain("Vedhæftet");
    await tap(card, ".detail-close");
    await tap(card, '[data-detail="post|9002"]');
    expect(windowText(card)).toContain("Vedhæftet tilmelding.pdf");
    expect(
      find(card, "dialog .news-files a", undefined, HTMLAnchorElement).getAttribute("href"),
    ).toBe(fileAt("a1"));
    expect(windowText(card)).not.toContain("Vigtigt");
  });

  it("shows a post with its paragraphs, bold, italic, underline, lists and links, and no other markup", async () => {
    const formatted = {
      ...present(POSTS.posts[0]),
      id: 2,
      html:
        '<div><p><strong>Kære forældre</strong></p><p>Vi <em>tager</em> <u>ud</u>.<br>Se <a href="https://example.com/plan">planen</a>' +
        '<img src="https://example.com/x.png"> <a href="javascript:alert(1)">her</a>.</p>' +
        "<ul><li>Madpakke</li><li>Regntøj<ol><li>Jakke</li></ol></li></ul></div>",
    };
    for (const language of ["da", "en"]) {
      const { card } = await mount(NEWS, "thu-1000", {
        children: [IDA],
        language,
        commands: { "aula_connect/post/subscribe": () => ({ posts: [formatted] }) },
      });
      await tap(card, '[data-detail="post|2"]');
      const text = find(card, "dialog .news-text", undefined, HTMLDivElement);
      expect(text.getAttribute("lang")).toBe(language === "da" ? null : "da");
      expect(all(card, "dialog .news-text > p").map((p) => p.textContent.trim())).toEqual([
        "Kære forældre",
        "Vi tager ud.Se planen her.",
      ]);
      expect(texts(card, "dialog .news-text strong")).toEqual(["Kære forældre"]);
      expect(texts(card, "dialog .news-text em")).toEqual(["tager"]);
      expect(texts(card, "dialog .news-text u")).toEqual(["ud"]);
      expect(all(card, "dialog .news-text br")).toHaveLength(1);
      expect(
        all(card, "dialog .news-text a").map((a) => [
          a.textContent,
          a.getAttribute("href"),
          a.getAttribute("target"),
          a.getAttribute("rel"),
        ]),
      ).toEqual([["planen", "https://example.com/plan", "_blank", "noopener noreferrer"]]);
      expect(all(card, "dialog .news-text img")).toEqual([]);
      expect(texts(card, "dialog .news-text ul > li")).toEqual(["Madpakke", "Regntøj Jakke"]);
      expect(texts(card, "dialog .news-text ol > li")).toEqual(["Jakke"]);
      expect(
        find(card, "dialog .news-text ol", undefined, HTMLOListElement).hasAttribute("start"),
      ).toBe(false);
      unmountAll();
    }
  });

  it("shows a file without a link, and a post without an author or groups", async () => {
    const bare = {
      ...present(POSTS.posts[0]),
      id: 1,
      author: null,
      institution_name: null,
      groups: [],
      important: true,
      important_end: null,
      attachments: [
        ...[
          { name: "billede.jpg", url: null, media: true, format: "picture" },
          { name: "skript", url: "javascript:alert(1)", media: false, format: "file" },
          { name: "data", url: "data:text/html,<p>x</p>", media: false, format: "file" },
        ].map((each) => ({ ...each, thumbnail: null, file: null, preview: null })),
      ],
    };
    const { card } = await mount(NEWS, "thu-1000", {
      children: [IDA],
      commands: { "aula_connect/post/subscribe": () => ({ posts: [bare] }) },
    });
    expect(all(card, ".news-by")).toEqual([]);
    await tap(card, '[data-detail="post|1"]');
    expect(windowText(card)).toContain("Vedhæftet billede.jpg skript data");
    expect(all(card, "dialog .news-files a")).toEqual([]);
    expect(windowText(card)).not.toContain("Delt med");
    expect(texts(card, "dialog .label")).toEqual(["Ulæst", "Vigtigt"]);
  });

  it("reads the news through the first login the user may read it through, and no other", async () => {
    const other = { ...IDA, entry_id: "entry-b" };
    const { card, hass } = await mount(NEWS, "thu-1000", {
      children: [IDA, OSKAR, other],
      commands: { "aula_connect/post/subscribe": () => POSTS },
    });
    expect(texts(card, ".news-title")).toHaveLength(3);
    expect(
      hass.connection.subscriptions
        .map(({ message }) => message)
        .filter((message) => message.type === "aula_connect/post/subscribe")
        .map((message) => message.entry_id),
    ).toEqual(["entry-a"]);
  });

  it("says when there are no posts, while they come, and why they could not be read", async () => {
    const { card: none } = await mount(NEWS, "thu-1000", {
      commands: { "aula_connect/post/subscribe": () => ({ posts: [] }) },
    });
    expect(texts(none, ".empty")).toEqual(["Ingen opslag"]);
    unmountAll();
    const { card: waiting } = await mount(NEWS, "thu-1000", {
      commands: { "aula_connect/post/subscribe": () => undefined },
    });
    expect(all(waiting, ".status")).toHaveLength(1);
    unmountAll();
    const { card: broken } = await mount(NEWS, "thu-1000", {
      commands: {
        "aula_connect/post/subscribe": () => {
          throw wsError("home_assistant_error", "Aula could not be reached");
        },
      },
    });
    await settled(broken);
    expect(all(broken, ".alert")).toHaveLength(1);
    expect(all(broken, ".empty")).toEqual([]);
  });

  it("counts the unread posts on the overview's tile from what is unread, reading no posts", async () => {
    const posts = vi.fn(() => POSTS);
    const { card } = await mount(OVERVIEW, "thu-1000", {
      config: { tabs: false },
      children: seeingUnread(CHILDREN),
      commands: {
        "aula_connect/post/subscribe": posts,
        "aula_connect/unread/subscribe": () => UNREAD,
      },
    });
    expect(texts(card, ".ov-tile")).toContain("2 Nyheder");
    expect(posts).not.toHaveBeenCalled();
  });

  it("shows only the posts for the children shown, and then says no names", async () => {
    const { card } = await mount(NEWS, "thu-1000", {
      config: { children: [OSKAR.child_id] },
      commands: { "aula_connect/post/subscribe": () => POSTS },
    });
    expect(texts(card, ".news-title")).toEqual([
      "Juleklip for hele skolen fredag Ulæst Vigtigt",
      "Skolefoto torsdag",
    ]);
    expect(texts(card, ".news-by > span:last-child")).toEqual(["Kontoret", "Karen Lund"]);
    expect(all(card, ".news-faces")).toEqual([]);
    unmountAll();
  });
});

describe("marking a post read", () => {
  it("tells Aula once, on a tap, through the login the post is unread to", async () => {
    const posts = vi.fn(() => POSTS);
    const seen = vi.fn(() => ({ notifications_deleted: 1 }));
    const { card, hass } = await mount(NEWS, "thu-1000", {
      commands: { "aula_connect/post/subscribe": posts, "aula_connect/post/mark_seen": seen },
    });
    await tap(card, '[data-detail="post|9001"]');
    expect(windowText(card)).not.toContain("Aula får besked");
    expect(seen).not.toHaveBeenCalled();
    await tap(card, "dialog .window-actions .filled-button");
    await settled(card);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(
      hass.callWS.mock.calls.filter(([message]) => message.type === "aula_connect/post/mark_seen"),
    ).toEqual([[{ type: "aula_connect/post/mark_seen", entry_id: IDA.entry_id, post_id: 9001 }]]);
    expect(windowText(card)).toContain("Markeret som læst");
    expect(all(card, "dialog .window-actions .done-action")).toHaveLength(1);
    expect(texts(card, "dialog .label")).toEqual(["Vigtigt til 30. okt."]);
    expect(all(card, "dialog .window-actions .filled-button")).toEqual([]);
  });

  it("offers nothing for a post that is not new, and says where the options turn it off", async () => {
    const { card } = await mount(NEWS, "thu-1000", {
      commands: { "aula_connect/post/subscribe": () => POSTS },
    });
    await tap(card, '[data-detail="post|9003"]');
    expect(windowText(card)).not.toContain("Markér som læst");
    expect(all(card, "dialog .window-note")).toEqual([]);
    unmountAll();
    const { card: off } = await mount(NEWS, "thu-1000", {
      children: [
        { ...IDA, allowed: [] },
        { ...OSKAR, allowed: [] },
      ],
      commands: { "aula_connect/post/subscribe": () => POSTS },
    });
    await tap(off, '[data-detail="post|9001"]');
    expect(windowText(off)).not.toContain("indstillinger");
    expect(all(off, "dialog .filled-button")).toEqual([]);
    unmountAll();
    const { card: pictures } = await mount(NEWS, "thu-1000", {
      children: [
        { ...IDA, allowed: ["gallery_seen"] },
        { ...OSKAR, allowed: ["gallery_seen"] },
      ],
      commands: { "aula_connect/post/subscribe": () => POSTS },
    });
    await tap(pictures, '[data-detail="post|9001"]');
    expect(all(pictures, "dialog .filled-button")).toEqual([]);
  });

  it("says marking Aula did not take was not done, and lets it be tried again", async () => {
    const seen = vi.fn(() => {
      throw wsError("home_assistant_error", "Aula could not be reached");
    });
    const { card } = await mount(NEWS, "thu-1000", {
      commands: { "aula_connect/post/subscribe": () => POSTS, "aula_connect/post/mark_seen": seen },
    });
    await tap(card, '[data-detail="post|9001"]');
    await tap(card, "dialog .window-actions .filled-button");
    await settled(card);
    expect(all(card, "dialog .alert")).toHaveLength(1);
    expect(all(card, "dialog .window-actions .filled-button")).toHaveLength(1);
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("reads how many were marked as a count", async () => {
    await expect(
      markPostSeen(() => Promise.resolve({ notifications_deleted: 2 }), "entry-a", 1),
    ).resolves.toEqual({ marked: 2, afterError: false });
    await expect(markPostSeen(() => Promise.resolve(null), "entry-a", 1)).resolves.toEqual({
      marked: 0,
      afterError: false,
    });
  });
});

describe("reading the posts", () => {
  it("takes a post only with an id and a time, and its fields only with their types", () => {
    sendingOffContract();
    const posts = postsOf({
      posts: [
        {
          id: 1,
          time: "2026-10-29T08:00:00+01:00",
          groups: ["3.B", 7],
          child_ids: [1001, "1002", 1.5],
          attachments: [
            { name: "a.pdf" },
            { url: "x" },
            { name: "b.jpg", url: "u", format: "picture", file: "f", preview: "p" },
          ],
        },
        { id: "2", time: "2026-10-29T08:00:00+01:00" },
        { id: 3 },
      ],
    });
    expect(posts).toEqual([
      {
        id: 1,
        title: "",
        html: "",
        time: "2026-10-29T08:00:00+01:00",
        unread: false,
        important: false,
        important_from: null,
        important_to: null,
        author: null,
        institution: null,
        groups: ["3.B"],
        comments: 0,
        attachments: [
          { name: "a.pdf", kind: "file", format: "unknown", file: null, preview: null, url: null },
          { name: "b.jpg", kind: "file", format: "picture", file: "f", preview: "p", url: "u" },
        ],
        children: [1001],
      },
    ]);
  });

  it("reads the institution a post's author is at from its institution_name", () => {
    const [post] = POSTS.posts;
    expect(postsOf({ posts: [post] })[0]?.institution).toBe("Bakkedal Skole");
    sendingOffContract();
    expect(
      postsOf({ posts: [{ ...post, institution_name: undefined, institution: "Old" }] })[0]
        ?.institution,
    ).toBeNull();
  });

  it("keeps each login's posts in Aula's order, and weaves two logins' together by time", () => {
    const post = present(READ_POSTS[0]);
    const at = (id: number, time: string): Post => ({
      ...post,
      id,
      time,
      children: [IDA.child_id, OSKAR.child_id],
    });
    const view = newsView(
      [
        {
          entry: IDA,
          data: [at(1, "2026-10-20T08:00:00Z"), at(2, "2026-10-28T08:00:00Z")],
          error: undefined,
          loading: false,
        },
        {
          entry: OSKAR,
          data: [at(3, "2026-10-29T08:00:00Z"), at(1, "2026-10-20T08:00:00Z")],
          error: undefined,
          loading: false,
        },
      ],
      "Europe/Copenhagen",
      [IDA, OSKAR],
      "2026-10-29",
    );
    expect(view.items.map((item) => item.post.id)).toEqual([3, 1, 2]);
  });

  it("leaves out a post whose time is no time", () => {
    const post: Post = { ...present(READ_POSTS[0]), time: "soon" };
    expect(
      newsView(
        [{ entry: IDA, data: [post], error: undefined, loading: false }],
        "Europe/Copenhagen",
        [IDA],
        "2026-10-29",
      ).items,
    ).toEqual([]);
  });

  it("takes a post for the children Aula Connect names alone, and shows none it names no child for", () => {
    const post: Post = { ...present(READ_POSTS[2]), children: [OSKAR.child_id] };
    const view = (children: number[]) =>
      newsView(
        [{ entry: IDA, data: [{ ...post, children }], error: undefined, loading: false }],
        "Europe/Copenhagen",
        [IDA, OSKAR],
        "2026-10-29",
      ).items;
    expect(view([OSKAR.child_id])[0]?.children).toEqual([OSKAR]);
    expect(view([])).toEqual([]);
  });

  it("marks a post important only from its first day important to its last, as Aula does", () => {
    const post = present(READ_POSTS[0]);
    const important = (
      today: string,
      from: string | null,
      to: string | null,
    ): boolean | undefined =>
      newsView(
        [
          {
            entry: IDA,
            data: [{ ...post, important_from: from, important_to: to }],
            error: undefined,
            loading: false,
          },
        ],
        "Europe/Copenhagen",
        [IDA],
        today,
      ).items[0]?.important;
    expect(important("2026-10-29", "2026-10-28", "2026-10-30")).toBe(true);
    expect(important("2026-10-31", "2026-10-28", "2026-10-30")).toBe(false);
    expect(important("2026-10-27", "2026-10-28", "2026-10-30")).toBe(false);
    expect(important("2026-10-29", null, null)).toBe(true);
    expect(
      newsView(
        [{ entry: IDA, data: [{ ...post, important: false }], error: undefined, loading: false }],
        "Europe/Copenhagen",
        [IDA],
        "2026-10-29",
      ).items[0]?.important,
    ).toBe(false);
  });
});

describe("marking a post read where Aula answered with an error", () => {
  it("reads it back where it cannot be seen whether it went, and takes it found done as done", async () => {
    const seen = vi.fn(outcomes(["unknown"]));
    const { card, hass } = await mount(NEWS, "thu-1000", {
      commands: {
        "aula_connect/post/subscribe": () => POSTS,
        "aula_connect/post/mark_seen": seen,
        "aula_connect/unsettled/check": checks(["unknown", "done"]),
      },
    });
    await tap(card, '[data-detail="post|9001"]');
    await tap(card, "dialog .window-actions .filled-button", "Markér som læst");
    await settled(card);
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    expect(find(card, "dialog .window-actions .filled-button", "Markér som læst").disabled).toBe(
      true,
    );
    await tap(card, "dialog .check-again button", "Tjek igen");
    expect(texts(card, "dialog .alert")).toEqual([UNKNOWN]);
    await tap(card, "dialog .check-again button", "Tjek igen");
    const check = { type: "aula_connect/unsettled/check", unsettled_id: "u-own" };
    expect(
      hass.callWS.mock.calls
        .map(([message]) => message)
        .filter((message) => message.type === "aula_connect/unsettled/check"),
    ).toEqual([check, check]);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(windowText(card)).toContain("Markeret som læst");
    expect(texts(card, "dialog .after-error")).toEqual([after("opslaget er markeret som set")]);
  });

  it("says a post was marked seen though Aula answered with an error", async () => {
    const { card } = await mount(NEWS, "thu-1000", {
      commands: {
        "aula_connect/post/subscribe": () => POSTS,
        "aula_connect/post/mark_seen": outcomes(["after"], { notifications_deleted: 1 }),
      },
    });
    await tap(card, '[data-detail="post|9001"]');
    await tap(card, "dialog .window-actions .filled-button", "Markér som læst");
    await settled(card);
    expect(windowText(card)).toContain("Markeret som læst");
    expect(texts(card, "dialog .after-error")).toEqual([after("opslaget er markeret som set")]);
  });
});
