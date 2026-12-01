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
import { groupsView } from "../model/contacts.ts";
import { familyView, sourcesOf, type FamilyView } from "../model/family.ts";
import { AulaCard, stub } from "../ui/card.ts";
import { openContact, renderContacts } from "../ui/contacts.ts";
import { Loads } from "../ui/loads.ts";
import { base, blocks, details, family } from "../ui/styles.ts";

/** The contact lists. */
export class AulaConnectContactsCard extends AulaCard<CommonConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  protected override windows = [["kontakt", 0]] as const;
  readonly #contacts = new Loads<Contact[]>(() => {
    this.requestUpdate();
  });
  #group: number | undefined;
  /** The groups last sent, and how many times they were sent anew. */
  #groups: { data: unknown; sent: number } = { data: undefined, sent: 0 };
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

  // A group's guardians are asked again each time the groups are sent anew, as when Aula
  // Connect read them again, through the login the contact lists come through; the card keeps
  // them only while it is shown.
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
    const sent = loads[0]?.data;
    if (sent !== this.#groups.data) this.#groups = { data: sent, sent: this.#groups.sent + 1 };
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
      this.#contacts.get(
        `${group.entry.entry_id}|${String(group.group.id)}`,
        String(this.#groups.sent),
        () => fetchContacts(this.callWS, group.entry.entry_id, group.group.id),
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
        choose: (id) => {
          this.#group = id;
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
