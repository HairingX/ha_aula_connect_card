/**
 * The contact lists' template: the groups the children are in, a search by name or child, the
 * guardians of the group chosen a line each, and how to reach one in their window.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { TextKey } from "../core/i18n.ts";
import type { Contact } from "../core/types.ts";
import { findContacts, type GroupItem, type GroupsView } from "../model/contacts.ts";
import type { CardState, ModalRender } from "./card.ts";
import type { Load } from "./loads.ts";
import {
  apiError,
  aula,
  icon,
  listOf,
  loading,
  turnedOff,
  refreshButton,
  type Refresh,
} from "./primitives.ts";
import { head, modal } from "./window.ts";

/** What the contact lists show, and what changes it. */
export interface ContactsChoice {
  /** The group shown. */
  readonly group: GroupItem | undefined;
  /** Its guardians, as far as they have come. */
  readonly contacts: Load<Contact[]> | undefined;
  /** What is searched for. */
  readonly query: string;
  /** Shows another group, asking for its guardians anew. */
  readonly choose: (item: GroupItem) => void;
  /** Searches for something else. */
  readonly search: (query: string) => void;
}

// "Far til Bo og Mo", or as Aula Connect tells no relation, "Forælder til Bo".
function relations(contact: Contact, ctx: ViewContext): string {
  const byRelation = new Map<string, string[]>();
  for (const child of contact.children) {
    const names = byRelation.get(child.relation) ?? [];
    names.push(child.first_name || child.name);
    byRelation.set(child.relation, names);
  }
  return [...byRelation]
    .map(([relation, names]) =>
      relation
        ? ctx.t("contactsOf", { relation, names: listOf(names, ctx) })
        : ctx.t("contactsGuardianOf", { names: listOf(names, ctx) }),
    )
    .join(" · ");
}

function way(
  name: string,
  value: TemplateResult,
  actions: readonly TemplateResult[],
  after: unknown = nothing,
): TemplateResult {
  return html`<li class="contact-way">
    <span class="contact-way-row">
      <span class="contact-way-text"><span class="contact-way-name">${name}</span>${value}</span>
      <span class="contact-way-links">${actions}</span>
    </span>
    ${after}
  </li>`;
}

function action(href: string, mark: string, text: string): TemplateResult {
  return html`<a class="icon-button" href=${href} target="_blank" rel="noopener" aria-label=${text}
    >${icon(mark)}</a
  >`;
}

// A number to call or text, as a phone dials it.
function dialled(number: string): string {
  return number.replace(/[^\d+]/g, "");
}

// What a tap on it does, as a phone's contacts have it: a number calls, an email writes.
function linked(href: string, value: string): TemplateResult {
  return html`<a class="contact-way-value" href=${href} target="_blank" rel="noopener"
    >${value}</a
  >`;
}

// A guardian's window: their children, and each way to reach them they let Aula show, a tap on a
// number calling it, on an email writing, and on the address asking whether to show it on a map.
function contactWindow(contact: Contact, state: CardState): ModalRender {
  const open = { map: false };
  return (ctx, close) => {
    const { t } = ctx;
    const phone = (label: TextKey, number: string | null, text: boolean): TemplateResult[] =>
      number
        ? [
            way(t(label), linked(`tel:${dialled(number)}`, number), [
              action(`tel:${dialled(number)}`, "mdi:phone-outline", t("contactsCall")),
              ...(text
                ? [action(`sms:${dialled(number)}`, "mdi:message-text-outline", t("contactsText"))]
                : []),
            ]),
          ]
        : [];
    const address = contact.address;
    const map = address
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
      : "";
    const ask = (): void => {
      open.map = true;
      state.requestUpdate();
    };
    const ways = [
      ...phone("contactsMobile", contact.mobile_phone, true),
      ...phone("contactsHome", contact.home_phone, false),
      ...phone("contactsWork", contact.work_phone, false),
      ...(contact.email
        ? [
            way(t("contactsEmail"), linked(`mailto:${contact.email}`, contact.email), [
              action(`mailto:${contact.email}`, "mdi:email-outline", t("contactsWrite")),
            ]),
          ]
        : []),
      ...(address
        ? [
            way(
              t("contactsAddress"),
              html`<button class="contact-way-value" type="button" @click=${ask}>
                ${address}
              </button>`,
              [
                html`<button
                  class="icon-button"
                  type="button"
                  aria-label=${t("contactsMap")}
                  aria-expanded=${open.map ? "true" : "false"}
                  @click=${ask}
                >
                  ${icon("mdi:map-marker-outline")}
                </button>`,
              ],
              open.map
                ? html`<span class="contact-way-ask">
                    <span>${t("contactsMapAsk")}</span>
                    <span class="window-actions">
                      <button
                        class="text-button"
                        type="button"
                        @click=${() => {
                          open.map = false;
                          state.requestUpdate();
                        }}
                      >
                        ${t("cancel")}
                      </button>
                      <a class="filled-button" href=${map} target="_blank" rel="noopener"
                        >${icon("mdi:map-marker-outline")}<span>${t("contactsMap")}</span></a
                      >
                    </span>
                  </span>`
                : nothing,
            ),
          ]
        : []),
    ];
    const relation = relations(contact, ctx);
    return modal(
      html`${head(aula(contact.name, ctx), relation ? [aula(relation, ctx)] : [], [], ctx, close)}
      ${
        ways.length > 0
          ? html`<ul class="contact-ways">
              ${ways}
            </ul>`
          : html`<p class="window-note">
              ${icon("mdi:account-lock-outline")}<span>${t("contactsHidden")}</span>
            </p>`
      }`,
      close,
    );
  };
}

