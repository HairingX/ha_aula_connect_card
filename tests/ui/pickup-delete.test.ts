import { describe, expect, it, vi } from "vitest";
import { render } from "lit/html.js";

import type { CallWS, Child } from "../../src/core/types.ts";
import type { CardState, ModalRender } from "../../src/ui/card.ts";
import { openDeletePickup } from "../../src/ui/pickup.ts";
import { Waiting } from "../../src/ui/waiting.ts";
import { present } from "../fake-hass.ts";
import { listed } from "../fixtures/listed.ts";
import { scenarioNamed } from "../fixtures/scenarios.ts";
import { contextOf } from "../fixtures/snapshot.ts";
import { CHILDREN } from "../fixtures/week.ts";
import { CONTRACT } from "../contract.ts";

const CTX = contextOf(scenarioNamed("thu-1000"));
const IDA: Child = { ...present(CHILDREN[0]), allowed: ["presence_plans"] };

describe("the window that deletes a name, the child's plans no longer read", () => {
  it("deletes the name by the id it had when the window opened", async () => {
    const callWS = vi.fn<(message: Record<string, unknown>) => Promise<unknown>>(() =>
      Promise.resolve({ after_error: false }),
    );
    let shown: ModalRender | undefined;
    const state = {
      callWS: callWS as unknown as CallWS,
      waiting: new Waiting(),
      online: () => true,
      keep: vi.fn(),
      requestUpdate: vi.fn(),
      face: (child: Child) => ({ name: child.first_name, picture: undefined }),
      naming: () => ({ children: CHILDREN, name: (child: Child) => child.first_name }),
      openModal: (_key: string, render: ModalRender) => {
        shown = render;
      },
    } as unknown as CardState;
    openDeletePickup(
      state,
      {
        key: "mormor grethe",
        name: "Mormor Grethe",
        relation: null,
        items: [{ child: IDA, entry: IDA, id: 501 }],
      },
      new Set([IDA.entry_id]),
      "pickup|Mormor Grethe",
      () => [{ child: IDA, entry: IDA, data: undefined }],
    );
    const host = document.createElement("div");
    const draw = (): void => {
      render(
        shown?.(CTX, () => undefined),
        host,
      );
    };
    draw();
    host.querySelector<HTMLElement>(".filled-button.danger")?.click();
    await vi.waitFor(() => {
      expect(callWS).toHaveBeenCalled();
    });
    expect(callWS.mock.calls[0]?.[0]).toMatchObject({
      type: "aula_connect/pickup/delete",
      entry_id: IDA.entry_id,
      pickup_id: 501,
    });
  });

  it("shows the listed adds of a name for its children, whatever the title Aula Connect gives", () => {
    let shown: ModalRender | undefined;
    const waiting = new Waiting();
    waiting.know(CONTRACT.groups);
    waiting.take([
      listed({
        id: "u-add",
        command: "pickup/create",
        children: [IDA.child_id],
        title: "mormor  grethe",
      }),
    ]);
    const state = {
      waiting,
      online: () => true,
      keep: vi.fn(),
      requestUpdate: vi.fn(),
      face: (child: Child) => ({ name: child.first_name, picture: undefined }),
      naming: () => ({ children: CHILDREN, name: (child: Child) => child.first_name }),
      openModal: (_key: string, render: ModalRender) => {
        shown = render;
      },
    } as unknown as CardState;
    openDeletePickup(
      state,
      {
        key: "mormor grethe",
        name: "Mormor Grethe",
        relation: null,
        items: [{ child: IDA, entry: IDA, id: 501 }],
      },
      new Set([IDA.entry_id]),
      "pickup|Mormor Grethe",
      () => [{ child: IDA, entry: IDA, data: undefined }],
    );
    const host = document.createElement("div");
    render(
      shown?.(CTX, () => undefined),
      host,
    );
    expect(host.textContent).toContain("mormor  grethe");
  });
});
