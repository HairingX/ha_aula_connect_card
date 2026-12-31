/**
 * The contact lists, `custom:aula-connect-contacts-card`: the children of the groups the children
 * the children's bar shows are in, each with its guardians and how to reach them, searched by a
 * child's name or a guardian's, where the logins' options allow the contact lists.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import { fetchContacts } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type { ContactChild } from "../core/types.ts";
import type { CommonConfig } from "../config/common.ts";
import { resolveImportantConfig } from "../config/family.ts";
import { groupsView, type GroupItem } from "../model/contacts.ts";
import { familyView, sourcesOf, type FamilyView } from "../model/family.ts";
import { AulaCard } from "../ui/card.ts";
import { openContact, renderContacts, type ContactSource } from "../ui/contacts.ts";
import type { Load } from "../ui/loads.ts";
import type { Refresh } from "../ui/primitives.ts";
import { base, blocks, details, family } from "../ui/styles.ts";

// A group's list, by the login it is read through.
function keyOf(item: GroupItem): string {
  return `${item.entry.entry_id}|${String(item.group.id)}`;
}

/** The contact lists. */
export class AulaConnectContactsCard extends AulaCard<CommonConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  protected override windows = ["contact", "contactpicture"] as const;
  readonly #contacts = this.loads<ContactChild[]>();
  #group: number | undefined;
  /** How many times each group's list was opened by a tap, by its key. */
  readonly #opened = new Map<string, number>();
  #query = "";
  /** The children of the group shown, as they stood at the last render. */
  #shown: Load<ContactChild[]> | undefined;

  // Other families' contact details are kept only while they are shown: Home Assistant keeps a
  // view's cards once its page is left, taken out of the page, and shows them again as they were.
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.#contacts.forget();
    this.#shown = undefined;
    this.#group = undefined;
    this.#opened.clear();
    this.#query = "";
  }

  /** Returns the card's size in a sections view: the section's whole width. */
  getGridOptions(): { columns: string; rows: string; min_columns: number; min_rows: number } {
    return { columns: "full", rows: "auto", min_columns: 6, min_rows: 4 };
  }

  protected override resolve(raw: unknown): CommonConfig {
    return resolveImportantConfig(raw);
  }

  protected override view(
    snapshot: StoreSnapshot,
    config: CommonConfig,
    ctx: ViewContext,
  ): FamilyView {
    return familyView(snapshot, config.children, ctx.today);
  }

  // A group's children are asked when its list is opened, and again on **Refresh**, through the
  // login the contact lists come through, which answers from what it keeps; the card keeps them
  // only while it is shown.
  protected override content(
    view: FamilyView,
    _config: CommonConfig,
    ctx: ViewContext,
  ): TemplateResult {
    const logins = sourcesOf(view.children, "contacts");
    const loads = logins.map((entry) => ({
      entry,
      ...this.feeds.get(this.connection, entry.entry_id, "contact_groups"),
    }));
    const groups =
      logins.length === 0
        ? undefined
        : groupsView(
            loads,
            view.children.map((item) => item.child),
          );
    const items = groups?.items ?? [];
    const group = items.find((item) => item.group.id === this.#group) ?? items[0];
    const contacts =
      group &&
      this.#contacts.get(keyOf(group), String(this.#opened.get(keyOf(group)) ?? 0), () =>
        fetchContacts(this.callWS, group.entry.entry_id, group.group.id),
      );
    const source = (item: GroupItem, id: number): ContactSource => ({
      id,
      group: item.group,
      current: () => this.#shown,
      refresh: () => this.#refresh(logins),
    });
    // A child the page's address names opens in its group, once the group's children have come.
    this.follow((address) => {
      if (!groups) return "addressNotShared";
      if (groups.loading) return "wait";
      const named = items.find((found) => String(found.group.id) === address.ids[0]);
      if (!named) return "addressGone";
      if (named !== group) {
        this.#group = named.group.id;
        this.requestUpdate();
        return "wait";
      }
      if (contacts?.loading !== false) return "wait";
      const id = Number(address.ids[1]);
      const listed = contacts.data?.some((found) => found.id === id) ?? false;
      if (!listed && (contacts.error === undefined || !Number.isInteger(id))) return "addressGone";
      return () => {
        openContact(source(named, id), this, `contact|${String(id)}`, address.ids[2]);
      };
    });
    this.#shown = contacts;
    return renderContacts(
      groups,
      view.children.map((item) => item.child),
      {
        group,
        contacts,
        query: this.#query,
        choose: (chosen) => {
          this.#group = chosen.group.id;
          this.#opened.set(keyOf(chosen), (this.#opened.get(keyOf(chosen)) ?? 0) + 1);
          this.requestUpdate();
        },
        search: (query) => {
          this.#query = query;
          this.requestUpdate();
        },
        open: (item, contact, key) => {
          openContact(source(item, contact.id), this, key);
        },
      },
      ctx,
      this.#refresh(logins),
    );
  }

  // Reads the groups again, and the children of each list once they are read.
  #refresh(logins: readonly { entry_id: string }[]): Refresh {
    return this.refresher(
      "contact_group",
      logins.map((entry) => entry.entry_id),
      "contact_groups",
      () => {
        this.#contacts.refresh();
      },
    );
  }

  protected override emptySize(): number {
    return 4;
  }
}
