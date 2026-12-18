import { expect, it } from "vitest";

import "../../src/index.ts";
import type { Card } from "../fixtures/mount.ts";
import { settled, tap } from "./family-helpers.ts";
import { flashes, recordFrames } from "./frames.ts";
import { choose, commands, presence, save, usePresenceTests, write } from "./presence-helpers.ts";

usePresenceTests();

async function openStep(card: Card, step: "repeat"): Promise<void> {
  await tap(card, `dialog .kg-step-row[data-step="${step}"]`);
}

it("saving two children's times shows no view again after it left it", async () => {
  let release: () => void = () => undefined;
  const { card } = await presence({
    commands: commands({
      "aula_connect/plan/save": (message) =>
        message.child_id === 1002
          ? new Promise((resolve) => {
              release = () => {
                resolve({ after_error: false });
              };
            })
          : { after_error: false },
    }),
  });
  await tap(card, ".kg-tider > .kg-edit .kg-edit-all");
  await choose(card, "Send hjem");
  await write(card, "#kg-entry", "08:00");
  await openStep(card, "repeat");
  await choose(card, "Hver uge");
  await tap(card, "dialog .kg-step-back");
  const frames = recordFrames(card);
  await save(card);
  release();
  await settled(card);
  await settled(card);
  const views = frames.stop();
  expect(views.length).toBeGreaterThan(1);
  expect(flashes(views)).toEqual([]);
});
