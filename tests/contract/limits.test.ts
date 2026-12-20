import { describe, expect, it } from "vitest";

import {
  DEFAULT_LIMITS,
  LIMIT_NAMES,
  limitsOf,
  notificationKindsOf,
} from "../../src/core/limits.ts";
import { RANGE_DAYS } from "../../src/core/store.ts";
import { PACK_ICON_SET } from "../../src/model/things.ts";
import { HOURS_CHUNK_DAYS } from "../../src/ui/presence.ts";
import { CONTRACT } from "../contract.ts";

describe("the cards' bounds", () => {
  it("held until info has answered are the contract's, so that a copy with another bound fails here", () => {
    const { limits } = CONTRACT;
    expect(DEFAULT_LIMITS).toEqual(
      Object.fromEntries(LIMIT_NAMES.map((name) => [name, limits[name]])),
    );
    expect(HOURS_CHUNK_DAYS).toBe(limits.opening_hours_days);
  });

  it("are info's own, and the default's where info tells none or one that is no count", () => {
    expect(limitsOf({ comment: 10, pack_text: -1, participants: 2.5 })).toEqual({
      ...DEFAULT_LIMITS,
      comment: 10,
    });
    expect(limitsOf(null)).toEqual(DEFAULT_LIMITS);
  });

  it("ask no more days of a week or of the plans than the contract allows", () => {
    expect(RANGE_DAYS).toBeLessThanOrEqual(CONTRACT.limits.week_days ?? 0);
    expect(RANGE_DAYS).toBeLessThanOrEqual(CONTRACT.limits.plan_days ?? 0);
  });

  it("offer no icon longer than the contract allows", () => {
    for (const [icon] of PACK_ICON_SET)
      expect(icon.length).toBeLessThanOrEqual(CONTRACT.limits.icon ?? 0);
  });
});

describe("the kinds of what is unread", () => {
  it("are none clearable where info tells none, and clear only the kinds info names", () => {
    expect(notificationKindsOf(null).posts).toEqual({ clearable: false, clears: [] });
    expect(notificationKindsOf({ posts: { clearable: true, clears: "posts" } }).posts).toEqual({
      clearable: true,
      clears: [],
    });
    expect(
      notificationKindsOf({ posts: { clearable: true, clears: ["posts", "nothing"] } }).posts,
    ).toEqual({ clearable: true, clears: ["posts"] });
  });
});
