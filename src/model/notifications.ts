/**
 * The overview of what is unread: Aula's areas, each with how many of its items are unread, what
 * clearing its notifications clears, and where each item's window is.
 *
 * @packageDocumentation
 */

import type { TextKey } from "../core/i18n.ts";
import {
  UNREAD_KINDS,
  type NotificationItem,
  type Read,
  type Unread,
  type UnreadKind,
} from "../core/types.ts";
import type { NotificationKinds } from "../core/limits.ts";
import { eventKey } from "./days.ts";

/** An area of Aula as the overview shows it. */
export interface Area {
  /** The kind of what is unread. */
  readonly kind: UnreadKind;
  /** Its name in the page's address, `?area=`. */
  readonly slug: string;
  /** Its name. */
  readonly name: TextKey;
  /** What an item of it is called where Aula tells no title. */
  readonly item: TextKey;
}

const area = (kind: UnreadKind, slug: string, name: TextKey, item: TextKey): Area => ({
  kind,
  slug,
  name,
  item,
});

const AREAS: Readonly<Record<UnreadKind, Area>> = {
  calendar: area("calendar", "calendar", "areaCalendar", "itemEvent"),
  schedule: area("schedule", "schedule", "areaSchedule", "itemSchedule"),
  presence: area("presence", "presence", "areaPresence", "itemPresence"),
  messages: area("messages", "messages", "areaMessages", "itemThread"),
  posts: area("posts", "posts", "areaOverview", "itemPost"),
  pictures: area("pictures", "pictures", "areaGallery", "itemPictures"),
  documents: area("documents", "documents", "areaDocuments", "itemDocument"),
  administration: area(
    "administration",
    "administration",
    "areaAdministration",
    "itemAdministration",
  ),
  file_scanning: area("file_scanning", "file-scanning", "areaFileScanning", "itemFileScanning"),
};

/** Returns an area by its kind. */
export function areaOf(kind: UnreadKind): Area {
  return AREAS[kind];
}

/** Returns the area the page's address names by its slug; undefined for none. */
export function areaNamed(slug: string | null): Area | undefined {
  return Object.values(AREAS).find((each) => each.slug === slug);
}

/** Returns how many of an area's items are unread, as Aula Connect counts them. */
export function unreadCount(unread: Unread, kind: UnreadKind): number {
  return unread.counts[kind];
}

/** An area with how many of its items are unread. */
export interface AreaCount {
  /** The area. */
  readonly area: Area;
  /** How many of its items are unread. */
  readonly count: number;
}

/** Returns the areas with something unread, in Aula's order, each with how many. */
export function areaCounts(unread: Unread): AreaCount[] {
  return UNREAD_KINDS.map((kind) => ({
    area: areaOf(kind),
    count: unreadCount(unread, kind),
  })).filter((item) => item.count > 0);
}

/**
 * Returns the kinds clearing `kind`'s notifications clears, or every clearable kind's with none, as
 * Aula Connect tells them.
 */
export function clearedKinds(kinds: NotificationKinds, kind: UnreadKind | undefined): UnreadKind[] {
  return kind === undefined
    ? UNREAD_KINDS.filter((each) => kinds[each].clearable)
    : UNREAD_KINDS.filter((each) => kinds[kind].clears.includes(each));
}

/**
 * Returns how many unread notifications clearing `kind`'s, or every clearable kind's, clears: the
 * count of each kind cleared, the messages' as `messages` says.
 */
export function clearedCount(
  unread: Unread,
  kinds: NotificationKinds,
  kind: UnreadKind | undefined,
  messages: number,
): number {
  return clearedKinds(kinds, kind).reduce(
    (sum, each) => sum + (each === "messages" ? messages : unread.counts[each]),
    0,
  );
}

/**
 * Returns where an item's window is: the dashboard's page and the window's address, as a path
 * relative to the dashboard; undefined where it has none, or the user may not read it there.
 */
export function itemPath(
  item: NotificationItem,
  kind: UnreadKind,
  reads: ReadonlySet<Read>,
  paths: Readonly<Record<"news" | "gallery" | "messages" | "week" | "absence", string>>,
): string | undefined {
  const to = (path: string, window: string): string => `${path}?aula=${window}`;
  switch (kind) {
    case "posts":
      return item.post_id !== null && reads.has("news")
        ? to(paths.news, `post-${String(item.post_id)}`)
        : undefined;
    case "pictures":
      return item.album_id !== null && reads.has("gallery")
        ? to(paths.gallery, `album-${String(item.album_id)}`)
        : undefined;
    case "messages":
      return item.thread_id !== null && reads.has("messages")
        ? to(paths.messages, `thread-${String(item.thread_id)}`)
        : undefined;
    case "presence":
      return item.vacation_request_id !== null
        ? to(paths.absence, `request-${String(item.vacation_request_id)}`)
        : undefined;
    default:
      return item.event_id !== null
        ? to(paths.week, `event-${eventKey({ id: item.event_id, occurrence: item.occurrence })}`)
        : undefined;
  }
}
