/**
 * Made-up data of the cards that act for the family: the children's day as it is now, their
 * pictures, the threads to the teachers, vacations and vacation requests.
 *
 * @packageDocumentation
 */

import type { Child, HassEntity, ThreadList } from "../../src/core/types.ts";
import { CHILDREN, EVENT_DETAILS } from "./week.ts";
import { unreadCounts, wireEvent, type Wire } from "./wire.ts";
import type { TodayTold } from "./days.ts";

/** The address of an attached file, as Aula Connect signs it. */
export function fileAt(key: string): string {
  return `/api/aula_connect/file/entry-a/${key}?authSig=x`;
}

/** The address of the picture of the person whose first name is `name`, as Aula Connect signs it. */
export function faceAt(name: string): string {
  return fileAt(`face${name}`);
}

/** What is attached to a message as `aula_connect/thread/get` answers it, nothing said of it empty. */
export function attachedOf(fields: Record<string, unknown>): Record<string, unknown> {
  return {
    kind: "file",
    url: null,
    thumbnail: null,
    format: "file",
    file: null,
    preview: null,
    ...fields,
  };
}

const [IDA_CHILD] = CHILDREN as [Child, Child];

/** Ida and Oskar as a second guardian's entry has them. */
export const SECOND_ENTRY: readonly Child[] = CHILDREN.map((child) => ({
  ...child,
  entry_id: "entry-b",
  guardian: "Peter Testesen",
}));

