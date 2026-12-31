/**
 * The contact lists' template: the groups the children are in as one list to choose from, a search
 * by a child's name or a guardian's, the children of the group chosen a line each with their face and
 * their guardians, and the pictures of them and how to reach each guardian in the child's window.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import type { ViewContext } from "../core/context.ts";
import type { TextKey } from "../core/i18n.ts";
import type { Child, ContactChild, ContactGroup, ContactGuardian } from "../core/types.ts";
import { findContacts, groupSections, type GroupItem, type GroupsView } from "../model/contacts.ts";
import type { Address } from "./address.ts";
import { Attachments, type Kept } from "./attachments.ts";
import type { CardState } from "./card.ts";
import { person } from "./kinds.ts";
import type { Load } from "./loads.ts";
import {
  apiError,
  aula,
  icon,
  label,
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
  /** Its children, as far as they have come. */
  readonly contacts: Load<ContactChild[]> | undefined;
  /** What is searched for. */
  readonly query: string;
  /** Shows another group, asking for its guardians anew. */
  readonly choose: (item: GroupItem) => void;
  /** Searches for something else. */
  readonly search: (query: string) => void;
  /** Opens the window of a child of `item` from the button whose `data-detail` is `key`. */
  readonly open: (item: GroupItem, child: ContactChild, key: string) => void;
}

