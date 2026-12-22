import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { IDLE_RESET_MS } from "../../src/model/focus.ts";
import { pdfLibrary } from "../../src/ui/pdf-library.ts";
import { present } from "../fake-hass.ts";
import { attachedOf, fileAt, MESSAGE_THREADS, POSTS, THREAD_MESSAGES } from "../fixtures/family.ts";
import { all, mount, unmountAll, type Card } from "../fixtures/mount.ts";
import { fakePdf } from "../fixtures/pdf.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { find, root, settled, tap, texts } from "./family-helpers.ts";

vi.mock("../../src/ui/pdf-library.ts", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  pdfLibrary: vi.fn(),
}));

const READING: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: ["day", "messages"],
  allowed: ["read_messages"],
}));

const fileOf = (fields: Record<string, unknown>): Record<string, unknown> => {
  const { kind, ...rest } = attachedOf(fields);
  return { media: kind === "media", ...rest };
};

const ATTACHED = [
  { name: "Luciaoptog", format: "picture", file: fileAt("a1"), preview: "/small/1" },
  { name: "Tilmelding.pdf", format: "pdf", file: fileAt("a2") },
  { name: "Sang.mov", format: "video", file: fileAt("a3"), preview: "/small/3" },
  { name: "Tegning.png", format: "picture", file: fileAt("a4") },
  { name: "Kor.mp3", format: "sound", file: fileAt("a5") },
  { name: "Film.mp4", format: "video", file: fileAt("a6") },
  { name: "Plan.docx", format: "file", file: fileAt("a7") },
];

const NEWS_WITH = {
  posts: POSTS.posts.map((post, index) =>
    index === 0 ? { ...post, attachments: ATTACHED.map(fileOf) } : post,
  ),
};
const POST = '[data-detail="post|9001"]';
const THUMB = "dialog .attached-media .gallery-thumb";

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
  });
  window.localStorage.clear();
  reloadSelection();
  history.replaceState(null, "", "/aula/news");
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe(): void {
        return undefined;
      }
      disconnect(): void {
        return undefined;
      }
    },
  );
});

