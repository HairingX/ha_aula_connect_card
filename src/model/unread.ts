/**
 * The counts of what is unread, from what Aula Connect says its notifications leave unread to a
 * login's guardian, and from nothing else: no list is read to count.
 *
 * @packageDocumentation
 */

import type { Unread } from "../core/types.ts";

/** Returns how many posts are unread: each post once, however many of its notifications wait. */
export function unreadPosts(unread: Unread | undefined): number {
  return new Set(unread?.posts.flatMap((item) => item.post_id ?? [])).size;
}

/** Returns how many pictures and videos are unseen, each once. */
export function unseenPictures(unread: Unread | undefined): number {
  return new Set(unread?.pictures.flatMap((item) => item.media_ids)).size;
}

/** Returns the ids of the threads unread by their own read mark. */
export function unreadThreads(unread: Unread | undefined): ReadonlySet<number> {
  return new Set(unread?.messages.flatMap((item) => item.thread_id ?? []));
}
