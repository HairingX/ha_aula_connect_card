/**
 * The contact lists, `custom:aula-connect-contacts-card`: the guardians of the groups the children
 * the children's bar shows are in, searched by name or child, each with how to reach them, where
 * the logins' options allow the contact lists.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import { fetchContactGroups, fetchContacts } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type { Contact, ContactGroup, HomeAssistant } from "../core/types.ts";
import type { CommonConfig } from "../config/common.ts";
import { CONTACTS_CARD, familyForm, resolveImportantConfig } from "../config/family.ts";
import type { ConfigForm } from "../config/form.ts";
import { groupsView } from "../model/contacts.ts";
import { familyView, sourcesOf, type FamilyView } from "../model/family.ts";
import { AulaCard, stub } from "../ui/card.ts";
import { renderContacts } from "../ui/contacts.ts";
import { Loads } from "../ui/loads.ts";
import { base, blocks, details, family } from "../ui/styles.ts";

/** The contact lists. */
export class AulaConnectContactsCard extends AulaCard<CommonConfig, FamilyView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  readonly #groups = new Loads<ContactGroup[]>(() => {
    this.requestUpdate();
  });
  readonly #contacts = new Loads<Contact[]>(() => {
    this.requestUpdate();
  });
  #group: number | undefined;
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

  // The login's groups and a group's guardians are asked again each time Aula Connect tells they
  // changed, and with an older Aula Connect once a day, through the login the contact lists come
  // through; the card keeps them only while it is shown.
  protected override content(
    view: FamilyView,
    _config: CommonConfig,
    ctx: ViewContext,
  ): TemplateResult {
    const logins = sourcesOf(view.children, "contacts");
    const groups =
      logins.length === 0
        ? undefined
        : groupsView(
            logins.map((entry) => ({
              entry,
              ...this.#groups.get(
                entry.entry_id,
                this.feeds.version(this.connection, entry.entry_id, "contacts", ctx.today),
                () => fetchContactGroups(this.callWS, entry.entry_id),
              ),
            })),
            view.children.map((item) => item.child),
          );
    const items = groups?.items ?? [];
    const group = items.find((item) => item.group.id === this.#group) ?? items[0];
    const contacts =
      group &&
      this.#contacts.get(
        `${group.entry.entry_id}|${String(group.group.id)}`,
        this.feeds.version(this.connection, group.entry.entry_id, "contacts", ctx.today),
        () => fetchContacts(this.callWS, group.entry.entry_id, group.group.id),
      );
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
        () => {
          this.#groups.refresh();
          this.#contacts.refresh();
        },
      ),
    );
  }

  protected override emptySize(): number {
    return 4;
  }
}