afterEach(() => {
  unmountAll();
  forget();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function news(): Promise<Card> {
  const { card } = await mount("aula-connect-news-card", "thu-1000", {
    commands: { "aula_connect/post/subscribe": () => NEWS_WITH },
  });
  await settled(card);
  return card;
}

async function openPost(): Promise<Card> {
  const card = await news();
  await tap(card, POST);
  return card;
}

const media = (card: Card, attribute: string): string | null | undefined =>
  root(card).querySelector("dialog .viewer-media")?.getAttribute(attribute);
const viewers = (card: Card): number => all(card, "dialog.viewer").length;

describe("what is attached to a post", () => {
  it("shows its pictures and videos as tiles and its other files as lines, none leaving for the browser", async () => {
    const card = await openPost();
    expect(all(card, THUMB).map((tile) => tile.getAttribute("aria-label"))).toEqual([
      "Billede 1 af 4: Luciaoptog",
      "Video 2 af 4: Sang.mov",
      "Billede 3 af 4: Tegning.png",
      "Video 4 af 4: Film.mp4",
    ]);
    expect(all(card, `${THUMB} img`).map((small) => small.getAttribute("src"))).toEqual([
      "/small/1",
      "/small/3",
      fileAt("a4"),
    ]);
    expect(texts(card, "dialog .news-files li")).toEqual([
      "Tilmelding.pdf",
      "Kor.mp3",
      "Plan.docx",
    ]);
    expect(all(card, 'dialog a[target="_blank"]')).toEqual([]);
    expect(
      all(card, "dialog .news-files a").map((link) => [
        link.getAttribute("href"),
        link.getAttribute("download"),
        link.getAttribute("aria-label"),
      ]),
    ).toEqual([
      [fileAt("a2"), "Tilmelding.pdf", "Hent: Tilmelding.pdf"],
      [fileAt("a5"), "Kor.mp3", "Hent: Kor.mp3"],
      [fileAt("a7"), "Plan.docx", "Hent: Plan.docx"],
    ]);
    expect(all(card, "dialog audio").map((sound) => sound.getAttribute("src"))).toEqual([
      fileAt("a5"),
    ]);
  });

  it("opens a picture over the post, steps through them, saves them, and goes back to the post", async () => {
    const card = await openPost();
    await tap(card, THUMB);
    expect(viewers(card)).toBe(1);
    expect(location.search).toBe("?aula=postfile-9001-a1");
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 1 af 4"]);
    expect(media(card, "src")).toBe(fileAt("a1"));
    expect(media(card, "style")).toContain("/small/1");
    expect(all(card, 'dialog [aria-label="Information"]')).toEqual([]);
    expect(find(card, "dialog .viewer-step.is-previous").disabled).toBe(true);
    await tap(card, "dialog .viewer-step.is-next");
    expect(location.search).toBe("?aula=postfile-9001-a3");
    expect(root(card).querySelector("dialog video")?.getAttribute("src")).toBe(fileAt("a3"));
    expect(root(card).querySelector("dialog video")?.getAttribute("poster")).toBe("/small/3");
    const save = present(root(card).querySelector("dialog.viewer a[download]"));
    expect([save.getAttribute("href"), save.getAttribute("download")]).toEqual([
      fileAt("a3"),
      "Sang.mov",
    ]);
    await tap(card, 'dialog.viewer [aria-label="Tilbage"]');
    expect(viewers(card)).toBe(0);
    expect(all(card, "dialog.detail")).toHaveLength(1);
    expect(location.search).toBe("?aula=post-9001");
  });

  it("follows the browser's back and forward between the post and the picture", async () => {
    const card = await openPost();
    await tap(card, THUMB);
    history.back();
    await settled(card);
    expect(viewers(card)).toBe(0);
    expect(all(card, "dialog.detail")).toHaveLength(1);
    history.forward();
    await settled(card);
    expect(viewers(card)).toBe(1);
    history.go(-2);
    await settled(card);
    expect(all(card, "dialog")).toEqual([]);
  });

  it("gives way to a file of another post, and to a window of another kind", async () => {
    vi.mocked(pdfLibrary).mockResolvedValue(fakePdf().open);
    const card = await openPost();
    const go = async (address: string): Promise<void> => {
      history.pushState(null, "", `/aula/news?aula=${address}`);
      window.dispatchEvent(new PopStateEvent("popstate"));
      await settled(card);
    };
    await go("postfile-9002-a1");
    expect(texts(card, "dialog .viewer-count")).toEqual(["tilmelding.pdf"]);
    await go("event-9001");
    expect(all(card, "dialog")).toEqual([]);
  });

  it("opens from the page's address, and the post alone where it has no such file any more", async () => {
    history.replaceState(null, "", "/aula/news?aula=postfile-9001-a4");
    const card = await news();
    expect(media(card, "src")).toBe(fileAt("a4"));
    unmountAll();
    forget();
    for (const gone of ["zz", "a7"]) {
      history.replaceState(null, "", `/aula/news?aula=postfile-9001-${gone}`);
      const other = await news();
      expect(viewers(other)).toBe(0);
      expect(all(other, "dialog.detail")).toHaveLength(1);
      expect(location.search).toBe("?aula=post-9001");
      unmountAll();
      forget();
    }
  });

  it("says where a video or a picture cannot be shown here, and still saves it", async () => {
    const card = await openPost();
    await tap(card, THUMB, "");
    present(root(card).querySelector("dialog.viewer img")).dispatchEvent(new Event("error"));
    await settled(card);
    // The small picture stands in for one the browser cannot show, as a phone's own format.
    expect(media(card, "src")).toBe("/small/1");
    await tap(card, "dialog .viewer-step.is-next");
    present(root(card).querySelector("dialog video")).dispatchEvent(new Event("error"));
    await settled(card);
    expect(texts(card, "dialog .viewer-none")).toEqual([
      "Den kan ikke vises her. Hent den i stedet.",
    ]);
    expect(all(card, "dialog.viewer a[download]")).toHaveLength(1);
    await tap(card, "dialog .viewer-step.is-next");
    present(root(card).querySelector("dialog.viewer img")).dispatchEvent(new Event("error"));
    await settled(card);
    expect(texts(card, "dialog .viewer-none")).toHaveLength(1);
  });

  it("stays open while a video or a sound plays, however long, and closes by itself after", async () => {
    const card = await openPost();
    const idle = async (): Promise<void> => {
      await vi.advanceTimersByTimeAsync(IDLE_RESET_MS + 60_000);
      await settled(card);
    };
    const sound = present(root(card).querySelector("dialog audio"));
    sound.dispatchEvent(new Event("play"));
    await settled(card);
    await idle();
    expect(all(card, "dialog.detail")).toHaveLength(1);
    sound.dispatchEvent(new Event("ended"));
    await tap(card, `${THUMB}[aria-label^="Video"]`);
    present(root(card).querySelector("dialog video")).dispatchEvent(new Event("play"));
    await settled(card);
    await idle();
    expect(viewers(card)).toBe(1);
    present(root(card).querySelector("dialog video")).dispatchEvent(new Event("pause"));
    await settled(card);
    await idle();
    expect(all(card, "dialog")).toEqual([]);
  });

  it("opens a PDF over the post, zooms it, saves it, and lets go of it", async () => {
    const pdf = fakePdf();
    let read: (open: typeof pdf.open) => void = () => undefined;
    vi.mocked(pdfLibrary).mockReturnValue(
      new Promise((resolve) => {
        read = resolve;
      }),
    );
    const card = await openPost();
    await tap(card, "dialog .attached-open");
    expect(all(card, "dialog .viewer-spinner")).toHaveLength(1);
    expect(texts(card, 'dialog.viewer [role="status"]')).toEqual(["Henter dokumentet …"]);
    read(pdf.open);
    await settled(card);
    await settled(card);
    expect(pdf.opened).toEqual([fileAt("a2")]);
    expect(location.search).toBe("?aula=postfile-9001-a2");
    expect(texts(card, "dialog .viewer-count")).toEqual(["Tilmelding.pdf"]);
    expect(all(card, "dialog .pdf-page")).toHaveLength(2);
    expect(find(card, 'dialog [aria-label="Zoom ud"]').disabled).toBe(true);
    await tap(card, 'dialog [aria-label="Zoom ind"]');
    expect(find(card, 'dialog [aria-label="Zoom ud"]').disabled).toBe(false);
    await tap(card, 'dialog [aria-label="Zoom ud"]');
    expect(
      present(root(card).querySelector("dialog.viewer a[download]")).getAttribute("href"),
    ).toBe(fileAt("a2"));
    present(root(card).querySelector("dialog.viewer")).dispatchEvent(
      new Event("cancel", { cancelable: true }),
    );
    await settled(card);
    expect(viewers(card)).toBe(0);
    expect(all(card, "dialog.detail")).toHaveLength(1);
    expect(pdf.destroyed).toBe(1);
  });

  it("offers a PDF it cannot show to be saved", async () => {
    vi.mocked(pdfLibrary).mockRejectedValue(new Error("not there"));
    const card = await openPost();
    await tap(card, "dialog .attached-open");
    await settled(card);
    expect(texts(card, "dialog .viewer-none")).toEqual([
      "Den kan ikke vises her. Hent den i stedet.",
    ]);
    expect(all(card, "dialog.viewer a[download]")).toHaveLength(1);
    expect(all(card, 'dialog [aria-label="Zoom ind"]')).toEqual([]);
  });
});

describe("what is attached to a message", () => {
  const [newest, second, ...older] = THREAD_MESSAGES.messages;
  const THREAD = {
    ...THREAD_MESSAGES,
    messages: [
      { ...newest, attachments: [attachedOf(present(ATTACHED[0]))] },
      {
        ...second,
        attachments: [attachedOf(present(ATTACHED[3])), attachedOf(present(ATTACHED[2]))],
      },
      ...older,
    ],
  };

  async function messages(): Promise<Card> {
    const { card } = await mount("aula-connect-messages-card", "thu-1000", {
      children: READING,
      commands: {
        "aula_connect/thread/subscribe": () => MESSAGE_THREADS,
        "aula_connect/thread/get": () => THREAD,
      },
    });
    await settled(card);
    return card;
  }

  it("opens over the thread, among what is attached to the same message", async () => {
    history.replaceState(null, "", "/aula/messages");
    const card = await messages();
    await tap(card, '[data-detail="thread|601"]');
    await tap(card, '[aria-label="Billede 1 af 2: Tegning.png"]');
    expect(texts(card, "dialog .viewer-count")).toEqual(["Billede 1 af 2"]);
    expect(location.search).toBe("?aula=threadfile-601-a4");
    history.back();
    await settled(card);
    expect(viewers(card)).toBe(0);
    expect(all(card, "dialog.detail")).toHaveLength(1);
  });

  it("follows no address of a file while the messages have not come", async () => {
    history.replaceState(null, "", "/aula/messages");
    const { card } = await mount("aula-connect-messages-card", "thu-1000", {
      children: READING,
      commands: {
        "aula_connect/thread/subscribe": () => MESSAGE_THREADS,
        "aula_connect/thread/get": () => new Promise(() => undefined),
      },
    });
    await settled(card);
    await tap(card, '[data-detail="thread|601"]');
    history.pushState(null, "", "/aula/messages?aula=threadfile-601-a3");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await settled(card);
    expect(viewers(card)).toBe(0);
  });

  it("opens from the page's address once the messages have come, or the thread alone", async () => {
    for (const thread of ["601", "999"]) {
      history.replaceState(null, "", `/aula/messages?aula=threadfile-${thread}-a3`);
      const card = await messages();
      await settled(card);
      expect(root(card).querySelector("dialog video")?.getAttribute("src")).toBe(fileAt("a3"));
      unmountAll();
      forget();
    }
    history.replaceState(null, "", "/aula/messages?aula=threadfile-601-zz");
    const card = await messages();
    await settled(card);
    expect(viewers(card)).toBe(0);
    expect(location.search).toBe("?aula=thread-601");
  });
});
