/**
 * The gallery: the albums of every login the children are read through, each once, in Aula's
 * order, with how many of their pictures are unseen.
 *
 * @packageDocumentation
 */

import { dayOf, instant } from "../core/dates.ts";
import type { Album, Child, Day } from "../core/types.ts";

/** An album as the gallery shows it. */
export interface GalleryItem {
  /** The album as Aula Connect gives it. */
  readonly album: Album;
  /** The day it was made, in the time zone shown; null where Aula does not say. */
  readonly day: Day | null;
  /** How many of its pictures a guardian has not seen. */
  readonly unread: number;
  /** A login it was read through, as one of its children. */
  readonly entry: Child;
  /** The logins whose guardian has not seen its pictures, each as one of its children. */
  readonly from: readonly Child[];
}

/** The gallery. */
export interface GalleryView {
  /** The albums, in Aula's order: those with the newest pictures first. */
  readonly items: readonly GalleryItem[];
  /** How many pictures are unseen, in all. */
  readonly unread: number;
  /** Whether a login's albums are still on their way, and none has come. */
  readonly loading: boolean;
  /** Why a login's albums could not be read. */
  readonly errors: readonly unknown[];
}

/** What came of one login's albums. */
export interface AlbumsLoad {
  /** The login, as one of its children. */
  readonly entry: Child;
  /** The albums that came; undefined until some have. */
  readonly data: readonly Album[] | undefined;
  /** Why the last request failed. */
  readonly error: unknown;
  /** Whether a request is on its way. */
  readonly loading: boolean;
}

/**
 * Returns the gallery of the logins' albums: an album two logins share once, with the most unseen
 * pictures either says, in the order Aula sends them, the first login's first. Aula does not tell
 * when an album's newest picture came, so the logins' lists are kept as they are, never sorted.
 */
export function galleryView(loads: readonly AlbumsLoad[], zone: string): GalleryView {
  const byId = new Map<number, GalleryItem>();
  for (const load of loads) {
    for (const album of load.data ?? []) {
      const known = byId.get(album.id);
      const at = album.time ? instant(album.time) : undefined;
      byId.set(album.id, {
        album: known && known.unread >= album.unread ? known.album : album,
        day: at ? dayOf(at, zone) : null,
        unread: Math.max(known?.unread ?? 0, album.unread),
        entry: known?.entry ?? load.entry,
        from: [...(known?.from ?? []), ...(album.unread > 0 ? [load.entry] : [])],
      });
    }
  }
  const items = [...byId.values()];
  return {
    items,
    unread: items.reduce((sum, item) => sum + item.unread, 0),
    loading: items.length === 0 && loads.some((load) => load.loading),
    errors: loads.flatMap((load) => (load.error !== undefined ? [load.error] : [])),
  };
}
