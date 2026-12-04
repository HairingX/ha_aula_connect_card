/**
 * The overview of what is unread: Aula's areas, each with how many of its items are unread, the
 * part of Aula whose notifications Aula clears with it, and where each item's window is.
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
import { unreadPosts, unreadThreads, unseenPictures } from "./unread.ts";

/** A part of Aula whose notifications Aula's "Ryd notifikationer fra" clears at once. */
export type AulaPart = "calendar" | "presence" | "messages" | "overview" | "gallery" | "documents";

/** An area of Aula as the overview shows it. */
export interface Area {
  /** The kind of what is unread. */
  readonly kind: UnreadKind;
  /** Its name in the page's address, `?omraade=`. */
  readonly slug: string;
  /** Its name. */
  readonly name: TextKey;
  /** What an item of it is called where Aula tells no title. */
  readonly item: TextKey;
  /** The part of Aula its notifications are cleared with; undefined where Aula clears none. */
  readonly part: AulaPart | undefined;
}

const area = (
  kind: UnreadKind,
  slug: string,
  name: TextKey,
  item: TextKey,
  part: AulaPart | undefined,
): Area => ({ kind, slug, name, item, part });

const AREAS: Readonly<Record<UnreadKind, Area>> = {
  calendar: area("calendar", "kalender", "areaCalendar", "itemEvent", "calendar"),
  schedule: area("schedule", "skema", "areaSchedule", "itemSchedule", undefined),
  presence: area("presence", "komme-gaa", "areaPresence", "itemPresence", "presence"),
  messages: area("messages", "beskeder", "areaMessages", "itemThread", "messages"),
  posts: area("posts", "overblik", "areaOverview", "itemPost", "overview"),
  pictures: area("pictures", "galleri", "areaGallery", "itemPictures", "gallery"),
  documents: area("documents", "dokumenter", "areaDocuments", "itemDocument", "documents"),
  administration: area(
    "administration",
    "administration",
    "areaAdministration",
    "itemAdministration",
    undefined,
  ),
  file_scanning: area(
    "file_scanning",
    "filscanning",
    "areaFileScanning",
    "itemFileScanning",
    "overview",
  ),
};

/** The name of each part of Aula, as Aula's portal names it. */
export const PARTS: Readonly<Record<AulaPart, TextKey>> = {
  calendar: "areaCalendar",
  presence: "areaPresence",
  messages: "areaMessages",
  overview: "areaOverview",
  gallery: "areaGallery",
  documents: "areaDocuments",
};

/** Returns an area by its kind. */
export function areaOf(kind: UnreadKind): Area {
  return AREAS[kind];
}

/** Returns the area the page's address names by its slug; undefined for none. */
export function areaNamed(slug: string | null): Area | undefined {
  return Object.values(AREAS).find((each) => each.slug === slug);
}

/**
 * Returns how many of an area's items are unread: each post once, each picture once, each thread
 * unread by its own read mark, and each other item once.
 */
export function unreadCount(unread: Unread, kind: UnreadKind): number {
  switch (kind) {
    case "posts":
      return unreadPosts(unread);
    case "pictures":
      return unseenPictures(unread);
    case "messages":
      return unreadThreads(unread).size;
    default:
      return unread[kind].length;
  }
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
 * Returns how many unread notifications clearing `kind`'s part of Aula clears, or every part's
 * with none: the items of each kind in it, the messages' as `messages` says where it is known.
 */
export function clearedCount(
  unread: Unread,
  kind: UnreadKind | undefined,
  messages: number,
): number {
  const part = kind === undefined ? undefined : areaOf(kind).part;
  return UNREAD_KINDS.filter((each) => {
    const other = areaOf(each).part;
    return other !== undefined && (part === undefined || other === part);
  }).reduce((sum, each) => sum + (each === "messages" ? messages : unread[each].length), 0);
}

/** Tells whether clearing `kind`'s part of Aula, or every part with none, clears the messages. */
export function clearsMessages(kind: UnreadKind | undefined): boolean {
  return kind === undefined || kind === "messages";
}

// A repeating event's window is named by the occurrence the notification names too.
function occurring(id: number, event: NotificationItem["event"]): string {
  const occurrence = event?.details.series?.occurrence;
  return occurrence ? `${String(id)}-${occurrence}` : String(id);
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
        ? to(paths.news, `opslag-${String(item.post_id)}`)
        : undefined;
    case "pictures":
      return item.album_id !== null && reads.has("gallery")
        ? to(paths.gallery, `album-${String(item.album_id)}`)
        : undefined;
    case "messages":
      return item.thread_id !== null && reads.has("messages")
        ? to(paths.messages, `traad-${String(item.thread_id)}`)
        : undefined;
    case "presence":
      return item.response_id !== null
        ? to(paths.absence, `anmodning-${String(item.response_id)}`)
        : undefined;
    default:
      return item.event_id !== null
        ? to(paths.week, `begivenhed-${occurring(item.event_id, item.event)}`)
        : undefined;
  }
}
