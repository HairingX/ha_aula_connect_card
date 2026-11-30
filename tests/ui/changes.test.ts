import { describe, expect, it, vi } from "vitest";

import { refreshFeed, subscribeChanges } from "../../src/core/api.ts";
import { Changes } from "../../src/ui/changes.ts";
import { FakeConnection, present } from "../fake-hass.ts";

const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("following what Aula Connect reads when it is looked at", () => {
  it("subscribes for the kinds of an entry, and tells each change and the end", async () => {
    const connection = new FakeConnection();
    const changed = vi.fn();
    const ended = vi.fn();
    await subscribeChanges(connection, "entry-a", ["posts"], changed, ended);
    const [subscription] = connection.subscriptions;
    expect(subscription?.message).toEqual({
      type: "aula_connect/changes/subscribe",
      entry_id: "entry-a",
      kinds: ["posts"],
    });
    expect(subscription?.options).toEqual({ resubscribe: false });
    present(subscription).callback({ changed: "posts" });
    present(subscription).callback({ changed: "albums" });
    present(subscription).callback(null);
    present(subscription).callback({ ended: true });
    expect(changed.mock.calls).toEqual([["posts"]]);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it("asks for a kind to be read again now", async () => {
    const callWS = vi.fn(() => Promise.resolve({}));
    await refreshFeed(callWS, "entry-a", "contacts");
    expect(callWS.mock.calls).toEqual([
      [{ type: "aula_connect/refresh", entry_id: "entry-a", kind: "contacts" }],
    ]);
  });

  it("gives the fallback without a connection, and a version that moves with each change with one", async () => {
    const connection = new FakeConnection();
    const changed = vi.fn();
    const changes = new Changes(changed);
    expect(changes.version(undefined, "entry-a", "posts", "q1")).toBe("q1");
    expect(changes.version(connection, "entry-a", "posts", "q1")).toBe("changes|0");
    expect(changes.version(connection, "entry-a", "posts", "q2")).toBe("changes|0");
    expect(connection.subscriptions).toHaveLength(1);
    await settled();
    present(connection.subscriptions[0]).callback({ changed: "posts" });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changes.version(connection, "entry-a", "posts", "q2")).toBe("changes|1");
  });

  it("asks on its own as an older Aula Connect refuses to tell changes", async () => {
    const connection = new FakeConnection();
    connection.refuse = new Error("unknown command");
    const changed = vi.fn();
    const changes = new Changes(changed);
    expect(changes.version(connection, "entry-a", "albums", "q1")).toBe("changes|0");
    await settled();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(changes.version(connection, "entry-a", "albums", "q2")).toBe("q2");
    expect(connection.subscriptions).toHaveLength(0);
  });

  it("follows anew once the entry is reloaded, and stops when closed", async () => {
    const connection = new FakeConnection();
    const changes = new Changes(vi.fn());
    changes.version(connection, "entry-a", "threads", "q1");
    await settled();
    present(connection.subscriptions[0]).callback({ ended: true });
    changes.version(connection, "entry-a", "threads", "q1");
    await settled();
    expect(connection.subscriptions).toHaveLength(2);
    changes.close();
    expect(connection.active).toEqual([]);
  });

  it("stops a subscription taken after it was closed", async () => {
    const connection = new FakeConnection();
    const changes = new Changes(vi.fn());
    changes.version(connection, "entry-a", "posts", "q1");
    changes.close();
    await settled();
    expect(present(connection.subscriptions[0]).unsubscribe).toHaveBeenCalledTimes(1);
  });
});

it("forgets the end of a subscription it no longer follows", async () => {
  const connection = new FakeConnection();
  const changed = vi.fn();
  const changes = new Changes(changed);
  changes.version(connection, "entry-a", "posts", "q1");
  await settled();
  changes.close();
  present(connection.subscriptions[0]).callback({ ended: true });
  expect(changes.version(connection, "entry-a", "posts", "q1")).toBe("changes|0");
  expect(connection.subscriptions).toHaveLength(2);
});
