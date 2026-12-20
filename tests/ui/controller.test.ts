import { describe, expect, it } from "vitest";

import { INSTITUTIONS_ZONE } from "../../src/core/api.ts";
import { AulaController } from "../../src/ui/controller.ts";

describe("a card's controller", () => {
  it("dates the institutions' days in the usual time zone before it watches a store", () => {
    const controller = new AulaController(
      { requestUpdate: () => undefined },
      { wanted: () => undefined, tick: () => undefined },
    );
    expect(controller.timeZone).toBe(INSTITUTIONS_ZONE);
  });
});
