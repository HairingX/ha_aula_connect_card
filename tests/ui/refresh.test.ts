import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "../../src/index.ts";
import { forget } from "../../src/core/memory.ts";
import { reloadSelection } from "../../src/core/selection.ts";
import type { Child } from "../../src/core/types.ts";
import { present } from "../fake-hass.ts";
import { ALBUMS, CONTACT_GROUPS, CONTACTS, MESSAGE_THREADS, POSTS } from "../fixtures/family.ts";
import { mount, unmountAll } from "../fixtures/mount.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { settled, tap, texts } from "./family-helpers.ts";

const READING_ALL: Child[] = CHILDREN.map((child) => ({
  ...child,
  reads: ["day", "unread", "news", "gallery", "messages", "contacts"],
}));

type Commands = Record<string, (message: Record<string, unknown>) => unknown>;

const COMMANDS: Commands = {
  "aula_connect/posts": () => POSTS,
  "aula_connect/albums": () => ALBUMS,
  "aula_connect/messages": () => MESSAGE_THREADS,
  "aula_connect/contact_groups": () => CONTACT_GROUPS,
  "aula_connect/contacts": () => CONTACTS,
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
  { tag: "aula-connect-news-card", feed: "posts", list: "posts" },
  { tag: "aula-connect-gallery-card", feed: "albums", list: "albums" },
  { tag: "aula-connect-messages-card", feed: "threads", list: "messages" },
  { tag: "aula-connect-contacts-card", feed: "contacts", list: "contact_groups" },
] as const;

describe("what Aula Connect reads when it is looked at", () => {
  it.each(CARDS)("$tag follows its changes and asks again at each", async ({ tag, feed, list }) => {
    const { card, hass } = await mount(tag, "thu-1000", {
      children: READING_ALL,
      commands: COMMANDS,
    });
    const subscription = present(
      hass.connection.subscriptions.find(
        (item) => item.message.type === "aula_connect/changes/subscribe",
      ),
    );
    expect(subscription.message).toEqual({
      type: "aula_connect/changes/subscribe",
      entry_id: "entry-a",
      kinds: [feed],
    });
    expect(asked(hass.callWS.mock.calls, list)).toHaveLength(1);
    subscription.callback({ changed: feed });
    await settled(card);
    expect(asked(hass.callWS.mock.calls, list)).toHaveLength(2);
    card.remove();
    expect(subscription.unsubscribe).toHaveBeenCalled();
    // Told once more as it goes, the card off the page follows nothing anew.
    subscription.callback({ changed: feed });
    await settled(card);
    expect(
      hass.connection.subscriptions.filter(
        (item) => item.message.type === "aula_connect/changes/subscribe",
      ),
    ).toHaveLength(1);
  });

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
    expect(asked(hass.callWS.mock.calls, list)).toHaveLength(2);
  });
});
