import { describe, expect, it } from "vitest";

import type {
  Lesson,
  PackChange,
  PackChangeItem,
  PackItem,
  PackWhere,
} from "../../src/core/types.ts";
import {
  addedAt,
  addThings,
  broughtKey,
  changeEnd,
  covers,
  editBrings,
  editKey,
  editOf,
  editTakes,
  heldSubjects,
  packRows,
  packPeriod,
  presentAt,
  samePlace,
  swapFor,
  takeOut,
  thingIcon,
  touching,
  undoEdit,
} from "../../src/model/pack.ts";
import { subjectNamer } from "../../src/model/subjects.ts";

const namer = subjectNamer([]);

function lesson(title: string, status: Lesson["status"] = null): Lesson {
  return { id: title, start: "", end: "", title, teachers: [], location: null, status };
}

function item(name: string, subject: string | null, more: Partial<PackItem> = {}): PackItem {
  return {
    name,
    icon: null,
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
  it("are those of its lessons, each once, in the timetable's order", () => {
    expect(
      heldSubjects([lesson("DAN"), lesson("IDR"), lesson("3.B IDR"), lesson("MAT")], namer),
    ).toEqual([namer("DAN"), namer("IDR"), namer("MAT")]);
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

  it("is nothing at a thing, nor for a subject without a name", () => {
    expect(presentAt({ kind: "thing", name: "idrætstaske" }, items)).toEqual([]);
    expect(presentAt({ kind: "subject", name: null }, items)).toEqual([]);
  });

  it("is what a subject brings, by any of its names", () => {
    expect(presentAt({ kind: "subject", name: "Idræt" }, items)).toEqual([
      { name: "Idrætstaske", icon: null },
      { name: "Sko", icon: null },
    ]);
  });

  it("is what a subject brings by its built-in name, whatever the dashboard names it", () => {
    const swim = item("Badetøj", "Svømning");
    expect(presentAt({ kind: "subject", name: "IDR" }, [...items, swim])).toEqual([
      { name: "Idrætstaske", icon: null },
      { name: "Sko", icon: null },
    ]);
    expect(presentAt({ kind: "subject", name: "SVØ" }, [...items, swim])).toEqual([
      { name: "Badetøj", icon: null },
    ]);
  });

  it("keeps a subject renamed as another apart, each in its own row and once among the day's", () => {
    const renamed = subjectNamer([
      { aula: "IDR", name: "Gymnastik" },
      { aula: "SVØ", name: "Gymnastik" },
    ]);
    const swim = item("Badetøj", "SVØ");
    expect(
      packRows([BAG, swim, item("Sko", "Idræt")], renamed).map((row) => row.items.length),
    ).toEqual([1, 1, 1]);
    expect(
      heldSubjects([lesson("IDR"), lesson("SVØ"), lesson("Idræt")], renamed).map(
        (each) => each.raw,
      ),
    ).toEqual(["IDR", "SVØ"]);
  });

  it("is everything for the day itself", () => {
    expect(presentAt({ kind: "day", name: null }, items).map((thing) => thing.name)).toEqual([
      "Idrætstaske",
      "Sko",
      "Fløjte",
      "Madpakke",
    ]);
  });
});

describe("the days of a save", () => {
  it("are the day shown, the family's standard always, or the days to the date given", () => {
    expect(packPeriod("day", "", "2026-10-29")).toEqual({
      always: false,
      from: "2026-10-29",
      to: "2026-10-29",
    });
    expect(packPeriod("always", "2026-11-05", "2026-10-29")).toEqual({ always: true });
    expect(packPeriod("date", "2026-11-05", "2026-10-29")).toEqual({
      always: false,
      from: "2026-10-29",
      to: "2026-11-05",
    });
  });

  it("are none while the date is missing or before the day shown", () => {
    expect(packPeriod("date", "", "2026-10-29")).toBeUndefined();
    expect(packPeriod("date", "2026-10-28", "2026-10-29")).toBeUndefined();
  });
});

describe("the changes made in the window", () => {
  const IDR: PackWhere = { kind: "subject", name: "IDR" };
  const DAY: PackWhere = { kind: "day", name: null };
  const IN_BAG: PackWhere = { kind: "thing", name: "Idrætstaske" };

  it("take a thing out at its place, and take the change back", () => {
    const out = takeOut([], IDR, "Badetøj");
    expect(out).toEqual([
      { kind: "remove", where: IDR, thing: null, replaces: "Badetøj", icon: null },
    ]);
    expect(editOf(out, IDR, "badetøj")).toBe(out[0]);
    expect(editOf(out, DAY, "Badetøj")).toBeUndefined();
    expect(undoEdit(out, IDR, "Badetøj")).toEqual([]);
    expect(undoEdit(out, DAY, "Badetøj")).toEqual(out);
  });

  it("swap a thing taken out for another, keeping the others as they are", () => {
    const out = takeOut(takeOut([], IDR, "Badetøj"), IN_BAG, "Voks");
    const swapped = swapFor(out, IDR, "Badetøj", { name: "Svømmebriller", icon: "mdi:glasses" });
    expect(swapped).toEqual([
      {
        kind: "replace",
        where: IDR,
        thing: "Svømmebriller",
        replaces: "Badetøj",
        icon: "mdi:glasses",
      },
      out[1],
    ]);
  });

  it("add things at a place once, each with its icon, and take one back", () => {
    const added = addThings([], DAY, [
      { name: "Paraply", icon: "mdi:umbrella" },
      { name: " ", icon: null },
      { name: "paraply", icon: null },
      { name: "Kage", icon: null },
    ]);
    expect(addThings(added, DAY, [{ name: "Kage", icon: null }])).toEqual(added);
    expect(addedAt(added, DAY).map((edit) => [edit.thing, edit.icon])).toEqual([
      ["Paraply", "mdi:umbrella"],
      ["Kage", null],
    ]);
    expect(addedAt(added, IDR)).toEqual([]);
    expect(addedAt(undoEdit(added, DAY, "PARAPLY"), DAY).map((edit) => edit.thing)).toEqual([
      "Kage",
    ]);
  });

  it("tell a place apart by its kind and its name", () => {
    expect(samePlace(IDR, { kind: "subject", name: "IDR" })).toBe(true);
    expect(samePlace(IDR, { kind: "thing", name: "IDR" })).toBe(false);
    expect(samePlace(DAY, { kind: "day", name: null })).toBe(true);
  });

  function edit(
    kind: PackChangeItem["kind"],
    where: PackWhere,
    name: string | null,
  ): PackChangeItem {
    return kind === "add"
      ? { kind, where, thing: name, replaces: null, icon: null }
      : { kind, where, thing: null, replaces: name, icon: null };
  }

  it("are each about the thing added, or else the thing taken away", () => {
    expect(editKey(edit("add", DAY, "Kage "))).toBe("kage");
    expect(editKey(edit("remove", DAY, "Kage"))).toBe("kage");
    expect(editKey(edit("remove", DAY, null))).toBe("");
    expect(editKey(edit("add", DAY, null))).toBe("");
    expect(editBrings(edit("remove", DAY, "Kage"))).toBe("");
    expect(editTakes(edit("add", DAY, "Kage"))).toBe("");
  });
});

describe("the icon of a thing brought", () => {
  const things = [{ name: "Idrætstaske", icon: "mdi:bag-personal" }];
  const used = [
    { name: "skovtur", icon: "mdi:camera-outline" },
    { name: "Kage", icon: null },
  ];

  it("is the one chosen, none where it was taken away", () => {
    expect(thingIcon("Skovtur", "mdi:leaf", things, used)).toBe("mdi:leaf");
    expect(thingIcon("Skovtur", null, things, used)).toBeNull();
  });

  it("is, until one is chosen, the one it was brought with before, else the one guessed", () => {
    expect(thingIcon("Skovtur ", undefined, things, used)).toBe("mdi:camera-outline");
    expect(thingIcon("Kage", undefined, things, used)).toBeNull();
    expect(thingIcon("Gummistøvler", undefined, things, used)).toBe("mdi:shoe-sneaker");
    expect(thingIcon("", undefined, things, used)).toBeNull();
  });

  it("is none for a thing of the standard, which has its own", () => {
    expect(thingIcon("idrætstaske", "mdi:leaf", things, used)).toBeNull();
  });
});
