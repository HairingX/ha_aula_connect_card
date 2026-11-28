/**
 * The contact lists: the groups the children shown are in, each once with the login it is read
 * through, and the guardians of a group found by their name or their children's.
 *
 * @packageDocumentation
 */

import type { Child, Contact, ContactGroup } from "../core/types.ts";

/** A group as the contact lists show it. */
export interface GroupItem {
  /** The group as Aula Connect gives it. */
  readonly group: ContactGroup;
  /** The login its contact list is read through, as one of its children. */
  readonly entry: Child;
  /** The children shown that are in it. */
  readonly children: readonly Child[];
}

/** What came of one login's groups. */
export interface GroupsLoad {
  /** The login, as one of its children. */
  readonly entry: Child;
  /** The groups that came; undefined until they have. */
  readonly data: readonly ContactGroup[] | undefined;
  /** Why the last request failed. */
  readonly error: unknown;
  /** Whether a request is on its way. */
  readonly loading: boolean;
}

/** The groups of the contact lists. */
export interface GroupsView {
  /** The groups, the children's own classes first, then by name. */
  readonly items: readonly GroupItem[];
  /** Whether a login's groups are still on their way, and none has come. */
  readonly loading: boolean;
  /** Why a login's groups could not be read. */
  readonly errors: readonly unknown[];
}

/**
 * Returns the groups the children shown are in, from the logins' groups: a group two logins
 * share once, read through the first.
 */
export function groupsView(loads: readonly GroupsLoad[], shown: readonly Child[]): GroupsView {
  const byId = new Map<number, GroupItem>();
  for (const load of loads) {
    for (const group of load.data ?? []) {
      if (byId.has(group.id)) continue;
      const children = shown.filter((child) => group.children.includes(child.child_id));
      if (children.length > 0) byId.set(group.id, { group, entry: load.entry, children });
    }
  }
  const items = [...byId.values()].sort(
    (a, b) =>
      Number(b.group.default) - Number(a.group.default) ||
      a.group.name.localeCompare(b.group.name, "da"),
  );
  return {
    items,
    loading: items.length === 0 && loads.some((load) => load.loading),
    errors: loads.flatMap((load) => (load.error !== undefined ? [load.error] : [])),
  };
}

/** Returns the contacts whose name or a child's name holds every word of `query`, ignoring case. */
export function findContacts(contacts: readonly Contact[], query: string): Contact[] {
  const words = query.toLocaleLowerCase("da").split(/\s+/).filter(Boolean);
  return contacts.filter((contact) => {
    const names = [contact.name, ...contact.children.map((child) => child.name)]
      .join(" ")
      .toLocaleLowerCase("da");
    return words.every((word) => names.includes(word));
  });
}
