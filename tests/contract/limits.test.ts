import { describe, expect, it } from "vitest";

import { RANGE_DAYS } from "../../src/core/store.ts";
import { PARTICIPANTS_MAX } from "../../src/model/invitation.ts";
import { PICKUP_NAME_MAX, PICKUP_NAME_MIN, PLAN_COMMENT_MAX } from "../../src/model/plans.ts";
import { COMMENT_MAX, REQUEST_COMMENT_MAX } from "../../src/model/vacation.ts";
import { HOURS_CHUNK_DAYS } from "../../src/ui/presence.ts";
import { CONTRACT } from "../contract.ts";

describe("the cards' bounds", () => {
  it("are the contract's, so that a copy with another bound fails here", () => {
    const { limits } = CONTRACT;
    expect({
      comment: COMMENT_MAX,
      plan_comment: PLAN_COMMENT_MAX,
      vacation_request_comment: REQUEST_COMMENT_MAX,
      pickup_name_min: PICKUP_NAME_MIN,
      pickup_name_max: PICKUP_NAME_MAX,
      participants: PARTICIPANTS_MAX,
      opening_hours_days: HOURS_CHUNK_DAYS,
    }).toEqual({
      comment: limits.comment,
      plan_comment: limits.comment,
      vacation_request_comment: limits.vacation_request_comment,
      pickup_name_min: limits.pickup_name_min,
      pickup_name_max: limits.pickup_name_max,
      participants: limits.participants,
      opening_hours_days: limits.opening_hours_days,
    });
  });

  it("ask no more days of a week or of the plans than the contract allows", () => {
    expect(RANGE_DAYS).toBeLessThanOrEqual(CONTRACT.limits.week_days ?? 0);
    expect(RANGE_DAYS).toBeLessThanOrEqual(CONTRACT.limits.plan_days ?? 0);
  });
});