/** A drawn face, in a colour, as a data address: no real child's picture. */
export function drawnFace(color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${color}"/><circle cx="32" cy="26" r="13" fill="#f2d3b3"/><rect x="14" y="44" width="36" height="20" rx="10" fill="#7d8fb3"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** The children's pictures, and a person standing in for Ida. */
export const STATES: Readonly<Record<string, HassEntity>> = {
  "image.ida_testesen": {
    state: "2026-10-01T08:00:00+00:00",
    attributes: { entity_picture: drawnFace("#e8d9c5"), friendly_name: "Ida Testesen" },
  },
  "image.oskar_testesen": {
    state: "2026-10-01T08:00:00+00:00",
    attributes: { entity_picture: drawnFace("#cfe0d0"), friendly_name: "Oskar Testesen" },
  },
  "person.lille_ida": {
    state: "home",
    attributes: { entity_picture: drawnFace("#d7d2ea"), friendly_name: "Lille Ida" },
  },
};

/** Ida's and Oskar's day as it is now: Ida in after-school care, Oskar on his way. */
export function todayOf(child: Child): TodayTold {
  return child.child_id === IDA_CHILD.child_id
    ? {
        presence: {
          status: "present",
          check_in: "07:05",
          check_out: null,
          planned_entry: "07:00",
          planned_exit: "15:30",
          exit_with: "Mor",
        },
        sick: { route: "aula", sick_today: false, since: null, wrote_yesterday: false },
        vacation_requests_pending: 0,
      }
    : {
        presence: {
          status: "not_present",
          check_in: null,
          check_out: null,
          planned_entry: "07:45",
          planned_exit: "14:30",
          exit_with: null,
        },
        sick: { route: "aula", sick_today: false, since: null, wrote_yesterday: false },
        vacation_requests_pending: 1,
      };
}

/** Ida's and Oskar's day once both have gone home: Ida at 15:10, Oskar at 14:35. */
export function goneHomeOf(child: Child): TodayTold {
  const day = todayOf(child);
  const ida = child.child_id === IDA_CHILD.child_id;
  return {
    ...day,
    presence: {
      ...day.presence,
      status: "checked_out",
      check_in: ida ? "07:05" : "07:50",
      check_out: ida ? "15:10" : "14:35",
    },
  };
}

/** A thread as Aula Connect sends it, every key told: what `fields` gives, else nothing. */
export function threadOf(fields: Record<string, unknown>): Record<string, unknown> {
  return {
    id: 0,
    subject: "",
    time: "2026-10-01T08:00:00+00:00",
    text: null,
    read: true,
    sensitive: false,
    child_ids: [],
    started_by: null,
    can_reply: true,
    participants: [],
    ...fields,
  };
}

/** The threads a family can write to Ida's teachers in, the newest first. */
export const THREADS = {
  threads: [
    threadOf({
      id: 501,
      subject: "Sygdom 3.B",
      time: "2026-10-20T07:30:00+00:00",
      child_ids: [1001],
      started_by: "Karen Lund",
      participants: ["Karen Lund"],
    }),
    threadOf({
      id: 502,
      subject: "Ugebrev",
      time: "2026-10-16T12:00:00+00:00",
      child_ids: [1001],
      started_by: "Karen Lund",
      can_reply: false,
      participants: ["Karen Lund", "Bo Holm"],
    }),
  ],
  remembered: { thread_id: 501, stale: false },
};

/** `THREADS` as the cards read it. */
export const READ_THREADS: ThreadList = {
  threads: [
    {
      thread_id: 501,
      subject: "Sygdom 3.B",
      last_activity: "2026-10-20T07:30:00+00:00",
      employees: ["Karen Lund"],
      can_reply: true,
    },
    {
      thread_id: 502,
      subject: "Ugebrev",
      last_activity: "2026-10-16T12:00:00+00:00",
      employees: ["Karen Lund", "Bo Holm"],
      can_reply: false,
    },
  ],
  remembered: 501,
  remembered_stale: false,
};

/** The vacations registered for Oskar. */
export const VACATIONS = {
  vacations: [
    {
      id: 71,
      start: "2026-12-21",
      end: "2026-12-24",
      comment: "Til bedsteforældre",
      editable: true,
    },
    { id: 72, start: "2026-10-01", end: "2026-10-03", comment: "", editable: true },
    { id: 73, start: "2026-10-29", end: "2026-10-31", comment: "", editable: false },
  ],
};

/** The vacation requests to Oskar: the Christmas holiday awaiting an answer, and the winter one answered. */
export const REQUESTS = {
  vacation_requests: [
    {
      id: 91,
      title: "Juleferie",
      start: "2026-12-21",
      end: "2026-12-24",
      deadline: "2026-11-20",
      deadline_passed: false,
      missing_answer: true,
      note: "Giv besked om, hvilke dage jeres barn kommer i SFO.",
      times_required: true,
      days: [
        { date: "2026-12-21", is_coming: null, entry: null, exit: null },
        { date: "2026-12-22", is_coming: null, entry: null, exit: null },
        { date: "2026-12-23", is_coming: null, entry: null, exit: null },
      ],
    },
    {
      id: 92,
      title: "",
      start: "2027-02-15",
      end: "2027-02-17",
      deadline: null,
      deadline_passed: false,
      missing_answer: false,
      note: "",
      times_required: false,
      days: [
        { date: "2027-02-15", is_coming: true, entry: null, exit: null },
        { date: "2027-02-16", is_coming: false, entry: null, exit: null },
      ],
    },
  ],
};

/**
 * The news feed's made-up posts, the newest first: one new and important for both children, one
 * with files for Ida, one for Oskar.
 */
export const POSTS = {
  posts: [
    {
      id: 9001,
      title: "Juleklip for hele skolen fredag",
      html: "<p>Kære forældre</p><p>Fredag klipper hele skolen julepynt i 3. og 4. lektion. Husk en saks og gerne lidt glanspapir.</p><p>Hilsen kontoret</p>",
      time: "2026-10-28T09:15:00+01:00",
      unread: true,
      important: true,
      important_start: "2026-10-28",
      important_end: "2026-10-31",
      author: "Kontoret",
      author_picture: null,
      institution_name: "Bakkedal Skole",
      groups: ["Hele skolen"],
      comment_count: 0,
      attachments: [],
      child_ids: [1001, 1002],
    },
    {
      id: 9002,
      title: "Kor for 3.-5. klasse",
      html: "<p>Vil dit barn synge i kor? Vi øver tirsdage efter skole i musiklokalet.</p>",
      time: "2026-10-27T14:02:00+01:00",
      unread: true,
      important: false,
      important_start: null,
      important_end: null,
      author: "Mette Juhl",
      author_picture: faceAt("Mette"),
      institution_name: "Bakkedal Skole",
      groups: ["3.B", "4.A", "5.A"],
      comment_count: 2,
      attachments: [
        {
          name: "tilmelding.pdf",
          url: "https://files.example.org/tilmelding.pdf",
          thumbnail: null,
          media: false,
          format: "pdf",
          file: fileAt("a1"),
          preview: null,
        },
      ],
      child_ids: [1001],
    },
    {
      id: 9003,
      title: "Skolefoto torsdag",
      html: "<p>Fotografen kommer torsdag. Børnene skal ikke medbringe noget.</p>",
      time: "2026-10-20T08:00:00+02:00",
      unread: false,
      important: false,
      important_start: null,
      important_end: null,
      author: "Karen Lund",
      author_picture: faceAt("Karen"),
      institution_name: "Bakkedal Skole",
      groups: ["3.B"],
      comment_count: 0,
      attachments: [],
      child_ids: [1002],
    },
  ],
};

const HOURS_WEEK = [
  ["06:30", "17:00"],
  ["06:30", "17:00"],
  ["06:30", "17:00"],
  ["06:30", "17:00"],
  ["06:30", "16:00"],
] as const;

/**
 * The school's made-up hours for the week of Thursday 29 October 2026 and the next: open on
 * weekdays, shorter on Fridays, closed for a planning day on Friday 6 November.
 */
export const OPENING_HOURS = {
  closed_days: [
    { name: "Efterårsferie", start: "2026-10-12", end: "2026-10-17" },
    { name: "Juleferie", start: "2026-12-21", end: "2027-01-04" },
    { name: "Planlægningsdag", start: "2026-11-06", end: "2026-11-07" },
    { name: "Vinterferie", start: "2027-02-15", end: "2027-02-20" },
    { name: "Påskeferie", start: "2027-03-25", end: "2027-03-30" },
    { name: "Grundlovsdag", start: "2027-06-05", end: "2027-06-06" },
  ],
  days: Array.from({ length: 14 }, (_, n) => {
    const date = new Date(Date.UTC(2026, 9, 26 + n)).toISOString().slice(0, 10);
    const hours = HOURS_WEEK[n % 7];
    const closed = !hours || date === "2026-11-06";
    return {
      date,
      closed,
      open: closed ? null : hours[0],
      close: closed ? null : hours[1],
    };
  }),
};

/**
 * A made-up picture: a coloured square with a shape, as a data address; at `size`, its width and
 * height, as a file is, else at no size of its own.
 */
export function picture(hue: number, shape = "circle", size?: [number, number]): string {
  const drawn =
    shape === "circle"
      ? `<circle cx="60" cy="50" r="22" fill="hsl(${String(hue)},60%,85%)"/>`
      : `<path d="M10 80 L45 35 L70 65 L85 48 L110 80 Z" fill="hsl(${String(hue)},45%,35%)"/>`;
  const sized = size ? ` width="${String(size[0])}" height="${String(size[1])}"` : "";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"${sized} viewBox="0 0 120 90"><rect width="120" height="90" fill="hsl(${String(hue)},55%,60%)"/>${drawn}</svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** Three made-up albums, the newest with two new pictures. */
export const ALBUMS = {
  albums: [
    {
      id: 701,
      title: "Udflugt til skoven",
      description: "3.B var i skoven og så på svampe.",
      time: "2026-10-28T13:00:00+01:00",
      creator: { name: "Karen Lund", role: "teacher" },
      creator_picture: faceAt("Karen"),
      thumbnails: [picture(120, "hills")],
      unseen_count: 2,
    },
    {
      id: 702,
      title: "Motionsdag",
      description: "",
      time: "2026-10-16T12:00:00+02:00",
      creator: { name: "Bo Holm", role: null },
      creator_picture: null,
      thumbnails: [picture(30)],
      unseen_count: 0,
    },
    {
      id: 703,
      title: "Skolefoto",
      description: "",
      time: null,
      creator: null,
      creator_picture: null,
      thumbnails: [],
      unseen_count: 0,
    },
  ],
};

/** A picture as `aula_connect/album/get` answers it, with every key the fields leave out empty. */
export function mediaOf(fields: Record<string, unknown>): Record<string, unknown> {
  return {
    video: false,
    title: null,
    description: null,
    time: null,
    thumbnail: null,
    large: null,
    url: null,
    file: fields.url ?? null,
    by: null,
    tagged: [],
    child_ids: [],
    unseen: false,
    ...fields,
  };
}

/** The first album's pictures and a video, two of them unseen, Ida tagged in the first. */
export const ALBUM = {
  album: ALBUMS.albums[0],
  media_count: 5,
  more: false,
  media: [
    { hue: 120, shape: "hills", video: false, isUnread: true, tags: [1001] },
    { hue: 200, shape: "circle", video: false, isUnread: true, tags: [] },
    { hue: 90, shape: "hills", video: true, isUnread: false, tags: [] },
    { hue: 45, shape: "circle", video: false, isUnread: false, tags: [1001, 1002] },
    { hue: 160, shape: "hills", video: false, isUnread: false, tags: [] },
  ].map(({ hue, shape, video, isUnread, tags }, index) => ({
    id: 801 + index,
    video,
    title: index === 0 ? "Skovtur" : null,
    description: index === 0 ? "Svampe ved søen" : null,
    time: "2026-10-28T12:00:00+01:00",
    thumbnail: picture(hue, shape),
    large: picture(hue, shape),
    // The file is the picture at the size it was taken.
    url: video ? "https://media.example/video.mp4" : picture(hue, shape, [2400, 1800]),
    file: video ? fileAt("c3") : picture(hue, shape, [2400, 1800]),
    by: index === 0 ? "Karen Lund" : null,
    tagged: index === 3 ? ["Ida Testesen", "Oskar Testesen", "Bo Sample"] : [],
    child_ids: tags,
    unseen: isUnread,
  })),
};

/** Three made-up threads: one unread about Ida, one read about both, one marked sensitive. */
export const MESSAGE_THREADS = {
  threads: [
    threadOf({
      id: 601,
      subject: "Tur til skoven fredag",
      time: "2026-10-29T08:15:00+01:00",
      text: "<p>Husk gummistøvler og madpakke.</p>",
      read: false,
      child_ids: [1001],
      started_by: "Karen Lund",
      participants: ["Karen Lund"],
    }),
    threadOf({
      id: 602,
      subject: "Forældremøde 3.B",
      time: "2026-10-27T16:00:00+01:00",
      text: "<p>Tak for i aftes.</p>",
      child_ids: [1001, 1002],
      participants: ["Karen Lund"],
    }),
    threadOf({
      id: 603,
      subject: "Samtale",
      time: "2026-10-20T10:00:00+02:00",
      sensitive: true,
      child_ids: [1002],
      started_by: "Bo Holm",
      participants: ["Bo Holm"],
    }),
  ],
  more: false,
};

/** The first thread's messages, the newest first: the teacher, the guardian, another guardian. */
export const THREAD_MESSAGES = {
  thread: {
    id: 601,
    subject: "Tur til skoven fredag",
    read: false,
    // Marked unread in Aula after it was read to its newest message: no line of where unread starts.
    last_read: "m4",
    child_ids: [1001],
  },
  messages: [
    {
      id: "m4",
      kind: "message",
      time: "2026-10-29T08:15:00+01:00",
      html: "<p>Husk gummistøvler og madpakke.</p>",
      from: { name: "Karen Lund", role: "employee", own: false, picture: faceAt("Karen") },
      attachments: [],
    },
    {
      id: "m3",
      kind: "message",
      time: "2026-10-28T19:30:00+01:00",
      html: "<p>Skal de have regntøj med?</p>",
      from: { name: "Mette Jensen", role: "guardian", own: false, picture: null },
      attachments: [],
    },
    {
      id: "m2",
      kind: "recipients_added",
      time: "2026-10-28T12:00:00+01:00",
      html: "",
      from: { name: null, role: "", own: false, picture: null },
      attachments: [],
    },
    {
      id: "m1",
      kind: "message",
      time: "2026-10-28T11:00:00+01:00",
      html: "<p>Vi glæder os.</p>",
      from: { name: "Lise Testesen", role: "guardian", own: true, picture: null },
      attachments: [],
    },
  ],
};

/** Two made-up groups: Ida's class, and the after-school club both children are in. */
export const CONTACT_GROUPS = {
  contact_groups: [
    { id: 61, name: "3.B", default: true, child_ids: [1001] },
    { id: 62, name: "SFO Myretuen", default: false, child_ids: [1001, 1002] },
  ],
};

const NOT_SHOWN = {
  address: null,
  home_phone: null,
  mobile_phone: null,
  work_phone: null,
  email: null,
};

// A made-up father who shows every way to reach him but his home phone.
const SAM = {
  id: 41,
  name: "Sam Sample",
  first_name: "Sam",
  relation: "Far",
  address: "Skolevej 1, 1234 Byen",
  home_phone: null,
  mobile_phone: "12 34 56 78",
  work_phone: "87 65 43 21",
  email: "sam@example.org",
  picture: faceAt("Sam"),
};

/**
 * Made-up children of Ida's class with their guardians: two siblings with the same father, and a
 * child with a guardian Aula tells no relation of and one who shows no way to reach them.
 */
export const CONTACTS = {
  contact_group: { id: 61, name: "3.B" },
  children: [
    {
      id: 53,
      own: false,
      name: "Alma Hansen",
      first_name: "Alma",
      picture: faceAt("Alma"),
      guardians: [
        {
          id: 42,
          name: "Kim Hansen",
          first_name: "Kim",
          relation: "",
          ...NOT_SHOWN,
          home_phone: "11 22 33 44",
          picture: faceAt("Kim"),
        },
        {
          id: 43,
          name: "Ulla Ukendt",
          first_name: "Ulla",
          relation: "Mor",
          ...NOT_SHOWN,
          picture: null,
        },
      ],
    },
    {
      id: 51,
      own: false,
      name: "Bo Sample",
      first_name: "Bo",
      picture: faceAt("Bo"),
      guardians: [SAM],
    },
    { id: 54, own: false, name: "Ea Enlig", first_name: "Ea", picture: null, guardians: [] },
    {
      id: 1001,
      own: true,
      name: "Ida Testesen",
      first_name: "Ida",
      picture: faceAt("Ida"),
      guardians: [
        {
          id: 44,
          name: "Lene Testesen",
          first_name: "Lene",
          relation: "Mor",
          ...NOT_SHOWN,
          picture: null,
        },
      ],
    },
    { id: 52, own: false, name: "Mo Sample", first_name: "", picture: null, guardians: [SAM] },
  ],
};

/** An item of what is unread, about nothing unless told. */
export function unreadItem(
  key: string,
  about: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    key,
    event_type: null,
    child_id: null,
    event_id: null,
    vacation_request_id: null,
    post_id: null,
    thread_id: null,
    album_id: null,
    media_ids: [],
    common_file_id: null,
    document_id: null,
    ...about,
  };
}

/** What `aula_connect/unread/subscribe` sends where only the kinds of `kinds` have anything unread. */
export function unreadWith(kinds: Record<string, unknown[]>): {
  unread: Record<string, unknown[]>;
  counts: Record<string, number>;
} {
  return counted({
    calendar: [],
    schedule: [],
    presence: [],
    messages: [],
    posts: [],
    pictures: [],
    documents: [],
    administration: [],
    file_scanning: [],
    ...kinds,
  });
}

/** Returns what `aula_connect/unread/subscribe` sends of what is unread, counted as Aula Connect counts it. */
export function counted<T extends Record<string, unknown[]>>(
  unread: T,
): { unread: T; counts: Record<string, number> } {
  return { unread, counts: unreadCounts(unread) };
}

/**
 * What is unread as the posts, albums and threads above have it: two posts, the first album's
 * two pictures, and the first thread.
 */
export const UNREAD = counted({
  calendar: [],
  schedule: [],
  presence: [],
  messages: [unreadItem("601", { thread_id: 601 })],
  posts: [
    unreadItem("1:9001", { event_type: "post_shared_with_me", post_id: 9001 }),
    unreadItem("1:9002", { event_type: "post_shared_with_me", post_id: 9002 }),
    unreadItem("2:9002", { event_type: "post_shared_with_me", post_id: 9002 }),
  ],
  pictures: [
    unreadItem("3:801", { event_type: "new_media", album_id: 701, media_ids: [801, 802] }),
  ],
  documents: [],
  administration: [],
  file_scanning: [],
});

/**
 * What is unread in every area the overview of what is unread shows: the posts, pictures and
 * thread of `UNREAD`, and a parents' meeting, a change of the timetable, a vacation request and a
 * document.
 */
export const EVERY_UNREAD = counted({
  ...UNREAD.unread,
  calendar: [
    unreadItem("5:4711", {
      event_type: "invited_to_school_home_meeting",
      event_id: 4711,
      child_id: 1001,
    }),
  ],
  schedule: [unreadItem("6:1", { event_type: "substitute_added", child_id: 1001 })],
  presence: [
    unreadItem("7:91", {
      event_type: "vacation_response_required",
      vacation_request_id: 91,
      child_id: 1002,
    }),
  ],
  documents: [
    unreadItem("8:31", { event_type: "new_or_updated_secure_document", document_id: 31 }),
  ],
});

/** How many notifications of messages are unread, as the overview's items of them tell it. */
export const MESSAGE_NOTIFICATIONS = 2;

/** A notification as `aula_connect/notification/list` lists it, every key told. */
export function notificationOf(
  item: Record<string, unknown>,
  told: Record<string, unknown> = {},
): Record<string, unknown> {
  const media = Array.isArray(item.media_ids) ? item.media_ids.length : 0;
  const notification: Record<string, unknown> = {
    ...item,
    time: null,
    title: null,
    event: null,
    occurrence: null,
    unseen_count: item.album_id === null || item.album_id === undefined ? 0 : Math.max(media, 1),
    vacation_request: null,
    thread: null,
    ...told,
  };
  return {
    ...notification,
    event: notification.event === null ? null : wireEvent(notification.event as Wire),
  };
}

/** What `aula_connect/notification/list` answers of each kind of `EVERY_UNREAD`. */
export function notificationItems(message: Record<string, unknown>): unknown {
  const kind = String(message.kind);
  const at = (time: string): string => `2026-10-${time}+01:00`;
  const items: Record<string, unknown[]> = {
    calendar: [
      notificationOf(
        unreadItem("5:4711", {
          event_type: "invited_to_school_home_meeting",
          event_id: 4711,
          child_id: 1001,
        }),
        {
          time: at("19T08:12:00"),
          title: "Skole-hjem-samtaler 3.B",
          event: EVENT_DETAILS[4711],
        },
      ),
    ],
    schedule: [
      notificationOf(unreadItem("6:1", { event_type: "substitute_added", child_id: 1001 }), {
        time: at("29T07:40:00"),
      }),
    ],
    presence: [
      notificationOf(
        unreadItem("7:91", {
          event_type: "vacation_response_required",
          vacation_request_id: 91,
          child_id: 1002,
        }),
        {
          time: at("26T12:00:00"),
          vacation_request: {
            id: 91,
            child_id: 1002,
            title: "Juleferie",
            start: "2026-12-21",
            end: "2026-12-24",
            deadline: "2026-11-20",
            missing_answer: true,
          },
        },
      ),
    ],
    messages: [
      notificationOf(unreadItem("601", { thread_id: 601 }), {
        time: at("28T15:02:00"),
        thread: MESSAGE_THREADS.threads[0],
      }),
    ],
    posts: [
      notificationOf(unreadItem("1:9001", { event_type: "post_shared_with_me", post_id: 9001 }), {
        time: at("28T09:00:00"),
        title: "Juleklip for hele skolen fredag",
      }),
      notificationOf(unreadItem("1:9002", { event_type: "post_shared_with_me", post_id: 9002 }), {
        time: at("27T13:30:00"),
        title: "Kor for 3.-5. klasse",
      }),
    ],
    pictures: [
      notificationOf(
        unreadItem("3:801", {
          event_type: "new_media",
          album_id: 701,
          media_ids: [801, 802],
        }),
        { time: at("28T13:00:00"), title: "Udflugt til skoven", unseen_count: 2 },
      ),
    ],
    documents: [
      notificationOf(
        unreadItem("8:31", { event_type: "new_or_updated_secure_document", document_id: 31 }),
        { time: at("22T10:00:00") },
      ),
    ],
  };
  return {
    kind,
    notifications: items[kind] ?? [],
    message_notification_count: kind === "messages" ? MESSAGE_NOTIFICATIONS : null,
  };
}

/** Each kind of what is unread as Aula Connect tells it in `aula_connect/info`. */
export const NOTIFICATION_KINDS = {
  calendar: { clearable: true, clears: ["calendar"] },
  schedule: { clearable: false, clears: [] },
  presence: { clearable: true, clears: ["presence"] },
  messages: { clearable: true, clears: ["messages"] },
  posts: { clearable: true, clears: ["posts", "file_scanning"] },
  pictures: { clearable: true, clears: ["pictures"] },
  documents: { clearable: true, clears: ["documents"] },
  administration: { clearable: false, clears: [] },
  file_scanning: { clearable: true, clears: ["posts", "file_scanning"] },
} as const;
