/**
 * Made-up children and a made-up fortnight at school, for the tests and the screenshots. No name,
 * school or text here is a real one. Lessons carry Aula's abbreviations ("IDR", "DAN"), notes
 * Meebook's full subject names ("Dansk"), as real data does.
 *
 * @packageDocumentation
 */

import type {
  PackThing,
  Birthday,
  CalendarEvent,
  Change,
  Child,
  Read,
  Lesson,
  PackChange,
  PackItem,
  Task,
  WeekData,
  WeekPlan,
  WeekPlanStatus,
} from "../../src/core/types.ts";
import { addDays, startOfWeek } from "../../src/core/dates.ts";
import { subjectKeyOf, SUPPORT_KEY, thingKeyOf } from "./keys.ts";

/** Returns each week a range from `start` to the day before `end` meets, with its weekly plan. */
export function weekPlans(
  start: string,
  end: string,
  plan: WeekPlanStatus | null = "published",
): WeekPlan[] {
  const weeks: WeekPlan[] = [];
  for (let monday = startOfWeek(start); monday < end; monday = addDays(monday, 7))
    weeks.push({ start: monday, plan });
  return weeks;
}

/** Returns a lesson as Aula Connect sends it, held, its subject's key made from its title. */
export function lessonOf(
  lesson: Omit<Lesson, "subject_key" | "held" | "support"> & Partial<Lesson>,
): Lesson {
  const key = subjectKeyOf(lesson.title);
  return { subject_key: key, held: true, support: key === SUPPORT_KEY, ...lesson };
}

/** Returns what a part of a week holds, none where it could not be read. */
export function held<T>(part: readonly T[] | null): T[] {
  return [...(part ?? [])];
}

/** What every login is read for, where its options allow neither the messages nor the contact lists. */
export const BASIC_READS: readonly Read[] = ["day", "news", "gallery"];

/** Every change in Aula but marking a thread read, which goes with reading the messages. */
export const EVERY_CHANGE: readonly Change[] = [
  "sick_reports",
  "vacations",
  "vacation_requests",
  "messages",
  "news_seen",
  "gallery_seen",
  "pack_changes",
  "presence_plans",
];

/**
 * What Aula Connect tells of a child's day beside the child itself: it registers presence, is
 * reported sick through Aula, can be reported now and has no vacation request open.
 */
export const CHILD_FACTS = {
  registers_presence: true,
  sick_route: "aula",
  sick_report: { reported: false, can_report: true, cannot_report: null, can_undo: false },
  vacation_requests_pending: 0,
  timetable: true,
} as const satisfies Partial<Child>;

/** Two made-up children at a made-up school. */
export const CHILDREN: Child[] = [
  {
    entry_id: "entry-a",
    child_id: 1001,
    first_name: "Ida",
    name: "Ida Testesen",
    institution_name: "Bakkedal Skole",
    picture_entity: "image.ida_testesen",
    guardian: "Lise Testesen",
    allowed: EVERY_CHANGE,
    own: true,
    reads: BASIC_READS,
    ...CHILD_FACTS,
  },
  {
    entry_id: "entry-a",
    child_id: 1002,
    first_name: "Oskar",
    name: "Oskar Testesen",
    institution_name: "Bakkedal Skole",
    picture_entity: "image.oskar_testesen",
    guardian: "Lise Testesen",
    allowed: EVERY_CHANGE,
    own: true,
    reads: BASIC_READS,
    ...CHILD_FACTS,
  },
];

/** The time zone the fixtures' times are in. */
export const ZONE = "Europe/Copenhagen";