/** Opens a guardian's window, as the page's address names it. */
export function openContact(contact: Contact, group: number, state: CardState, key: string): void {
  state.openModal(key, contactWindow(contact, state), {
    kind: "kontakt",
    ids: [String(group), String(contact.id)],
  });
}

/**
 * Opens the window of a guardian whose group's list could not be read: that it could not, with
 * **Opdater**, and the guardian once the list is read; `current` gives the list as it stands, and
 * `refresh` what reads it again.
 */
export function openUnreadContact(
  group: number,
  id: number,
  current: () => Load<Contact[]> | undefined,
  refresh: () => Refresh,
  state: CardState,
  key: string,
): void {
  let shown: ModalRender | undefined;
  state.openModal(
    key,
    (ctx, close) => {
      const { t } = ctx;
      const load = current();
      const again = refresh();
      const contact = load?.data?.find((found) => found.id === id);
      if (contact && !again.busy) {
        shown ??= contactWindow(contact, state);
        return shown(ctx, close);
      }
      const status =
        load?.loading !== false || again.busy
          ? loading(t)
          : load.error === undefined
            ? html`<p class="window-note">${t("addressGone")}</p>`
            : apiError(load.error, t);
      return modal(
        html`${head(t("navContacts"), [], [], ctx, close)}${status}${refreshButton(again, t)}`,
        close,
      );
    },
    { kind: "kontakt", ids: [String(group), String(id)] },
  );
}

/**
 * Renders the contact lists: the groups to choose among, the search, and the guardians of the
 * group chosen that match it, each opened on a tap; where no login allows them, that they are
 * turned off.
 */
export function renderContacts(
  groups: GroupsView | undefined,
  choice: ContactsChoice,
  ctx: ViewContext,
  state: CardState,
  refresh: Refresh,
): TemplateResult {
  const { t } = ctx;
  if (!groups) {
    return html`<section class="contacts" aria-label=${t("navContacts")}>
      ${turnedOff("contactsOff", t)}
    </section>`;
  }
  const { group, contacts, query } = choice;
  const found = findContacts(contacts?.data ?? [], query);
  return html`<section class="contacts" aria-label=${t("navContacts")}>
    ${refreshButton(refresh, t)}
    ${groups.errors.length > 0 && groups.items.length === 0 ? apiError(groups.errors[0], t) : nothing}
    ${groups.loading ? loading(t) : nothing}
    ${
      !groups.loading && groups.items.length === 0 && groups.errors.length === 0
        ? html`<p class="empty">${t("contactsNoGroups")}</p>`
        : nothing
    }
    ${
      groups.items.length > 1
        ? html`<div class="choices" role="group" aria-label=${t("contactsGroup")}>
            ${groups.items.map(
              (item) =>
                html`<button
                  class="choice"
                  type="button"
                  aria-pressed=${item === group ? "true" : "false"}
                  @click=${() => {
                    choice.choose(item);
                  }}
                >
                  ${aula(item.group.name, ctx)}
                </button>`,
            )}
          </div>`
        : nothing
    }
    ${
      group
        ? html`<label class="contact-search">
              ${icon("mdi:magnify")}<input
                class="text-input"
                type="search"
                aria-label=${t("contactsSearch")}
                placeholder=${t("contactsSearch")}
                .value=${query}
                @input=${(event: Event) => {
                  choice.search((event.target as HTMLInputElement).value);
                }}
              />
            </label>
            ${contacts?.error !== undefined && !contacts.data ? apiError(contacts.error, t) : nothing}
            ${contacts?.loading && !contacts.data ? loading(t) : nothing}
            ${
              contacts?.data && found.length === 0
                ? html`<p class="empty">
                    ${query.trim() ? t("contactsNoMatch", { query: query.trim() }) : t("contactsNone")}
                  </p>`
                : nothing
            }
            <ul class="news-list">
              ${found.map((contact) => {
                const key = `contact|${String(contact.id)}`;
                const relation = relations(contact, ctx);
                return html`<li>
                  <button
                    class="news-item"
                    type="button"
                    aria-haspopup="dialog"
                    data-detail=${key}
                    @click=${() => {
                      openContact(contact, group.group.id, state, key);
                    }}
                  >
                    <span class="news-main">
                      <span class="news-title">${aula(contact.name, ctx)}</span>
                      ${relation ? html`<span class="news-by">${aula(relation, ctx)}</span>` : nothing}
                    </span>
                    ${icon("mdi:chevron-right", "chevron-end")}
                  </button>
                </li>`;
              })}
            </ul>`
        : nothing
    }
  </section>`;
}
