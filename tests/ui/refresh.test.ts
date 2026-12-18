import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { present, wsError } from "../fake-hass.ts";
import {
  ALBUMS,
  CONTACT_GROUPS,
  CONTACTS,
  EVERY_UNREAD,
  MESSAGE_THREADS,
  POSTS,
  unreadWith,
} from "../fixtures/family.ts";
import { mount, unmountAll } from "../fixtures/mount.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { settled, tap, texts } from "./family-helpers.ts";

const READING_ALL: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: ["day", "unread", "news", "gallery", "messages", "contacts"],
}));

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

const COMMANDS: Commands = {
  "aula_connect/post/subscribe": () => POSTS,
  "aula_connect/album/subscribe": () => ALBUMS,
  "aula_connect/thread/subscribe": () => MESSAGE_THREADS,
  "aula_connect/contact_group/subscribe": () => CONTACT_GROUPS,
  "aula_connect/contact_group/get": () => CONTACTS,
  "aula_connect/unread/subscribe": () => EVERY_UNREAD,
  "aula_connect/refresh": () => ({}),
};

function asked(calls: readonly (readonly unknown[])[], type: string): Record<string, unknown>[] {
  return calls
    .map(([message]) => message as Record<string, unknown>)
    .filter((message) => message.type === `aula_connect/${type}`);
}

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

const CARDS = [
  { tag: "aula-connect-news-card", feed: "post", list: "post", none: { posts: [] } },
  { tag: "aula-connect-gallery-card", feed: "album", list: "album", none: { albums: [] } },
  {
    tag: "aula-connect-messages-card",
    feed: "thread",
    list: "thread",
    none: { threads: [], more: false },
  },
  {
    tag: "aula-connect-contacts-card",
    feed: "contact_group",
    list: "contact_group",
    none: { contact_groups: [] },
  },
  {
    tag: "aula-connect-notifications-card",
    feed: "notification",
    list: "unread",
    none: unreadWith({}),
  },
] as const;

describe("what Aula Connect keeps of an entry", () => {
  it.each(CARDS)(
    "$tag subscribes to it, shows each change, and lets it go once off the page",
    async ({ tag, list, none }) => {
      const { card, hass } = await mount(tag, "thu-1000", {
        children: READING_ALL,
        commands: COMMANDS,
      });
      const subscription = hass.connection.last(`aula_connect/${list}/subscribe`);
      expect(subscription.message).toEqual({
        type: `aula_connect/${list}/subscribe`,
        entry_id: "entry-a",
      });
      expect(subscription.options).toEqual({ resubscribe: false });
      const before = present(card.shadowRoot).innerHTML;
      subscription.callback(none);
      await settled(card);
      expect(present(card.shadowRoot).innerHTML).not.toBe(before);
      card.remove();
      expect(subscription.unsubscribe).not.toHaveBeenCalled();
      vi.advanceTimersByTime(5_000);
      await settled(card);
      expect(subscription.unsubscribe).toHaveBeenCalled();
    },
  );

  it.each(CARDS)("$tag reads it again now on a tap of Opdater", async ({ tag, feed, list }) => {
    let answer: () => void = () => undefined;
    const { card, hass } = await mount(tag, "thu-1000", {
      children: READING_ALL,
      commands: {
        ...COMMANDS,
        "aula_connect/refresh": () =>
          new Promise<object>((resolve) => {
            answer = () => {
              resolve({});
            };
          }),
      },
    });
    await tap(card, ".refresh-button", "Opdater");
    expect(asked(hass.callWS.mock.calls, "refresh")).toEqual([
      { type: "aula_connect/refresh", entry_id: "entry-a", kind: feed },
    ]);
    expect(texts(card, ".refresh-button")).toEqual(["Opdaterer…"]);
    answer();
    await settled(card);
    expect(texts(card, ".refresh-button")).toEqual(["Opdater"]);
    expect(
      hass.connection.subscriptions.filter(
        ({ message }) => message.type === `aula_connect/${list}/subscribe`,
      ),
    ).toHaveLength(1);
  });

  it.each(CARDS)(
    "$tag subscribes again on a tap of Opdater where it was refused with an error",
    async ({ tag, list }) => {
      let down = true;
      const { card } = await mount(tag, "thu-1000", {
        children: READING_ALL,
        commands: {
          ...COMMANDS,
          [`aula_connect/${list}/subscribe`]: (message) => {
            if (down) throw wsError("home_assistant_error", "Aula could not be reached");
            return COMMANDS[`aula_connect/${list}/subscribe`]?.(message);
          },
        },
      });
      expect(texts(card, ".alert")).toHaveLength(1);
      down = false;
      await tap(card, ".refresh-button", "Opdater");
      await settled(card);
      expect(texts(card, ".alert")).toEqual([]);
    },
  );

  it("asks a group's guardians again on Opdater, and not when the groups come anew", async () => {
    const { card, hass } = await mount("aula-connect-contacts-card", "thu-1000", {
      children: READING_ALL,
      commands: COMMANDS,
    });
    expect(asked(hass.callWS.mock.calls, "contact_group/get")).toHaveLength(1);
    await tap(card, ".refresh-button", "Opdater");
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "contact_group/get")).toHaveLength(2);
    hass.connection.last("aula_connect/contact_group/subscribe").callback(CONTACT_GROUPS);
    await settled(card);
    expect(asked(hass.callWS.mock.calls, "contact_group/get")).toHaveLength(2);
  });
});
