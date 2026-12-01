/**
 * The contact lists, `custom:aula-connect-contacts-card`: the guardians of the groups the children
 * the children's bar shows are in, searched by name or child, each with how to reach them, where
 * the logins' options allow the contact lists.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import { fetchContacts } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type { Contact, HomeAssistant } from "../core/types.ts";
import type { CommonConfig } from "../config/common.ts";
import { CONTACTS_CARD, familyForm, resolveImportantConfig } from "../config/family.ts";
import type { ConfigForm } from "../config/form.ts";
import { groupsView, type GroupItem } from "../model/contacts.ts";
import { familyView, sourcesOf, type FamilyView } from "../model/family.ts";
import { AulaCard, stub } from "../ui/card.ts";
import { openContact, renderContacts } from "../ui/contacts.ts";
import { Loads } from "../ui/loads.ts";
import { base, blocks, details, family } from "../ui/styles.ts";

// A group's list, by the login it is read through.
function keyOf(item: GroupItem): string {
  return `${item.entry.entry_id}|${String(item.group.id)}`;
}

/** The contact lists. */
export class AulaConnectContactsCard extends AulaCard<CommonConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  protected override windows = [["kontakt", 0]] as const;
  readonly #contacts = new Loads<Contact[]>(() => {
    this.requestUpdate();
  });
  #group: number | undefined;
  /** How many times each group's list was opened by a tap, by its key. */
  readonly #opened = new Map<string, number>();
  #query = "";

  /** Returns the form of the visual editor. */
  static getConfigForm(): ConfigForm {
    return familyForm(CONTACTS_CARD);
  }

  /** Returns a configuration that works as it is: the defaults follow later versions. */
  static getStubConfig(hass?: HomeAssistant): Promise<{ type: string }> {
    return stub(CONTACTS_CARD, hass);
  }

  /** Returns the card's size in a sections view: the section's whole width. */
  getGridOptions(): { columns: string; rows: string; min_columns: number; min_rows: number } {
    return { columns: "full", rows: "auto", min_columns: 6, min_rows: 4 };
  }

  protected override resolve(raw: unknown): CommonConfig {
    return resolveImportantConfig(raw);
  }

  protected override view(snapshot: StoreSnapshot, config: CommonConfig): FamilyView {
    return familyView(snapshot, config.children);
  }

  // A group's guardians are asked when its list is opened, and again on **Opdater**, through the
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
    // A contact the page's address names opens in its group, once its guardians have come.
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
      const contact = contacts.data?.find((found) => String(found.id) === address.ids[1]);
      if (!contact) return "addressGone";
      return () => {
        openContact(contact, named.group.id, this, `contact|${String(contact.id)}`);
      };
    });
    return renderContacts(
      groups,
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
      },
      ctx,
      this,
      this.refresher(
        "contacts",
        logins.map((entry) => entry.entry_id),
        "contact_groups",
        () => {
          this.#contacts.refresh();
        },
      ),
    );
  }

  protected override emptySize(): number {
    return 4;
  }
}
