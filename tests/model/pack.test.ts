import { describe, expect, it } from "vitest";

import type { Lesson, PackChange, PackItem } from "../../src/core/types.ts";
import {
  broughtKey,
  changeEnd,
  covers,
  heldSubjects,
  chosenIcon,
  packRequest,
  packRows,
  presentAt,
  touching,
  type PackDraft,
} from "../../src/model/pack.ts";
import { subjectNamer } from "../../src/model/subjects.ts";

const namer = subjectNamer([]);

function lesson(title: string, status: string | null = null): Lesson {
  return { id: title, start: "", end: "", title, teachers: [], location: null, status };
}

function item(name: string, subject: string | null, more: Partial<PackItem> = {}): PackItem {
  return {
    name,
    icon: null,
    text: null,
    subject,
    contents: [],
    changed: false,
    packed: false,
    ...more,
  };
}

function change(more: Partial<PackChange> = {}): PackChange {
  return {
    id: "c",
    children: [1001],
    from: "2026-10-29",
    to: "2026-10-29",
    kind: "replace",
    where: { kind: "subject", name: "IDR" },
    thing: "Indesko",
    replaces: "Sko",
    icon: null,
    author: "Lise Testesen",
    created: "2026-10-28T19:00:00+00:00",
    ends: "2026-10-29",
    ...more,
  };
}

const BAG = item("Idrætstaske", "IDR", {
  contents: [
    { name: "Håndklæde", icon: null },
    { name: "Voks", icon: "mdi:candle" },
  ],
});

describe("a day's things to bring", () => {
  it("are grouped by the subject they are for, in Aula Connect's order, the day's own last", () => {
    const items = [BAG, item("Sko", "3.B IDR"), item("Fløjte", "MUS"), item("Madpakke", null)];
    expect(packRows(items, namer)).toEqual([
      { subject: namer("IDR"), items: [BAG, items[1]] },
      { subject: namer("MUS"), items: [items[2]] },
      { subject: undefined, items: [items[3]] },
    ]);
  });

  it("are none on a day without any", () => {
    expect(packRows([], namer)).toEqual([]);
  });
});

describe("a day's subjects", () => {
  it("are those of its lessons held, each once, in the timetable's order", () => {
    expect(
      heldSubjects(
        [lesson("DAN"), lesson("IDR"), lesson("3.B IDR"), lesson("MAT", "Aflyst")],
        namer,
      ),
    ).toEqual([namer("DAN"), namer("IDR")]);
  });
});

describe("a change", () => {
  it("ends where Aula Connect says it ends, else where it was set to, else never", () => {
    expect(changeEnd(change({ to: "2026-11-05", ends: "2026-11-05" }))).toBe("2026-11-05");
    expect(changeEnd(change({ to: null, ends: "2026-11-02" }))).toBe("2026-11-02");
    expect(changeEnd(change({ to: "2026-11-05", ends: null }))).toBe("2026-11-05");
    expect(changeEnd(change({ to: null, ends: null }))).toBeNull();
  });

  it("covers the days from its first to its end", () => {
    const open = change({ from: "2026-10-28", to: null, ends: null });
    expect(covers(open, "2026-10-26", "2026-11-01")).toBe(true);
    expect(covers(open, "2026-10-20", "2026-10-27")).toBe(false);
    const dated = change({ from: "2026-10-28", to: "2026-10-28", ends: "2026-10-28" });
    expect(covers(dated, "2026-10-28", "2026-10-28")).toBe(true);
    expect(covers(dated, "2026-10-29", "2026-11-04")).toBe(false);
  });

  it("touches the thing it brings, and the thing whose contents it changes", () => {
    const shoes = change();
    const towel = change({
      id: "t",
      kind: "remove",
      where: { kind: "thing", name: "idrætstaske" },
      thing: null,
      replaces: "Håndklæde",
    });
    const gone = change({ id: "g", kind: "remove", thing: null, replaces: "Indesko" });
    const added = change({ id: "a", kind: "add", where: { kind: "day", name: null } });
    const changes = [shoes, towel, gone, added];
    expect(touching(changes, "Indesko")).toEqual([shoes, added]);
    expect(touching(changes, "Idrætstaske")).toEqual([towel]);
    expect(touching(changes, "Sko")).toEqual([]);
  });

  it("keys the thing a change brings, and none for a removal or a change that names none", () => {
    expect(broughtKey(change({ thing: " Indesko" }))).toBe("indesko");
    expect(broughtKey(change({ kind: "remove", thing: "Indesko" }))).toBe("");
    expect(broughtKey(change({ kind: "add", thing: null }))).toBe("");
  });

  it("are none of a change that names no thing", () => {
    const nameless = change({ id: "n", where: { kind: "thing", name: null }, thing: null });
    const bare = change({ id: "b", kind: "add", where: { kind: "day", name: null }, thing: null });
    expect(touching([nameless, bare], "Indesko")).toEqual([]);
  });
});