/** Returns the day `offset` days after `day`. */
export function plusDays(day: string, offset: number): string {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

/** Returns a time on a day in Copenhagen as ISO 8601 with its offset, summer or winter time. */
export function local(day: string, time: string): string {
  const noon = new Date(`${day}T12:00:00Z`);
  const offset =
    new Intl.DateTimeFormat("en-US", { timeZone: ZONE, timeZoneName: "longOffset" })
      .formatToParts(noon)
      .find((part) => part.type === "timeZoneName")
      ?.value.replace("GMT", "") ?? "+01:00";
  return `${day}T${time}:00${offset === "" ? "+00:00" : offset}`;
}

/** A subject's teachers and room, by Aula's lesson title. */
export type Subjects = Record<string, [teachers: string[], room: string]>;

/** Lessons from a weekly timetable, for `days` days from Monday `monday`. */
export function timetable(
  monday: string,
  days: number,
  week: readonly (readonly string[])[],
  slots: readonly (readonly [string, string])[],
  subjects: Subjects,
  status: (day: string, slot: number) => Lesson["status"] = () => null,
): Lesson[] {
  const result: Lesson[] = [];
  for (let offset = 0; offset < days; offset++) {
    const titles = week[offset % 7] ?? [];
    const day = plusDays(monday, offset);
    titles.forEach((title, slot) => {
      const [start, end] = slots[slot] ?? ["", ""];
      const [teachers, room] = subjects[title] ?? [[], ""];
      result.push({
        id: Number(day.replaceAll("-", "")) * 10 + slot,
        start: local(day, start),
        end: local(day, end),
        title,
        subject_key: subjectKeyOf(title),
        teachers,
        location: room,
        status: status(day, slot),
        held: true,
        support: subjectKeyOf(title) === SUPPORT_KEY,
      });
    });
  }
  return result;
}

const IDA_SUBJECTS: Subjects = {
  DAN: [["Karen Lund"], "B12"],
  MAT: [["Mette Juhl"], "B12"],
  ENG: [["Tina Rask"], "B14"],
  "N/T": [["Pia Sand", "Anders Holm"], "Lab 2"],
  IDR: [["Jonas Berg Vestergaard"], "HAL - Idrætshal"],
  MUS: [["Sofie Nørgaard"], "Musiklokalet"],
  BIL: [["Lars Krogh"], "Billedkunstlokalet"],
  HIS: [["Karen Lund"], "B12"],
};

// Double lessons, with breaks of 35 minutes after the second and the fourth.
const IDA_SLOTS: readonly (readonly [string, string])[] = [
  ["08:00", "08:45"],
  ["08:45", "09:30"],
  ["10:05", "10:50"],
  ["10:50", "11:35"],
  ["12:10", "12:55"],
  ["12:55", "13:40"],
];

// Monday to Friday; a day ends early where it has fewer lessons than slots.
const IDA_WEEK: readonly (readonly string[])[] = [
  ["DAN", "DAN", "MAT", "MAT", "ENG", "MUS"],
  ["MAT", "MAT", "N/T", "N/T", "DAN"],
  ["IDR", "IDR", "DAN", "DAN", "BIL", "BIL"],
  ["IDR", "IDR", "DAN", "DAN", "ENG"],
  ["MAT", "DAN", "DAN", "ENG", "HIS", "HIS"],
];

/**
 * Returns Ida's lessons for the fortnight from Monday `monday`. On the first Thursday the last
 * lesson has a substitute beside the teacher.
 */
export function lessons(monday: string): Lesson[] {
  return timetable(monday, 14, IDA_WEEK, IDA_SLOTS, IDA_SUBJECTS, (day, slot) =>
    day === plusDays(monday, 3) && slot === 4 ? "substitute" : null,
  ).map((lesson) =>
    lesson.status === "substitute"
      ? { ...lesson, teachers: [...lesson.teachers, "Bo Vang"] }
      : lesson,
  );
}

function note(
  monday: string,
  offset: number,
  id: number,
  type: "task" | "comment",
  subject: string,
  content: string,
  title: string | null = null,
): Task {
  return {
    id: String(id),
    date: plusDays(monday, offset),
    type,
    title,
    content,
    subject,
    subject_key: subjectKeyOf(subject),
    group: "3.B",
    author: "Karen Lund",
    done: false,
  };
}

/** Returns Ida's notes from the week plan for the fortnight from Monday `monday`. */
export function tasks(monday: string): Task[] {
  return [
    note(monday, 1, 1, "task", "Matematik", "Side 28, opgave 1–4."),
    note(monday, 2, 2, "task", "Dansk", "Læs i læsebogen s. 34–37."),
    note(monday, 3, 3, "task", "Dansk", "Lektie til i dag: Læsebogen s. 38+39"),
    note(
      monday,
      3,
      4,
      "comment",
      "Dansk",
      "Vi læser lektien i læsebogen og får nye sider for. Vi arbejder i arbejdsbogen med s. 26+27.",
    ),
    note(monday, 3, 5, "comment", "Engelsk", "Vi arbejder med ugens gloser i makkerpar."),
    note(
      monday,
      4,
      6,
      "task",
      "Dansk",
      "<p>Læs <b>kapitel 4</b> i <i>Rejsen til Saturn</i>.</p><p>Skriv tre spørgsmål til teksten.</p>",
    ),
    note(monday, 4, 7, "task", "Matematik", "Side 32–33, opgave 1–6."),
    note(
      monday,
      4,
      8,
      "comment",
      "Dansk",
      "Vi læser kapitel 4 højt og taler om jeres spørgsmål. Bagefter arbejder vi i arbejdsbogen s. 20&ndash;21.",
    ),
    note(
      monday,
      4,
      9,
      "comment",
      "Historie",
      "Vi ser første del af filmen om vikingerne. Husk madpakke – vi spiser i klassen.",
    ),
    note(monday, 7, 10, "task", "Engelsk", "Øv ugens gloser.", "Glosetest"),
    note(monday, 7, 11, "comment", "Dansk", "Vi begynder på et nyt forløb om eventyr."),
    note(monday, 7, 12, "comment", "Musik", "Vi øver sange til juleafslutningen. Husk blokfløjte."),
    note(
      monday,
      8,
      13,
      "task",
      "Natur/teknologi",
      "Tag tre forskellige blade med i en pose. Vi skal bruge dem til vores herbarium.",
    ),
    note(
      monday,
      8,
      14,
      "comment",
      "Natur/teknologi",
      "<ul><li>Madpakke</li><li>Regntøj</li><li>Gummistøvler</li></ul>",
      "Tur til skoven",
    ),
    note(monday, 9, 15, "task", "Dansk", "Skriv en side om dit yndlingseventyr."),
  ];
}

/** Returns the events of the fortnight from Monday `monday`: shared by the school's children. */
export function events(monday: string): CalendarEvent[] {
  const day = (offset: number): string => plusDays(monday, offset);
  return [
    {
      id: 901,
      start: day(4),
      end: day(5),
      all_day: true,
      title: "Skolefoto",
      type: "event",
      location: null,
      occurrence: null,
    },
    {
      id: 903,
      start: local(day(5), "10:00"),
      end: local(day(5), "13:00"),
      all_day: false,
      title: "Loppemarked i skolegården",
      type: "event",
      location: "Skolegården",
      occurrence: null,
    },
    {
      id: 902,
      start: local(day(8), "17:00"),
      end: local(day(8), "18:30"),
      all_day: false,
      title: "Forældremøde 3.B",
      type: "parental_meeting",
      location: "Kantinen",
      occurrence: null,
    },
  ];
}

/** Returns Ida's classmates' birthdays in the fortnight from Monday `monday`. */
export function birthdays(monday: string): Birthday[] {
  return [
    { date: plusDays(monday, 4), name: "Alma" },
    { date: plusDays(monday, 13), name: "Viggo" },
  ];
}

/**
 * Returns Ida's made-up fortnight at school from Monday `monday`: a school photo and Alma's
 * birthday on the first Friday, a flea market on the first Saturday, a parents' meeting on the
 * second Tuesday, and Viggo's birthday on the second Sunday.
 */
export function weekData(monday: string): WeekData {
  return {
    weeks: weekPlans(monday, plusDays(monday, 14)),
    start: monday,
    end: plusDays(monday, 14),
    lessons: lessons(monday),
    events: events(monday),
    tasks: tasks(monday),
    birthdays: birthdays(monday),
    pack: {},
    changes: [],
    things: [],
    used: [],
  };
}

/** Returns data without anything on the days from `first` to `last`, both included. */
export function without(data: WeekData, first: string, last: string): WeekData {
  const outside = (day: string): boolean => day < first || day > last;
  return {
    ...data,
    lessons: held(data.lessons).filter((lesson) => outside(lesson.start.slice(0, 10))),
    events: held(data.events).filter((event) => outside(event.start.slice(0, 10))),
    tasks: held(data.tasks).filter((task) => outside(task.date)),
    birthdays: held(data.birthdays).filter((birthday) => outside(birthday.date)),
  };
}

/** Returns a made-up event id for a word: Aula's ids are numbers. */
export function idOf(word: string): number {
  let sum = 7;
  for (let index = 0; index < word.length; index++) sum = sum * 31 + word.charCodeAt(index);
  return sum % 1_000_000;
}

/**
 * Returns an all-day event of a type from `first` to `last`, both included, its id made from
 * `id` where it is a word.
 */
export function allDay(
  id: string | number,
  title: string,
  type: CalendarEvent["type"],
  first: string,
  last: string,
): CalendarEvent {
  return {
    id: typeof id === "number" ? id : idOf(id),
    start: first,
    end: plusDays(last, 1),
    all_day: true,
    title,
    type,
    location: null,
    occurrence: null,
  };
}

/**
 * Returns Ida's fortnight from Monday `monday` with the autumn holiday, Saturday 10 to Sunday 18
 * October 2026, and nothing at school on its days.
 */
export function holidayFortnight(monday: string): WeekData {
  const data = without(weekData(monday), "2026-10-10", "2026-10-18");
  return {
    ...data,
    events: [
      ...held(data.events),
      allDay("h42", "Efterårsferie", "holiday", "2026-10-10", "2026-10-18"),
    ],
  };
}

/** Ida's parent–teacher meetings on Friday 30 October 2026, as the week gives them. */
export const MEETING: CalendarEvent = {
  id: 4711,
  start: local("2026-10-30", "14:00"),
  end: local("2026-10-30", "17:00"),
  all_day: false,
  title: "Skole-hjem-samtaler 3.B",
  type: "school_home_meeting",
  location: "B12",
  occurrence: null,
};

/** The after-school club's Halloween party on Friday 30 October 2026, as the week gives it. */
export const PARTY: CalendarEvent = {
  id: 4712,
  start: local("2026-10-30", "15:00"),
  end: local("2026-10-30", "17:00"),
  all_day: false,
  title: "Halloween-fest i SFO",
  type: "event",
  location: "SFO'en",
  occurrence: null,
};

/**
 * The times of Ida's parent–teacher meeting, as they concern her: hers at 14.15, two taken, one
 * blocked, and the rest free.
 */
export const MEETING_TIMES: readonly Readonly<Record<string, unknown>>[] = [
  ["14:00", 1, false],
  ["14:15", 0, false],
  ["14:30", 0, false],
  ["14:45", 1, false],
  ["15:00", 1, true],
  ["15:15", 1, false],
  ["15:30", 1, false],
  ["15:45", 0, false],
].map(([at, free, blocked], index) => {
  const [hours = 0, minutes = 0] = String(at).split(":").map(Number);
  const end = `${String(hours + Math.floor((minutes + 15) / 60)).padStart(2, "0")}:${String((minutes + 15) % 60).padStart(2, "0")}`;
  return {
    slot_id: 301,
    index,
    start: local("2026-10-30", String(at)),
    end: local("2026-10-30", end),
    location: "B12",
    free,
    blocked,
    own: index === 1,
  };
});

/** What `aula_connect/event/get` gives of the events the fixtures have details of, by their id. */
export const EVENT_DETAILS: Readonly<Record<number, Readonly<Record<string, unknown>>>> = {
  4711: {
    id: 4711,
    title: MEETING.title,
    type: MEETING.type,
    all_day: false,
    start: MEETING.start,
    end: MEETING.end,
    description:
      "<p>Kære forældre i 3.B</p><p>Vi glæder os til at tale med jer om, hvordan det går &ndash; fagligt og socialt.</p><ul><li>Samtalen varer et kvarter.</li><li>Jeres barn er velkommen til at komme med.</li></ul>",
    location: "B12",
    institution_name: "Bakkedal Skole",
    creator: { name: "Karen Lund", role: "teacher" },
    co_organizers: ["Mette Juhl"],
    invited_groups: ["3.B"],
    invited_count: 24,
    answered_count: 21,
    response_required: true,
    deadline: local("2026-10-23", "23:00"),
    deadline_passed: true,
    answer: "accepted",
    answered_at: local("2026-10-19", "20:14"),
    booked: {
      start: local("2026-10-30", "14:15"),
      end: local("2026-10-30", "14:30"),
      location: "B12",
    },
    attachment_count: 2,
    can_answer: false,
    answer_options: [],
    participants: null,
    series: null,
    meeting: {
      can_book: true,
      per_time: 1,
      times: MEETING_TIMES,
    },
    children: [
      {
        child_id: 1001,
        booked: {
          start: local("2026-10-30", "14:15"),
          end: local("2026-10-30", "14:30"),
          location: "B12",
        },
      },
    ],
    private: false,
    deleted: false,
  },
  4712: {
    id: 4712,
    title: PARTY.title,
    type: PARTY.type,
    all_day: false,
    start: PARTY.start,
    end: PARTY.end,
    description:
      "<p>Kom gerne udklædt! Vi laver græskarlygter og spiser suppe sammen.</p><p>Søskende er velkomne.</p>",
    location: "SFO'en",
    institution_name: "Bakkedal Skole",
    creator: { name: "Lone Bech", role: "pedagogue" },
    co_organizers: [],
    invited_groups: ["3.A", "3.B"],
    invited_count: 48,
    answered_count: 30,
    response_required: true,
    deadline: local("2026-10-29", "23:59"),
    deadline_passed: false,
    answer: null,
    answered_at: null,
    booked: null,
    attachment_count: 0,
    can_answer: true,
    answer_options: ["accepted", "declined"],
    participants: { max: 60, taken: 41, free: 19, adult_count: null, child_count: null },
    series: null,
    meeting: null,
    children: [],
    private: false,
    deleted: false,
  },
};

/** Returns the children with what is unread read through their entries too. */
export function seeingUnread(children: readonly Child[]): Child[] {
  return children.map((child) => ({ ...child, reads: [...child.reads, "unread"] }));
}

/** Returns a thing to bring, as Aula Connect sends it: for the day, holding nothing, unchanged. */
export function packItem(name: string, more: Partial<PackItem> = {}): PackItem {
  const subject = more.subject ?? null;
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

/** Returns a thing of the family's, as Aula Connect lists it, its icon settable unless told. */
export function packThing(name: string, icon: string | null, settable = true): PackThing {
  return { name, key: thingKeyOf(name), icon, icon_settable: settable };
}

/** Returns a change made by Lise from `from` alone: slippers ("Indesko") in place of shoes ("Sko") in the PE bag. */
export function packChange(id: string, more: Partial<PackChange> = {}): PackChange {
  return {
    id,
    children: [1001],
    from: "2026-10-30",
    to: "2026-10-30",
    until: more.to === undefined ? "2026-10-30" : more.to,
    kind: "replace",
    where: { kind: "thing", name: "Idrætstaske" },
    thing: "Indesko",
    replaces: "Sko",
    icon: null,
    author: "Lise Testesen",
    created: "2026-10-28T19:00:00+01:00",
    ...more,
    thing_key: more.thing_key ?? (more.thing === null ? null : thingKeyOf(more.thing ?? "Indesko")),
    replaces_key:
      more.replaces_key ?? (more.replaces === null ? null : thingKeyOf(more.replaces ?? "Sko")),
  };
}

/** Returns a child's data with `items` to bring on `day`, for the children `ids` alone where given. */
export function packOn(
  data: (child: Child) => WeekData,
  day: string,
  items: readonly PackItem[],
  ids?: readonly number[],
): (child: Child) => WeekData {
  return (child) => {
    const week = data(child);
    return ids === undefined || ids.includes(child.child_id)
      ? { ...week, pack: { ...week.pack, [day]: [...items] } }
      : week;
  };
}
