import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { FROM, MARK } from "../../src/ui/address.ts";
import { navigate } from "../../src/ui/navigate.ts";
import {
  ALBUM,
  ALBUMS,
  EVERY_UNREAD,
  notificationItems,
  POSTS,
  todayOf,
} from "../fixtures/family.ts";
import { present } from "../fake-hass.ts";
import { all, mount, unmountAll, type Card } from "../fixtures/mount.ts";
import { CHILDREN, EVERY_CHANGE, seeingUnread } from "../fixtures/week.ts";
import { settled, tap, texts } from "./family-helpers.ts";

const READING: Child[] = seeingUnread(
  CHILDREN.map((child) => ({
    ...child,
    reads: ["day", "news", "gallery"],
    allowed: [...EVERY_CHANGE],
  })),
);

async function mountOn(name: string, config: Record<string, unknown> = {}): Promise<Card> {
  const { card } = await mount(`aula-connect-${name}-card`, "thu-1000", {
    children: READING,
    today: todayOf,
    config,
    commands: {
      "aula_connect/post/subscribe": () => POSTS,
      "aula_connect/album/subscribe": () => ALBUMS,
      "aula_connect/album/get": () => ALBUM,
      "aula_connect/unread/subscribe": () => EVERY_UNREAD,
      "aula_connect/notification/list": notificationItems,
      "aula_connect/vacation_request/list": () => ({ vacation_requests: [] }),
      "aula_connect/vacation/list": () => ({ vacations: [] }),
    },
  });
  await settled(card);
  return card;
}

const page = (): string => `${location.pathname}${location.search}`;
const windows = (card: Card): number => all(card, "dialog").length;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  window.localStorage.clear();
  reloadSelection();
  history.replaceState(null, "", "/aula/aula");
});

afterEach(() => {
  unmountAll();
  forget();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("a window a link opened on another page", () => {
  it("leads back to the page of the link as it closes, and stays until that page is there", async () => {
    navigate("pictures?aula=album-701", "overview");
    const card = await mountOn("gallery");
    expect(windows(card)).toBe(1);
    const goBack = history.back.bind(history);
    const back = vi.spyOn(history, "back").mockImplementation(() => undefined);
    await tap(card, "dialog .detail-close");
    expect(back).toHaveBeenCalledOnce();
    expect(windows(card)).toBe(1);
    goBack();
    await settled(card);
    expect(page()).toBe("/aula/aula");
    expect(windows(card)).toBe(1);
    // Home Assistant takes the page away with its card, whose window is gone when it is back.
    const parent = present(card.parentElement);
    card.remove();
    await vi.advanceTimersByTimeAsync(1000);
    history.pushState(null, "", "/aula/pictures");
    parent.append(card);
    await settled(card);
    expect(windows(card)).toBe(0);
  });

  it("closes where the card is still on the page a while after the page's path changed", async () => {
    navigate("pictures?aula=album-701", "overview");
    const card = await mountOn("gallery");
    history.back();
    await settled(card);
    window.dispatchEvent(new CustomEvent("location-changed"));
    await vi.advanceTimersByTimeAsync(1000);
    await settled(card);
    expect(windows(card)).toBe(0);
  });

  it("is closed by one step back from a picture opened in it, and only then leads back", async () => {
    navigate("pictures?aula=album-701", "overview");
    const card = await mountOn("gallery");
    await tap(card, "dialog .gallery-thumb");
    expect(page()).toContain("/aula/pictures?aula=picture-701-");
    await tap(card, 'dialog .viewer-bar [aria-label="Alle billeder"]');
    expect(page()).toBe("/aula/pictures?aula=album-701");
    expect(windows(card)).toBe(1);
    await tap(card, "dialog .detail-close");
    expect(page()).toBe("/aula/aula");
  });

  it("leads back to Notifications and the area shown there", async () => {
    history.replaceState(null, "", "/aula/notifications?area=pictures");
    const list = await mountOn("notifications");
    await tap(list, "button.notif-item");
    expect(page()).toBe("/aula/pictures?aula=album-701");
    list.remove();
    const card = await mountOn("gallery");
    await tap(card, "dialog .detail-close");
    expect(page()).toBe("/aula/notifications?area=pictures");
  });
});

describe("a page a link led to", () => {
  it("has a way back in the children's bar, named by the page of the link, also under a window", async () => {
    navigate("news", "overview");
    const bar = await mountOn("children");
    expect(texts(bar, ".kids-back")).toEqual(["Overblik"]);
    expect(all(bar, '.kids-back[aria-label="Tilbage til Overblik"]')).toHaveLength(1);
    const card = await mountOn("news");
    await tap(card, '[data-detail="post|9001"]');
    window.dispatchEvent(new CustomEvent("location-changed"));
    await settled(bar);
    expect(texts(bar, ".kids-back")).toEqual(["Overblik"]);
    await tap(card, "dialog .detail-close");
    expect(page()).toBe("/aula/news");
    await tap(bar, ".kids-back");
    expect(page()).toBe("/aula/aula");
  });

  it("has none where the user chose the page's tab, nor where Home Assistant has an arrow", async () => {
    navigate("news", "notifications");
    const bar = await mountOn("children");
    expect(texts(bar, ".kids-back")).toEqual(["Notifikationer"]);
    const subview = await mountOn("children", { tabs: false });
    expect(all(subview, ".kids-back")).toEqual([]);
    history.pushState(null, "", "/aula/news");
    window.dispatchEvent(new CustomEvent("location-changed"));
    await settled(bar);
    expect(all(bar, ".kids-back")).toEqual([]);
    history.replaceState({ [FROM]: "elsewhere" }, "", "/aula/news");
    window.dispatchEvent(new CustomEvent("location-changed"));
    await settled(bar);
    expect(all(bar, ".kids-back")).toEqual([]);
  });

  it("is on the step of the window its link is in, so that one step back is the page without it", async () => {
    history.pushState({ [MARK]: true }, "", "/aula/aula?aula=important-1001");
    const card = await mountOn("overview");
    const steps = history.length;
    await tap(card, "dialog .window-actions .filled-button");
    expect(page()).toBe("/aula/important");
    expect(history.length).toBe(steps);
    history.back();
    await settled(card);
    expect(page()).toBe("/aula/aula");
    expect(windows(card)).toBe(0);
  });
});