describe("what is there now at a place", () => {
  const items = [BAG, item("Sko", "IDR"), item("Fløjte", "Musik"), item("Madpakke", null)];

  it("is what a thing holds", () => {
    expect(presentAt({ kind: "thing", name: "idrætstaske" }, items, namer)).toEqual(BAG.contents);
    expect(presentAt({ kind: "thing", name: "Kuffert" }, items, namer)).toEqual([]);
    expect(presentAt({ kind: "thing", name: null }, items, namer)).toEqual([]);
    expect(presentAt({ kind: "subject", name: null }, items, namer)).toEqual([]);
  });

  it("is what a subject brings, by any of its names", () => {
    expect(presentAt({ kind: "subject", name: "Idræt" }, items, namer)).toEqual([
      { name: "Idrætstaske", icon: null },
      { name: "Sko", icon: null },
    ]);
  });

  it("is everything for the day itself", () => {
    expect(presentAt({ kind: "day", name: null }, items, namer).map((thing) => thing.name)).toEqual(
      ["Idrætstaske", "Sko", "Fløjte", "Madpakke"],
    );
  });
});

describe("the change asked for", () => {
  const draft: PackDraft = {
    where: { kind: "subject", name: "IDR" },
    kind: "replace",
    replaces: "Sko",
    thing: " Indesko ",
    until: "day",
    date: "",
  };

  it("puts a thing in place of another on the day shown alone", () => {
    expect(packRequest(draft, "2026-10-29")).toEqual({
      from: "2026-10-29",
      to: "2026-10-29",
      kind: "replace",
      where: { kind: "subject", name: "IDR" },
      thing: "Indesko",
      replaces: "Sko",
      icon: null,
    });
  });

  it("brings a thing with the icon chosen for it, and takes one away without", () => {
    expect(packRequest(draft, "2026-10-29", "mdi:shoe-sneaker")?.icon).toBe("mdi:shoe-sneaker");
    expect(packRequest({ ...draft, kind: "add" }, "2026-10-29", "mdi:shoe-sneaker")?.icon).toBe(
      "mdi:shoe-sneaker",
    );
    expect(
      packRequest({ ...draft, kind: "remove" }, "2026-10-29", "mdi:shoe-sneaker")?.icon,
    ).toBeNull();
  });

  it("lasts until further notice, or to a date", () => {
    expect(packRequest({ ...draft, until: "open" }, "2026-10-29")?.to).toBeNull();
    expect(packRequest({ ...draft, until: "date", date: "2026-11-05" }, "2026-10-29")?.to).toBe(
      "2026-11-05",
    );
  });

  it("adds a thing, or removes one, naming only what it needs", () => {
    expect(packRequest({ ...draft, kind: "add" }, "2026-10-29")).toMatchObject({
      thing: "Indesko",
      replaces: null,
    });
    expect(packRequest({ ...draft, kind: "remove" }, "2026-10-29")).toMatchObject({
      thing: null,
      replaces: "Sko",
    });
  });

  it("is none while it lacks a thing, puts a thing in its own place, or ends before it starts", () => {
    expect(packRequest({ ...draft, thing: " " }, "2026-10-29")).toBeUndefined();
    expect(packRequest({ ...draft, replaces: "" }, "2026-10-29")).toBeUndefined();
    expect(packRequest({ ...draft, thing: "sko" }, "2026-10-29")).toBeUndefined();
    expect(packRequest({ ...draft, kind: "add", thing: "" }, "2026-10-29")).toBeUndefined();
    expect(packRequest({ ...draft, kind: "remove", replaces: "" }, "2026-10-29")).toBeUndefined();
    expect(
      packRequest({ ...draft, until: "date", date: "2026-10-28" }, "2026-10-29"),
    ).toBeUndefined();
    expect(packRequest({ ...draft, until: "date" }, "2026-10-29")).toBeUndefined();
  });
});

describe("the icon of a thing typed", () => {
  const draft: PackDraft = {
    where: { kind: "day", name: null },
    kind: "add",
    replaces: "",
    thing: "Skovtur ",
    until: "day",
    date: "",
  };
  const things = [{ name: "Idrætstaske", icon: "mdi:bag-personal" }];
  const used = [
    { name: "skovtur", icon: "mdi:camera-outline" },
    { name: "Kage", icon: null },
  ];

  it("is the one chosen, none where it was taken away", () => {
    expect(chosenIcon({ ...draft, icon: "mdi:leaf" }, things, used)).toBe("mdi:leaf");
    expect(chosenIcon({ ...draft, icon: null }, things, used)).toBeNull();
  });

  it("is, until one is chosen, the one it was brought with before, else the one guessed", () => {
    expect(chosenIcon(draft, things, used)).toBe("mdi:camera-outline");
    expect(chosenIcon({ ...draft, thing: "Kage" }, things, used)).toBeNull();
    expect(chosenIcon({ ...draft, thing: "Gummistøvler" }, things, used)).toBe("mdi:shoe-sneaker");
    expect(chosenIcon({ ...draft, thing: "" }, things, used)).toBeNull();
  });

  it("is none for a thing of the standard, which has its own, and for a removal", () => {
    expect(
      chosenIcon({ ...draft, thing: "idrætstaske", icon: "mdi:leaf" }, things, used),
    ).toBeNull();
    expect(chosenIcon({ ...draft, kind: "remove", icon: "mdi:leaf" }, things, used)).toBeNull();
  });
});