// "Mor Anne Hansen · Far Andreas Hansen", each guardian with what they are to the child, where told.
function guardians(child: ContactChild): string {
  return child.guardians
    .map((guardian) => [guardian.relation, guardian.name].filter(Boolean).join(" "))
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

// A guardian's ways to reach them they let Aula show, a tap on a number calling it, on an email
// writing, and on the address asking whether to show it on a map; `open` holds the guardians whose
// map is asked about.
function guardianWays(
  contact: ContactGuardian,
  open: Set<number>,
  state: CardState,
  ctx: ViewContext,
): TemplateResult {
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
    open.add(contact.id);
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
            html`<button class="contact-way-value" type="button" @click=${ask}>${address}</button>`,
            [
              html`<button
                class="icon-button"
                type="button"
                aria-label=${t("contactsMap")}
                aria-expanded=${open.has(contact.id) ? "true" : "false"}
                @click=${ask}
              >
                ${icon("mdi:map-marker-outline")}
              </button>`,
            ],
            open.has(contact.id)
              ? html`<span class="contact-way-ask">
                  <span>${t("contactsMapAsk")}</span>
                  <span class="window-actions">
                    <button
                      class="text-button"
                      type="button"
                      @click=${() => {
                        open.delete(contact.id);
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
  return ways.length > 0
    ? html`<ul class="contact-ways">
        ${ways}
      </ul>`
    : html`<p class="window-note">
        ${icon("mdi:account-lock-outline")}<span>${t("contactsHidden")}</span>
      </p>`;
}

// The people of a child's window Aula has a picture of, the child first, each as a file to look at and save.
function portraits(child: ContactChild): readonly Kept[] {
  return [child, ...child.guardians].flatMap(({ name, picture }) =>
    picture === null
      ? []
      : [{ name, kind: "media", format: "picture", file: picture, preview: null, url: null }],
  );
}

// A person's face, which opens their picture on the whole screen where Aula has one.
function face(
  who: ContactChild | ContactGuardian,
  cls: string,
  pictures: Attachments,
  all: readonly Kept[],
  ctx: ViewContext,
): TemplateResult {
  const shown = person(who.name, who.picture, cls);
  const file = all.find((each) => each.file === who.picture);
  return file
    ? html`<button
        class="person-button"
        type="button"
        aria-haspopup="dialog"
        aria-label=${ctx.t("contactsPicture", { name: who.name })}
        @click=${pictures.tapped(file, all)}
      >
        ${shown}
      </button>`
    : shown;
}

// A child's window: its picture, and each of its guardians, with what they are to the child and how
// to reach them.
function contactParts(
  child: ContactChild,
  group: ContactGroup,
  open: Set<number>,
  pictures: Attachments,
  all: readonly Kept[],
  state: CardState,
  ctx: ViewContext,
  close: () => void,
): TemplateResult {
  return html`${head(aula(child.name, ctx), [aula(group.name, ctx)], [], ctx, close)}
  ${child.picture === null ? nothing : face(child, "is-large", pictures, all, ctx)}
  ${
    child.guardians.length > 0
      ? child.guardians.map(
          (guardian) =>
            html`<section class="contact-guardian">
              <div class="contact-guardian-top">
                ${face(guardian, "", pictures, all, ctx)}
                <h3 class="contact-guardian-head">
                  <span class="contact-guardian-name">${aula(guardian.name, ctx)}</span>
                  ${
                    guardian.relation
                      ? html`<span class="contact-guardian-relation"
                          >${aula(guardian.relation, ctx)}</span
                        >`
                      : nothing
                  }
                </h3>
              </div>
              ${guardianWays(guardian, open, state, ctx)}
            </section>`,
        )
      : html`<p class="window-note">
          ${icon("mdi:account-question-outline")}<span>${ctx.t("contactsNoGuardians")}</span>
        </p>`
  }`;
}

/** Where a child to open is found: at once, or once its group's list is read. */
export interface ContactSource {
  /** Aula's id of the child. */
  readonly id: number;
  /** The group it is in. */
  readonly group: ContactGroup;
  /** Returns the group's list as it stands. */
  readonly current: () => Load<ContactChild[]> | undefined;
  /** What reads the list again. */
  readonly refresh: () => Refresh;
}

/**
 * Opens a child's window with its guardians, as the page's address names it. Where the group's list
 * could not be read, the window says so, with **Refresh**, and shows the child once the list is
 * read. `picture` names the picture of one of them to open over it.
 */
export function openContact(
  source: ContactSource,
  state: CardState,
  key: string,
  picture?: string,
): void {
  const { group, id } = source;
  const window: Address = { kind: "contact", ids: [String(group.id), String(id)] };
  const open = new Set<number>();
  let child: ContactChild | undefined;
  let faces: readonly Kept[] = [];
  const pictures = new Attachments(state, window, "contactpicture", () => [faces], true);
  const openPicture = (named: string): void => {
    if (pictures.openNamed(named)) state.requestUpdate();
    else state.readdress(window);
  };
  state.openModal(
    key,
    (ctx, close) => {
      const { t } = ctx;
      if (!child) {
        const load = source.current();
        const again = source.refresh();
        child = load?.data?.find((found) => found.id === id);
        if (!child) {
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
        }
        faces = portraits(child);
        // After this render, as it changes the page's address and what is shown.
        if (picture !== undefined) {
          queueMicrotask(() => {
            openPicture(picture);
          });
        }
      }
      return html`${modal(contactParts(child, group, open, pictures, faces, state, ctx, close), close)}${pictures.over(ctx)}`;
    },
    picture === undefined ? window : pictures.address(picture),
    (address) => pictures.follows(address),
    () => {
      pictures.leave();
    },
  );
}

// The groups as the device's own list, under a heading of whose they are where they are not all
// one child's.
function groupChoice(
  items: readonly GroupItem[],
  shown: readonly Child[],
  choice: ContactsChoice,
  ctx: ViewContext,
): TemplateResult {
  const sections = groupSections(items, shown);
  const options = (each: readonly GroupItem[]): TemplateResult[] =>
    each.map(
      (item) =>
        html`<option value=${String(item.group.id)} .selected=${item === choice.group}>
          ${aula(item.group.name, ctx)}
        </option>`,
    );
  return html`<div class="contact-group">
    <select
      class="text-input"
      aria-label=${ctx.t("contactsGroup")}
      @change=${(event: Event) => {
        const value = (event.target as HTMLSelectElement).value;
        const chosen = items.find((item) => String(item.group.id) === value);
        if (chosen) choice.choose(chosen);
      }}
    >
      ${
        sections.length > 1
          ? sections.map(
              (section) =>
                html`<optgroup
                  label=${listOf(
                    section.children.map((child) => child.first_name || child.name),
                    ctx,
                  )}
                >
                  ${options(section.items)}
                </optgroup>`,
            )
          : options(items)
      }
    </select>
    ${icon("mdi:chevron-down", "contact-group-chevron")}
  </div>`;
}

/**
 * Renders the contact lists: the groups to choose among, by whose they are where they are not all
 * one child's, the search, and the children of the group chosen that match it, each with its
 * guardians and opened on a tap; where no login allows them, that they are turned off.
 */
export function renderContacts(
  groups: GroupsView | undefined,
  shown: readonly Child[],
  choice: ContactsChoice,
  ctx: ViewContext,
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
    ${groups.items.length > 1 ? groupChoice(groups.items, shown, choice, ctx) : nothing}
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
                const line = guardians(contact);
                return html`<li>
                  <button
                    class="news-item contact-item"
                    type="button"
                    aria-haspopup="dialog"
                    data-detail=${key}
                    @click=${() => {
                      choice.open(group, contact, key);
                    }}
                  >
                    ${person(contact.name, contact.picture)}
                    <span class="news-main">
                      <span class="news-title">
                        ${aula(contact.name, ctx)}
                        ${contact.own ? label(t("contactsOwn")) : nothing}
                      </span>
                      ${line ? html`<span class="news-by">${aula(line, ctx)}</span>` : nothing}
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
