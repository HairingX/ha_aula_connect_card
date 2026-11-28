/**
 * The contact lists' template: the groups the children are in, a search by name or child, the
 * guardians of the group chosen a line each, and how to reach one in their window.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { Contact } from "../core/types.ts";
import { findContacts, type GroupItem, type GroupsView } from "../model/contacts.ts";
import type { CardState } from "./card.ts";
import type { Load } from "./loads.ts";
import { apiError, aula, icon, listOf, loading, turnedOff } from "./primitives.ts";
import { head, modal } from "./window.ts";

/** What the contact lists show, and what changes it. */
export interface ContactsChoice {
  /** The group shown. */
  readonly group: GroupItem | undefined;
  /** Its guardians, as far as they have come. */
  readonly contacts: Load<Contact[]> | undefined;
  /** What is searched for. */
  readonly query: string;
  /** Shows another group, by its id. */
  readonly choose: (id: number) => void;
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
  value: string,
  links: readonly (readonly [string, string, string])[],
): TemplateResult {
  return html`<li class="contact-way">
    <span class="contact-way-text"
      ><span class="contact-way-name">${name}</span
      ><span class="contact-way-value">${value}</span></span
    >
    <span class="contact-way-links"
      >${links.map(
        ([href, mark, text]) =>
          html`<a class="icon-button" href=${href} target="_blank" rel="noopener" aria-label=${text}
            >${icon(mark)}</a
          >`,
      )}</span
    >
  </li>`;
}

/** Opens a guardian's window: their children, and each way to reach them they let Aula show. */
export function openContact(contact: Contact, state: CardState, key: string): void {
  state.openModal(key, (ctx, close) => {
    const { t } = ctx;
    const tel = (number: string): string => number.replace(/[^\d+]/g, "");
    const ways = [
      ...(contact.mobile_phone
        ? [
            way(t("contactsMobile"), contact.mobile_phone, [
              [`tel:${tel(contact.mobile_phone)}`, "mdi:phone-outline", t("contactsCall")],
              [`sms:${tel(contact.mobile_phone)}`, "mdi:message-text-outline", t("contactsText")],
            ]),
          ]
        : []),
      ...(contact.home_phone
        ? [
            way(t("contactsHome"), contact.home_phone, [
              [`tel:${tel(contact.home_phone)}`, "mdi:phone-outline", t("contactsCall")],
            ]),
          ]
        : []),
      ...(contact.work_phone
        ? [
            way(t("contactsWork"), contact.work_phone, [
              [`tel:${tel(contact.work_phone)}`, "mdi:phone-outline", t("contactsCall")],
            ]),
          ]
        : []),
      ...(contact.email
        ? [
            way(t("contactsEmail"), contact.email, [
              [`mailto:${contact.email}`, "mdi:email-outline", t("contactsWrite")],
            ]),
          ]
        : []),
      ...(contact.address
        ? [
            way(t("contactsAddress"), contact.address, [
              [
                `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(contact.address)}`,
                "mdi:map-marker-outline",
                t("contactsMap"),
              ],
            ]),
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
  });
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
): TemplateResult {
  const { t } = ctx;
  if (!groups) {
    return html`<section class="contacts" aria-label=${t("navContacts")}>
      ${turnedOff("contacts", t)}
    </section>`;
  }
  const { group, contacts, query } = choice;
  const found = findContacts(contacts?.data ?? [], query);
  return html`<section class="contacts" aria-label=${t("navContacts")}>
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
                    choice.choose(item.group.id);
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
                      openContact(contact, state, key);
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
