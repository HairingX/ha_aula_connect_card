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
import { subjectKeyOf, thingKeyOf } from "../fixtures/keys.ts";
import { lessonOf, packThing } from "../fixtures/week.ts";

const namer = subjectNamer([]);

function lesson(title: string, key = subjectKeyOf(title)): Lesson {
  return lessonOf({
    id: title,
    start: "",
    end: "",
    title,
    subject_key: key,
    teachers: [],
    location: null,
    status: null,
  });
}

function item(name: string, subject: string | null, more: Partial<PackItem> = {}): PackItem {
  return {
    name,
    key: thingKeyOf(name),
    icon: null,
    subject,
    subject_key: subject === null ? null : subjectKeyOf(subject),
    change_ids: [],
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
    until: "2026-10-29",
    kind: "replace",
    where: { kind: "subject", name: "IDR" },
    thing: "Indesko",
    thing_key: "indesko",
    replaces: "Sko",
    replaces_key: "sko",
    icon: null,
    author: "Lise Testesen",
    created: "2026-10-28T19:00:00+00:00",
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
  it("are grouped by the key of the subject they are for, in Aula Connect's order, the day's own last", () => {
    const items = [BAG, item("Sko", "3.B IDR"), item("Fløjte", "MUS"), item("Madpakke", null)];
    expect(packRows(items, namer)).toEqual([
      { subject: namer("IDR", "idræt"), items: [BAG, items[1]] },
      { subject: namer("MUS", "musik"), items: [items[2]] },
      { subject: undefined, items: [items[3]] },
    ]);
  });

  it("are none on a day without any", () => {
    expect(packRows([], namer)).toEqual([]);
  });
});

describe("a day's subjects", () => {
  it("are those of its lessons, each key once, in the timetable's order", () => {
    expect(
      heldSubjects([lesson("DAN"), lesson("IDR"), lesson("3.B IDR"), lesson("MAT")], namer).map(
        (subject) => subject.key,
      ),
    ).toEqual(["dansk", "idræt", "matematik"]);
  });
});

describe("a change", () => {
  it("pack_change_applies_until_until: covers the days from its first to the last Aula Connect gives", () => {
    const open = change({ from: "2026-10-28", to: null, until: null });
    expect(covers(open, "2026-10-26", "2026-11-01")).toBe(true);
    expect(covers(open, "2026-10-20", "2026-10-27")).toBe(false);
    const ended = change({ from: "2026-10-28", to: null, until: "2026-10-30" });
    expect(covers(ended, "2026-10-30", "2026-11-01")).toBe(true);
    expect(covers(ended, "2026-10-31", "2026-11-04")).toBe(false);
  });

  it("pack_changes_match_things_by_key: touches the things Aula Connect says it changes", () => {
    const shoes = change();
    const towel = change({ id: "t", kind: "remove", thing: null, replaces: "Håndklæde" });
    const other = change({ id: "o", thing: "Indesko" });
    const changes = [shoes, towel, other];
    expect(touching(changes, item("Indesko", "IDR", { change_ids: ["c"] }))).toEqual([shoes]);
    expect(touching(changes, item("Idrætstaske", "IDR", { change_ids: ["t"] }))).toEqual([towel]);
    expect(touching(changes, item("Sko", "IDR"))).toEqual([]);
  });
});

describe("what is there now at a place", () => {
  const items = [BAG, item("Sko", "IDR"), item("Fløjte", "Musik"), item("Madpakke", null)];

  it("is what a subject brings, by its key", () => {
    expect(presentAt(items, "idræt").map((thing) => thing.name)).toEqual(["Idrætstaske", "Sko"]);
    expect(presentAt(items, "svømning")).toEqual([]);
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
    expect(presentAt(items).map((thing) => thing.name)).toEqual([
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
  const things = [packThing("Idrætstaske", "mdi:bag-personal", false)];
  const used = [packThing("skovtur", "mdi:camera-outline"), packThing("Kage", null)];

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

  it("is none where Aula Connect says it cannot be set, as a thing of the standard has its own", () => {
    expect(thingIcon("idrætstaske", "mdi:leaf", things, used)).toBeNull();
  });
});
