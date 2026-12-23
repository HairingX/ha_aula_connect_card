/**
 * What every card of the Aula Connect dashboard shares as an element: its configuration and
 * `hass`, the store and the clock, the states before there is anything to show, the windows it
 * opens and names in the page's address, and what a shared screen needs: the focus day never
 * changes under a finger, and what someone opened closes again by itself.
 *
 * @packageDocumentation
 */

import { html, nothing, render as renderTemplate, type TemplateResult } from "lit/html.js";

import { eventId, NotConnected, refreshKind, sendThrough, type RefreshKind } from "../core/api.ts";
import { selectChildren } from "../core/children.ts";
import { addDays, dayOf } from "../core/dates.ts";
import type { FeedKind } from "../core/feeds.ts";
import { viewContext, type ViewContext } from "../core/context.ts";
import { rememberLanguage } from "../core/memory.ts";
import { onSelection, selection, shownIds } from "../core/selection.ts";
import type { StoreSnapshot } from "../core/store.ts";
import type {
  CallWS,
  Child,
  ChildKey,
  DayRange,
  HassConnection,
  HomeAssistant,
} from "../core/types.ts";
import type { TextKey } from "../core/i18n.ts";
import type { Hold } from "../model/child.ts";
import { detailView, type DetailTarget, type EventLoad } from "../model/details.ts";
import { heldFocus, IDLE_RESET_MS, type Focus } from "../model/focus.ts";
import {
  currentAddress,
  currentWeekText,
  dropAddress,
  currentWeek,
  markedSteps,
  namesWeek,
  onAddress,
  onLinkedStep,
  onMarkedStep,
  type Origin,
  sameAddress,
  writeAddress,
  writeWeek,
  type Address,
  type WindowKind,
} from "./address.ts";
import { AulaController } from "./controller.ts";
import { detailDialog } from "./details.ts";
import { openEvent } from "./event-window.ts";
import { Feeds } from "./feeds.ts";
import { Loads } from "./loads.ts";
import { navigate } from "./navigate.ts";
import { holdPage, releasePage } from "./page-hold.ts";
import { onReadMarks, sayUndo } from "./read-marks.ts";
import { recordsFor } from "./records.ts";
import type { Naming } from "./aula-changes.ts";
import { waitingFor, type Waiting } from "./waiting.ts";
import { alert, apiError, FOLD_SLACK, loading, refreshing, type Refresh } from "./primitives.ts";
import { grow, head, modal } from "./window.ts";

const FITS = [
  ["", ""],
  ["", "corner"],
  ["short", ""],
  ["short", "corner"],
  ["none", "corner"],
] as const;

/** What the base element reads from every card's configuration. */
export interface CardConfigBase {
  /** The child ids shown; every child when empty. */
  readonly children: readonly number[];
}

/** What the base element reads from every card's view. */
export interface CardViewBase {
  /** The configured child ids no child has. */
  readonly missing: readonly number[];
  /** The card's height in units of 50 pixels, roughly. */
  readonly size: number;
}

/** What a card's template asks the element: what is open, and what is cut short. */
export interface CardState {
  /** Tells whether a disclosure is open: as the user left it, else `fallback`. */
  isOpen(key: string, fallback: boolean): boolean;
  /** Returns the `toggle` handler of a disclosure, which keeps the state the user chose. */
  toggled(key: string, fallback: boolean): (event: Event) => void;
  /** Opens or closes what a button discloses, from `fallback` until the user chose. */
  toggle(key: string, fallback: boolean): void;
  /** Tells whether a text marked `data-cut` with the key is cut short where it is folded. */
  cut(key: string): boolean;
  /**
   * Opens the window of a lesson or an event; `key` is the `data-detail` of the button that opened
   * it, which has the focus again when the window closes.
   */
  showDetail(target: DetailTarget, key: string): void;
  /**
   * Opens a window; `key` is the `data-detail` of the button that opened it, which has the focus
   * again when the window closes. `render` is called at every render while it is open, with the
   * function that closes it. Where the card owns the kind of the window's `address`, the page's
   * address names it while it is open. `closed` is called when the window goes, the card's page
   * left for another included, but not when Home Assistant makes the card anew on the same page.
   */
  openModal(
    key: string,
    render: ModalRender,
    address?: Address,
    follows?: Follows,
    closed?: Closed,
  ): void;
  /**
   * Opens the window `open` opens over the open window, which waits under it as it was left and
   * comes back by **Tilbage**; the page's address goes on naming the window under it, but over the
   * list of a kind of what waits, whose windows are named on a step of their own. Without an open
   * window, it opens as any other.
   */
  stack(open: () => void): void;
  /**
   * Gives the open window `render` in place of its own where the button `key` opened it, so that
   * it shows what the card shows now; any other window is left as it is.
   */
  renew(key: string, render: ModalRender): void;
  /**
   * Names another window in the page's address in place of the open one's, where it has one; with
   * `step`, on a step of the history of its own, marked, as for a window opened from it by a tap.
   */
  readdress(address: Address, step?: boolean): void;
  /**
   * Goes back to `address` from the open window's: over the step of the history it is on, where
   * the step carries the cards' mark, else in place.
   */
  stepBack(address: Address): void;
  /** Renders the card again, as when something it shows has changed. */
  requestUpdate(): void;
  /** Returns how a child is shown: a person's name and picture where one stands in for it. */
  face(child: Child): Face;
  /** Goes to another view of the dashboard, `path` relative to the dashboard unless it is absolute. */
  navigate(path: string): void;
  /** Sends a command to Aula Connect. */
  readonly callWS: CallWS;
  /** Tells whether the connection to Home Assistant is up, so that a change may be sent. */
  online(): boolean;
  /** The user's changes in Aula that Aula Connect lists as not settled, which every card of the connection shares. */
  readonly waiting: Waiting;
  /** The children listed to the user, and how each is named, to say a listed change in words. */
  naming(): Naming;
  /**
   * Keeps the open window open after a while without a touch, as it shows its own change in Aula
   * on its way, or not settled; asked at every render of it.
   */
  keep(): void;
  /** Says `text` through the cards' polite live region. */
  say(text: string): void;
}

/**
 * How a window the page's address names is opened: by a function that opens it, `wait` while
 * what it shows is still to come, or the text saying why it cannot be shown.
 */
export type Opening = (() => void) | "wait" | TextKey;

/** Renders an open window, given the function that closes it. */
export type ModalRender = (ctx: ViewContext, close: () => void) => TemplateResult;

/**
 * Takes in another address the page's address comes to name while a window is open, as by the
 * back and forward buttons: whether the window shows it, rather than closing.
 */
export type Follows = (address: Address | undefined) => boolean;

/**
 * Told when a window goes: `byUser` where the user closed it, went back from it or on to another
 * page, and not where it closed by itself.
 */
export type Closed = (byUser: boolean) => void;

/** How a child is shown: its name and its picture's address, where it has one. */
export interface Face {
  /** The name. */
  readonly name: string;
  /** The picture's address; undefined without one, as the initial stands in for it then. */
  readonly picture: string | undefined;
}

/** What is open in the window. */
interface Modal {
  readonly key: string;
  render: ModalRender;
  /** The address the page names it by, where the card owns its kind. */
  address: Address | undefined;
  /** The kind of window it is, where it was opened by one. */
  readonly kind: Address["kind"] | undefined;
  /** Takes in another address, where the window shows more than one. */
  readonly follows: Follows | undefined;
  /** Told when the window goes, but not when its card is made anew on the same page. */
  readonly closed: Closed | undefined;
}

const NO_LOAD: EventLoad = { details: undefined, loading: false, error: undefined };

/** How long Home Assistant may take to show another page, before a card still there is on it. */
const LEAVING_MS = 500;

// A screen reader, voice control or find-in-page opens a disclosure with a bare click or none.
const INTERACTIONS = ["pointerdown", "keydown", "wheel", "click", "focusin"] as const;

/**
 * The base of the three card elements: a shadow root with the card's styles, into which it
 * renders lit's templates when asked, once a task.
 */
export abstract class AulaCard<Config extends CardConfigBase, View extends CardViewBase>
  extends HTMLElement
  implements CardState
{
  /** The card's styles, as CSS. */
  static styles = "";
  /** Where the card renders. */
  readonly renderRoot: ShadowRoot;
  /** The resolved configuration. */
  protected config: Config | undefined;
  #hassValue: HomeAssistant | undefined;
  // Home Assistant's time zone, in which Aula Connect counts the days.
  #aulaZone = "UTC";
  /** The store and the clock. */
  protected readonly aula: AulaController;
  #lastInteraction = Number.NEGATIVE_INFINITY;
  readonly #shown = new Map<ChildKey, Focus>();
  readonly #opened = new Map<string, boolean>();
  readonly #cut = new Map<string, boolean>();
  #modal: Modal | undefined;
  #earlier = false;
  /** The windows under the open one, each opened from the one before, the first from the card. */
  readonly #behind: Modal[] = [];
  /** Whether a window is being opened over the open one. */
  #stacking = false;
  /** Whether the open window's title is to have the focus once it is rendered. */
  #focusTitle = false;
  #faces = "";
  #unwatchSelection: (() => void) | undefined;
  #unwatchRead: (() => void) | undefined;
  #lastSize: number | undefined;
  #resized: ResizeObserver | undefined;
  #connected = false;
  /** Whether a window is being opened from the page's address rather than by a tap. */
  #fromAddress = false;
  /** The address of the window closed over its step, until the browser has gone back from it. */
  #closing: Address | undefined;
  /** The address of the window under every other as they were closed, until the browser left their steps. */
  #closedBase: Address | undefined;
  /** The page's path when the card was put on it. */
  #path = "";
  /** Every child listed, each once, as of the last render with the children. */
  #listed: readonly Child[] = [];
  #every: readonly Child[] = [];

  #unwatchAddress: (() => void) | undefined;
  /** What the card follows of Aula Connect's subscriptions. */
  protected readonly feeds = new Feeds(() => {
    this.requestUpdate();
  });
  /** What the card asks for itself, each asked again where it failed once the connection is back. */
  readonly #loads: { retryFailed(): void }[] = [];
  /** The connection whose return the card watches for. */
  #readyOn: HassConnection | undefined;
  /** Whether the last render showed the card's content, and so asked for what it follows. */
  #showedContent = false;
  #pending: Promise<void> | undefined;

  constructor() {
    super();
    this.renderRoot = this.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = (this.constructor as typeof AulaCard).styles;
    this.renderRoot.append(style);
    this.aula = new AulaController(this, {
      wanted: () =>
        this.config && {
          children: this.config.children,
          extra: this.extraDays(this.config),
          days: this.wantsDays,
          earlier: this.wantsEarlier(),
          plans: this.wantsPlans,
          planDays: this.planDays(),
        },
      tick: (now) => {
        this.#tick(now);
      },
    });
  }

  /**
   * Checks a configuration and fills in its defaults.
   *
   * @throws Error naming the first invalid key.
   */
  protected abstract resolve(raw: unknown): Config;

  /** Builds the card's view. */
  protected abstract view(
    snapshot: StoreSnapshot,
    config: Config,
    ctx: ViewContext,
    hold: Hold,
  ): View;

  /** Renders the card's view. */
  protected abstract content(view: View, config: Config, ctx: ViewContext): TemplateResult;

  /** The card's height in units of 50 pixels before its data has come. */
  protected abstract emptySize(config: Config | undefined): number;

  /** The days beyond the store's range the card shows: none unless browsed elsewhere. */
  protected extraDays: (config: Config) => DayRange | undefined = () => undefined;

  /** Whether the card shows the children's dates: what each is, and the child's presence on it. */
  protected wantsDays = false;

  /**
   * Whether the card shows what the dates before today tell: what was written on them, which the
   * sick window says.
   */
  protected wantsEarlier = (): boolean =>
    [...this.#behind, this.#modal].some((opened) => opened?.kind === "sick");

  /** Whether the card shows the children's coming and going this week and next. */
  protected wantsPlans = false;

  /** The days beyond this week and next the card shows the children's coming and going of. */
  protected planDays: () => readonly DayRange[] = () => [];

  /** Whether the card shows only the children the children's bar shows. */
  protected followsSelection = true;

  /** The kinds of window the card opens from the page's address and names in it. */
  protected windows: readonly WindowKind[] = [];

  /** Whether the card writes the week it browses in the page's address. */
  protected browsesWeeks = false;

  /** Goes back to what the card shows by itself, after a while without a touch: as its X does. */
  protected idle(): void {
    this.#opened.clear();
    this.#idling = this.#modal !== undefined;
    this.#closeModal();
  }

  /** Whether the open window is closing by itself rather than by the user. */
  #idling = false;

  /**
   * How many weeks from this week the card is browsed to, as the page's address names the week; a
   * week the address does not name, or names wrongly, is this week.
   */
  protected weekOffset(): number {
    const monday = currentWeek();
    const range = this.aula.snapshot?.range;
    if (monday === undefined || range === undefined) return 0;
    return Math.round((Date.parse(monday) - Date.parse(range.start)) / (7 * 86_400_000));
  }

  /**
   * Browses to the week `offset` weeks from this week, naming it in the page's address in place of
   * the week named before, as browsing adds no step to the history; this week is named by none.
   */
  protected browseTo(offset: number): void {
    const range = this.aula.snapshot?.range;
    if (range === undefined || offset === this.weekOffset()) return;
    writeWeek(offset === 0 ? undefined : addDays(range.start, 7 * offset));
    this.#week = currentWeekText();
    this.aula.configChanged();
    this.requestUpdate();
  }

  /** Returns every child listed, each once, whether the children's bar shows it or not. */
  protected listedChildren(): readonly Child[] {
    return this.#listed;
  }

  /**
   * Opens the window the page's address names, where the card owns its kind and it is not open:
   * `resolve` tells how to open it, `wait` while what it shows is still to come, or the text that
   * says why it cannot be shown, in a window of its own. The window adds no step to the history.
   */
  protected follow(resolve: (address: Address) => Opening): void {
    const address = currentAddress();
    if (!sameAddress(this.#closing, address)) this.#closing = undefined;
    if (
      !address ||
      !this.windows.includes(address.kind) ||
      this.#closing !== undefined ||
      sameAddress(this.#named?.address, address)
    ) {
      return;
    }
    const opening = resolve(address);
    if (opening === "wait") return;
    this.#fromAddress = true;
    try {
      if (typeof opening === "function") opening();
      else this.#openUnavailable(address, opening);
    } finally {
      this.#fromAddress = false;
    }
  }

  // A window that says why what the page's address names cannot be shown.
  #openUnavailable(address: Address, reason: TextKey): void {
    this.openModal(
      `address|${address.kind}`,
      (ctx, close) =>
        modal(
          html`${head(ctx.t("addressTitle"), [], [], ctx, close)}
            <p class="window-note">${ctx.t(reason)}</p>`,
          close,
        ),
      address,
    );
  }

  /**
   * Sets the configuration.
   *
   * @throws Error naming the first invalid key, which Home Assistant shows as an error card.
   */
  setConfig(raw: unknown): void {
    this.config = this.resolve(raw);
    this.aula.configChanged();
    this.requestUpdate();
  }

  /**
   * Sets Home Assistant's state; only a new connection, language or time setting matters, and the
   * pictures and names of the children and the people standing in for them.
   */
  set hass(hass: HomeAssistant) {
    this.#hassValue = hass;
    this.#aulaZone = hass.config.time_zone;
    this.#watchReady();
    rememberLanguage(hass.language);
    const faces = this.#facesKey();
    const changed = faces !== this.#faces;
    this.#faces = faces;
    if (this.aula.setHass(hass) || changed) this.requestUpdate();
  }

  readonly #refreshing = new Set<RefreshKind>();

  /**
   * Returns a new keeper of answers the card asks for itself, which renders the card as each
   * comes, and asks again for those that failed once the connection is back after it was lost.
   */
  protected loads<T>(): Loads<T> {
    const loads = new Loads<T>(() => {
      this.requestUpdate();
    });
    this.#loads.push(loads);
    return loads;
  }

  readonly #ready = (): void => {
    for (const loads of this.#loads) loads.retryFailed();
  };

  // The connection's return is watched while the card is on the page.
  #watchReady(): void {
    const connection = this.#connected ? this.connection : undefined;
    if (connection === this.#readyOn) return;
    this.#readyOn?.removeEventListener("ready", this.#ready);
    connection?.addEventListener("ready", this.#ready);
    this.#readyOn = connection;
  }

  /**
   * Returns what reads `kind` of each of `entryIds` again on a tap: Aula Connect reads it now, and
   * its subscriptions send what changed; a subscription of `feed` it refused with an error is
   * made again. `then` is called once it is read.
   */
  protected refresher(
    kind: RefreshKind,
    entryIds: readonly string[],
    feed: FeedKind,
    then: () => void = () => undefined,
  ): Refresh {
    return {
      busy: this.#refreshing.has(kind),
      run: () => {
        this.#refreshing.add(kind);
        this.requestUpdate();
        for (const id of entryIds) this.feeds.retry(id, feed);
        void Promise.allSettled(entryIds.map((id) => refreshKind(this.callWS, id, kind))).then(
          () => {
            this.#refreshing.delete(kind);
            then();
            this.requestUpdate();
          },
        );
      },
    };
  }

  /** Home Assistant's websocket connection; the card renders only while it is on the page. */
  protected get connection(): HassConnection | undefined {
    return this.#hassValue?.connection;
  }

  #listened: { readonly waiting: Waiting; readonly unlisten: () => void } | undefined;

  /**
   * The user's changes in Aula that Aula Connect lists as not settled; the card is drawn again at
   * every change of them.
   */
  get waiting(): Waiting {
    return this.#followWaiting();
  }

  // Follows the connection's list of what is not settled, drawing the card again at its changes,
  // with the change groups Aula Connect last told the store.
  #followWaiting(): Waiting {
    const waiting = waitingFor(this.connection);
    const groups = this.aula.snapshot?.changeGroups;
    if (groups) waiting.know(groups);
    if (this.#listened?.waiting !== waiting) {
      this.#listened?.unlisten();
      this.#listened = {
        waiting,
        unlisten: waiting.onChange(() => {
          this.requestUpdate();
        }),
      };
    }
    return waiting;
  }

  /** The children listed to the user, and how each is named, to say a listed change in words. */
  naming(): Naming {
    return { children: this.#every, name: (child) => this.face(child).name };
  }

  #kept = false;

  /** Keeps the open window open after a while without a touch, until it renders without asking. */
  keep(): void {
    this.#kept = true;
  }

  /** Says `text` through the cards' polite live region. */
  say(text: string): void {
    recordsFor(this.connection).say(text);
  }

  /** Tells whether the connection to Home Assistant is up, as the store last heard. */
  online(): boolean {
    return this.aula.snapshot?.online !== false;
  }

  /**
   * Sends a command to Aula Connect; refused while the card has no `hass`, and with `NotConnected`
   * while the connection is down.
   */
  readonly callWS: CallWS = (message) => {
    const hass = this.#hassValue;
    if (!hass) return Promise.reject(new Error("Home Assistant is not connected"));
    // Home Assistant's connection queues a command made while it is down and sends it at the
    // reconnect, or throws one it cannot send as if it were lost on its way: either would make a
    // change in Aula that cannot be told apart from one sent.
    if (hass.connection.connected === false) return Promise.reject(new NotConnected());
    return sendThrough(hass)(message);
  };

  // The entities a card shows faces of: each child's picture, and the people standing in for them.
  #facesKey(): string {
    const states = this.#hassValue?.states ?? {};
    const ids = [
      ...(this.aula.snapshot?.children.list ?? []).flatMap((child) =>
        child.picture_entity ? [child.picture_entity] : [],
      ),
      ...selection().people.values(),
    ];
    return JSON.stringify(
      ids.flatMap((id) => {
        const entity = states[id];
        return entity
          ? [[id, entity.attributes.entity_picture, entity.attributes.friendly_name]]
          : [];
      }),
    );
  }

  /** Returns how a child is shown: a person's name and picture where one stands in for it. */
  face(child: Child): Face {
    const states = this.#hassValue?.states ?? {};
    const person = selection().people.get(child.child_id);
    const entity = person === undefined ? undefined : states[person];
    const picture = (id: string | null | undefined): string | undefined => {
      const value = id ? states[id]?.attributes.entity_picture : undefined;
      return typeof value === "string" && value !== "" ? value : undefined;
    };
    if (entity) {
      const name = entity.attributes.friendly_name;
      return {
        name: typeof name === "string" && name.trim() !== "" ? name.trim() : child.first_name,
        picture: picture(person) ?? picture(child.picture_entity),
      };
    }
    return { name: child.first_name, picture: picture(child.picture_entity) };
  }

  /** The page the card is on, as a page it links to names it. */
  protected readonly origin: Origin = "overview";

  /**
   * Goes to another view of the dashboard, `path` relative to the dashboard unless it is absolute.
   * What the card has open closes, its step of the history becoming the view's, so that going back
   * from the view leads to the card's page as it is without a window.
   */
  navigate(path: string): void {
    this.#lastInteraction = Date.now();
    const ownStep = this.#base?.address !== undefined && onMarkedStep();
    this.#goneAll();
    this.requestUpdate();
    navigate(path, this.origin, ownStep);
  }

  /** Returns the card's height in units of 50 pixels, roughly, for the masonry view. */
  getCardSize(): number {
    return this.#lastSize ?? this.emptySize(this.config);
  }

  /** Watches the store and the clock, and tracks touches, so that the card holds still under a finger. */
  connectedCallback(): void {
    this.#connected = true;
    this.aula.hostConnected();
    for (const type of INTERACTIONS) this.addEventListener(type, this.#touched, { passive: true });
    this.renderRoot.addEventListener("scroll", this.#touched, { capture: true, passive: true });
    this.#unwatchSelection = onSelection(() => {
      this.requestUpdate();
    });
    this.#unwatchRead = onReadMarks(() => {
      this.requestUpdate();
    });
    this.#path = location.pathname;
    this.#watchReady();
    this.#mendWeek();
    // A week named by the address is as a touch: it stays its while on a shared screen.
    if (this.browsesWeeks && namesWeek()) this.#lastInteraction = Date.now();
    this.#unwatchAddress = onAddress(this.#onAddress);
    this.requestUpdate();
  }

  // Home Assistant keeps the page's address's parameters when another of the dashboard's views is
  // chosen: the card's own window and week go, in place, and a new page's own stay.
  #leavePage(): void {
    if (location.pathname === this.#path) return;
    // A window the address named goes with it, whether the card or the new page took it out.
    const opened = this.#named;
    if (opened?.address) {
      if (sameAddress(opened.address, currentAddress())) dropAddress();
      this.#goneAll();
    }
    if (this.#week !== undefined && currentWeekText() === this.#week) writeWeek(undefined);
    this.leftPage();
  }

  /**
   * Takes what else the card wrote in the page's address out of it, in place, as its page is
   * left for another; nothing by default.
   */
  protected leftPage(): void {
    return undefined;
  }

  /** The week the card last browsed to or followed, as the address writes it. */
  #week: string | undefined;

  // A week the address names that does not exist is this week.
  #mendWeek(): void {
    if (this.browsesWeeks && namesWeek() && currentWeek() === undefined) writeWeek(undefined);
    this.#week = this.browsesWeeks ? currentWeekText() : undefined;
  }

  /** Runs out where the card is still on the page after its path changed. */
  #leaving: ReturnType<typeof setTimeout> | undefined;

  // A card whose page is left stays as it is until Home Assistant takes it away, as what it did
  // for the next page's address would be seen for a moment; one still there after that is on a
  // page whose path alone changed.
  readonly #onAddress = (): void => {
    clearTimeout(this.#leaving);
    this.#leaving = undefined;
    if (location.pathname === this.#path) {
      this.#followAddress();
      return;
    }
    this.#leaving = setTimeout(() => {
      this.#path = location.pathname;
      this.#followAddress();
    }, LEAVING_MS);
  };

  // The back and forward buttons close the window the address no longer names, unless it shows
  // what it names now, and open the one it names now.
  #followAddress(): void {
    this.#closing = undefined;
    // The page's first step names the window under one closed with it, where it opened from there.
    if (this.#closedBase && sameAddress(this.#closedBase, currentAddress())) dropAddress();
    this.#closedBase = undefined;
    this.#mendWeek();
    this.aula.configChanged();
    const opened = this.#named;
    const address = currentAddress();
    if (opened?.address && !sameAddress(opened.address, address)) {
      if (address && opened.follows?.(address) === true) opened.address = address;
      else if (this.#behind.some((under) => sameAddress(under.address, address))) this.#uncover();
      else this.#goneAll();
    }
    this.requestUpdate();
  }

  /** Whether the card left the page since it last rendered. */
  #offPage = false;

  /** Stops watching, and tracking touches and sizes. */
  disconnectedCallback(): void {
    this.#connected = false;
    clearTimeout(this.#leaving);
    this.#listened?.unlisten();
    this.#listened = undefined;
    this.#watchReady();
    this.#offPage = true;
    this.#leavePage();
    this.#unwatchAddress?.();
    this.feeds.close();
    this.#holdPage(false);
    this.aula.hostDisconnected();
    for (const type of INTERACTIONS) this.removeEventListener(type, this.#touched);
    this.renderRoot.removeEventListener("scroll", this.#touched, { capture: true });
    this.#resized?.disconnect();
    this.#resized = undefined;
    this.#unwatchSelection?.();
    this.#unwatchSelection = undefined;
    this.#unwatchRead?.();
  }

  readonly #touched = (): void => {
    this.#lastInteraction = Date.now();
  };

  // While the card was touched in the last minute, the focus day it shows stays; when it moves
  // on, what the user opened for that child closes.
  readonly #hold: Hold = (key, chosen) => {
    const shown = this.#shown.get(key);
    const focus = heldFocus(shown, chosen, this.#lastInteraction, Date.now());
    if (shown !== undefined && shown.day !== focus.day) {
      for (const opened of [...this.#opened.keys()]) {
        if (opened.startsWith(`${key}|`)) this.#opened.delete(opened);
      }
    }
    this.#shown.set(key, focus);
    return focus;
  };

  // On a shared screen, what someone opened closes again after ten minutes without a touch; and
  // what is remembered of a day gone by is settled as the day passes.
  #tick(now: Date): void {
    recordsFor(this.connection).passDay(dayOf(now, this.#aulaZone));
    if (now.getTime() - this.#lastInteraction >= IDLE_RESET_MS && !this.#kept) this.idle();
  }

  /** Tells whether a disclosure is open: as the user left it, else `fallback`. */
  isOpen(key: string, fallback: boolean): boolean {
    return this.#opened.get(key) ?? fallback;
  }

  /** Returns the `toggle` handler of a disclosure, which keeps the state the user chose. */
  toggled(key: string, fallback: boolean): (event: Event) => void {
    return (event) => {
      const open = (event.currentTarget as HTMLDetailsElement).open;
      if (open === this.isOpen(key, fallback)) return;
      this.#lastInteraction = Date.now();
      this.#opened.set(key, open);
      this.requestUpdate();
    };
  }

  /** Opens or closes what a button discloses, from `fallback` until the user chose. */
  toggle(key: string, fallback: boolean): void {
    this.#lastInteraction = Date.now();
    this.#opened.set(key, !this.isOpen(key, fallback));
    this.requestUpdate();
  }

  /** Tells whether a text marked `data-cut` with the key is cut short where it is folded. */
  cut(key: string): boolean {
    return this.#cut.get(key) ?? false;
  }

  /**
   * Opens the window of a lesson or an event; `key` is the `data-detail` of the button that opened
   * it, which has the focus again when the window closes. An event Aula knows by its id is the
   * window every event is, for the child whose it is.
   */
  showDetail(target: DetailTarget, key: string, address?: Address): void {
    const id = target.kind === "event" ? eventId(target.event) : undefined;
    if (target.kind === "event" && id !== undefined) {
      const { child, event } = target;
      openEvent(this, child, id, this.#listed, key, {
        address,
        child,
        known: event,
        occurrence: event.occurrence,
      });
      return;
    }
    this.openModal(
      key,
      (ctx, close) => detailDialog(detailView(target, NO_LOAD, ctx.zone), ctx, close, nothing),
      address,
    );
  }

  /**
   * Opens a window; `key` is the `data-detail` of the button that opened it, which has the focus
   * again when the window closes. A window opened by a tap stands on a step of the history of its
   * own, but in place of another window's marked step.
   */
  openModal(
    key: string,
    render: ModalRender,
    address?: Address,
    follows?: Follows,
    closed?: Closed,
  ): void {
    this.#lastInteraction = Date.now();
    const below = this.#stacking ? this.#modal : undefined;
    const named =
      address !== undefined && this.windows.includes(address.kind) ? address : undefined;
    if (below) {
      // A window over another leaves the page's address naming the one under it, but one over a
      // list of what waits, which is what the list is for: the back button goes back to the list.
      const own = below.address?.kind === "waiting" ? named : undefined;
      if (own) writeAddress(own, true);
      this.#behind.push(below);
      this.#modal = { key, render, address: own, kind: address?.kind, follows, closed };
      this.#focusTitle = true;
      this.requestUpdate();
      return;
    }
    if (named && !this.#fromAddress)
      writeAddress(named, !(this.#modal !== undefined && onMarkedStep()));
    else if (!named) dropAddress();
    this.#goneAll();
    this.#modal = { key, render, address: named, kind: address?.kind, follows, closed };
    this.requestUpdate();
  }

  /**
   * Opens the window `open` opens over the open window, which waits under it as it was left and
   * comes back by **Tilbage**; the page's address goes on naming the window under it.
   */
  stack(open: () => void): void {
    this.#stacking = true;
    try {
      open();
    } finally {
      this.#stacking = false;
    }
  }

  /** The window opened from the card, under any opened from it. */
  get #base(): Modal | undefined {
    return this.#behind[0] ?? this.#modal;
  }

  /** The window the page's address names: the topmost that has an address. */
  get #named(): Modal | undefined {
    return this.#modal?.address ? this.#modal : this.#behind.findLast((under) => under.address);
  }

  // Every window goes, the open one first.
  #goneAll(): void {
    const windows = [...this.#behind, ...(this.#modal ? [this.#modal] : [])].reverse();
    this.#behind.length = 0;
    this.#modal = undefined;
    const byUser = !this.#idling;
    this.#idling = false;
    for (const opened of windows) this.#gone(opened, byUser);
  }

  /** Gives the window the button `key` opened `render` in place of its own, open or under another. */
  renew(key: string, render: ModalRender): void {
    for (const opened of [...this.#behind, this.#modal])
      if (opened?.key === key) opened.render = render;
  }

  // The window under the open one comes back as it was left, the focus on the button that opened
  // the one going.
  readonly #back = (): void => {
    const address = this.#modal?.address;
    // A tap that comes twice goes back once.
    if (this.#uncover() && address && onMarkedStep()) {
      this.#closing = address;
      history.back();
    }
  };

  // Tells whether there was one under it.
  #uncover(): boolean {
    const opened = this.#modal;
    const below = this.#behind.pop();
    if (!opened || !below) return false;
    this.#lastInteraction = Date.now();
    this.#modal = below;
    this.#gone(opened, true);
    this.requestUpdate();
    void this.updateComplete.then(() => {
      this.#focusOn(opened.key);
    });
    return true;
  }

  // The button `key` names has the focus: the one in the open window, else the card's.
  #focusOn(key: string): void {
    const buttons = [...this.renderRoot.querySelectorAll<HTMLElement>("[data-detail]")].filter(
      (button) => button.dataset.detail === key,
    );
    (buttons.find((button) => button.closest("dialog")) ?? buttons[0])?.focus();
  }

  /**
   * Names another window in the page's address in place of the open one's, where it has one; with
   * `step`, on a step of the history of its own, marked.
   */
  readdress(address: Address, step = false): void {
    const opened = this.#modal;
    if (!opened?.address) return;
    opened.address = address;
    writeAddress(address, step);
  }

  /**
   * Goes back to `address` from the open window's: over the step of the history it is on, where
   * the step carries the cards' mark, else in place.
   */
  stepBack(address: Address): void {
    if (onMarkedStep()) history.back();
    else this.readdress(address);
  }

  #holding = false;

  #holdPage(open: boolean): void {
    if (open === this.#holding) return;
    this.#holding = open;
    if (open) holdPage();
    else releasePage();
  }

  #gone(opened: Modal, byUser: boolean): void {
    opened.closed?.(byUser);
    this.windowLeaving();
  }

  /** Readies the card for its open window leaving the page at the next render; nothing by default. */
  protected windowLeaving(): void {
    return undefined;
  }

  // The card takes the window away rather than closing it, which leaves the focus nowhere: the
  // button that opened it has it again, as after a dialog the browser closes itself.
  readonly #closeModal = (): void => {
    const opened = this.#base;
    if (!opened) return;
    // The window stays until the page it was opened from is there, as the page under it, which the
    // user never asked for, would else be seen for a moment.
    if (onLinkedStep()) {
      history.back();
      return;
    }
    const { address } = this.#named ?? opened;
    this.#goneAll();
    // The steps the windows are on are taken away by their mark, whoever added them: a reload, the
    // forward button or another card handing it over leave no memory of who did. A browser leaves
    // a step only after this task, so its address still names the window until then.
    const steps = markedSteps() - (this.#closing === undefined ? 0 : 1);
    if (steps > 0) {
      this.#closing = address;
      this.#closedBase = opened.address;
      if (steps === 1) history.back();
      else history.go(-steps);
    } else if (opened.address) dropAddress();
    this.requestUpdate();
    void this.updateComplete.then(() => {
      this.#focusOn(opened.key);
    });
  };

  // What the content no longer asks for is let go; a render without it, as while the children are
  // listed again, keeps what it follows.
  #letGo(): void {
    if (this.#showedContent) this.feeds.sweep();
  }

  /** Renders the card again at the end of the task, once however often it is asked. */
  requestUpdate(): void {
    this.#pending ??= Promise.resolve().then(() => {
      this.#pending = undefined;
      if (!this.#connected) return;
      this.#showedContent = false;
      const before = this.renderRoot.querySelector<HTMLElement>("dialog[open]");
      const height = before && this.#modal !== this.#rendered ? before.offsetHeight : undefined;
      renderTemplate(this.render(), this.renderRoot);
      this.#letGo();
      // Only a modal dialog keeps the page behind it from a finger and the keyboard; iOS still
      // drags the page behind a dialog, unless the page itself is held still.
      const dialogs = [...this.renderRoot.querySelectorAll("dialog")];
      const [dialog] = dialogs;
      // A dialog taken off the page with its card, as Home Assistant takes a hidden dashboard off
      // it, stays open but is no longer modal: it is shown modal again when the card comes back.
      if (this.#offPage) for (const each of dialogs) each.removeAttribute("open");
      this.#offPage = false;
      // A window in the place of another begins at its top, whatever that one was scrolled to.
      if (dialog && this.#modal !== this.#rendered) {
        dialog.scrollTop = 0;
        this.#openedAt = undefined;
      }
      this.#rendered = this.#modal;
      // A window opened over another is shown after it, so that it stands on top.
      for (const each of dialogs) {
        if (each.open) continue;
        // One in another's place is there already: only a window opened from the page comes in.
        if (before) each.dataset.swapped = "";
        each.showModal();
        if (each === dialog) this.#openedAt = undefined;
      }
      // Only a window shown has a height to grow to.
      if (dialog && height !== undefined) grow(dialog, height);
      if (dialog) this.#openAt(dialog);
      // A window opened from another has its title focused, as the button that opened it is gone.
      if (this.#focusTitle) {
        this.#focusTitle = false;
        dialog?.querySelector<HTMLElement>(".detail-title[tabindex], #kg-title")?.focus();
      }
      this.#holdPage(dialog !== undefined);
      sayUndo();
      this.#measure();
      this.rendered();
    });
  }

  /** Measures what the card's own layout needs after each render; nothing by default. */
  protected rendered(): void {
    return undefined;
  }

  /** The window last rendered. */
  #rendered: Modal | undefined;
  /** The place the open window was last brought to, as its `data-opens-at` names it. */
  #openedAt: string | undefined;

  // A window may name where it opens: there, under its head, which stays in sight as it scrolls.
  // What it shows may come after it opened, so it is brought there once the place is on the page,
  // and again only where the window names another place.
  #openAt(dialog: HTMLDialogElement): void {
    const at = dialog.querySelector<HTMLElement>("[data-opens-at]");
    const head = dialog.querySelector(".detail-head");
    const place = at?.dataset.opensAt;
    if (place === this.#openedAt) return;
    this.#openedAt = place;
    if (!at || !head || at.previousElementSibling === head) return;
    dialog.scrollTop += at.getBoundingClientRect().top - head.getBoundingClientRect().bottom;
  }

  /** Resolves once the card has rendered all it was asked to. */
  get updateComplete(): Promise<boolean> {
    return this.#pending ? this.#pending.then(() => this.updateComplete) : Promise.resolve(true);
  }

  /**
   * Measures which folded texts are cut short, so that "Vis mere" shows only then: after each
   * render, and when a text's width changes, as when the card is turned or shown. An unfolded
   * text keeps what was measured while it was folded.
   */
  #measure(): void {
    let changed = false;
    if (typeof ResizeObserver === "function") {
      this.#resized ??= new ResizeObserver(() => {
        this.requestUpdate();
      });
    }
    // A part of the day's bar names its subject where the name has room, else its abbreviation.
    for (const bar of this.renderRoot.querySelectorAll<HTMLElement>(".daybar")) {
      this.#resized?.observe(bar);
      for (const part of bar.querySelectorAll<HTMLElement>(".bar-item")) {
        // The subject's name goes before a change's icon, which gives way to a mark in a corner.
        for (const [fit, mark] of FITS) {
          part.dataset.fit = fit;
          part.dataset.mark = mark;
          if (part.scrollWidth <= part.clientWidth + 1) break;
        }
      }
      // The bar's first and last time first, then where lessons begin, then where they end.
      const marks = [...bar.querySelectorAll<HTMLElement>(".ticks time")].sort(
        (a, b) => Number(a.dataset.p) - Number(b.dataset.p),
      );
      const placed: DOMRect[] = [];
      for (const mark of marks) {
        mark.hidden = false;
        const box = mark.getBoundingClientRect();
        mark.hidden = placed.some(
          (other) => box.left < other.right + 6 && other.left < box.right + 6,
        );
        if (!mark.hidden) placed.push(box);
      }
    }
    for (const text of this.renderRoot.querySelectorAll<HTMLElement>(".clamp[data-cut]")) {
      this.#resized?.observe(text);
      const key = String(text.dataset.cut);
      // Shown whole, a text is folded once it needs more lines than it was given; folded, it
      // stays so while unfolding it would show more than FOLD_SLACK lines more.
      const line = Number.parseFloat(getComputedStyle(text).lineHeight);
      const slack = this.cut(key) && Number.isFinite(line) ? FOLD_SLACK * line : 0;
      const cut = text.scrollHeight > text.clientHeight + slack + 1;
      if (cut !== this.cut(key)) {
        this.#cut.set(key, cut);
        changed = true;
      }
    }
    if (changed) this.requestUpdate();
  }

  /** Returns what the card shows; nothing until it has a configuration and `hass`. */
  protected render(): TemplateResult | typeof nothing {
    const { config } = this;
    const hass = this.#hassValue;
    if (!config || !hass) return nothing;
    // The window open decides whether the dates before today are read: once a day, while it is open.
    const earlier = this.wantsEarlier();
    if (earlier !== this.#earlier) {
      this.#earlier = earlier;
      this.aula.configChanged();
    }
    const ctx = viewContext(hass, new Date(), this.aula.timeZone, this.aula.snapshot?.limits);
    this.#kept = false;
    return html`<ha-card>
      <div class="aula" lang=${ctx.lang}>
        <div class="body">${this.#body(this.aula.snapshot, config, ctx)}</div>
        ${this.#window(ctx)}
      </div>
    </ha-card>`;
  }

  // A window opened from another goes back to it, by **Tilbage** and as it closes by itself; its
  // close button closes every window.
  #window(ctx: ViewContext): unknown {
    const opened = this.#modal;
    if (!opened) return nothing;
    const under = this.#behind.at(-1);
    if (!under) return opened.render(ctx, this.#closeModal);
    // One in the place of the list it was chosen in closes as one window: only its arrow goes back.
    return opened.render(
      { ...ctx, stacked: { back: this.#back, closeAll: this.#closeModal } },
      under.address?.kind === "waiting" ? this.#closeModal : this.#back,
    );
  }

  #body(snapshot: StoreSnapshot | undefined, config: Config, ctx: ViewContext): unknown {
    const { t } = ctx;
    const children = snapshot?.children;
    if (!snapshot || !children?.list) {
      return children?.error === undefined ? loading(t) : apiError(children.error, t);
    }
    const top = html`${children.refreshing ? refreshing(t) : nothing}${
      children.error === undefined ? nothing : apiError(children.error, t)
    }`;
    // An empty list is retried for a while, as Home Assistant answers one while it starts.
    if (children.list.length === 0) {
      return children.refreshing ? loading(t) : html`${top}${alert("info", t("noChildren"))}`;
    }
    this.#listed = selectChildren(children.list, []).shown;
    this.#every = children.list;
    // Aula Connect's list of what is not settled is followed by every card that shows children.
    this.#followWaiting();
    const { hidden } = selection();
    let shownConfig = config;
    if (this.followsSelection && hidden.length > 0) {
      const all = selectChildren(children.list, []).shown.map((child) => child.child_id);
      const ids = shownIds(config.children, all, hidden);
      if (ids.length === 0) return html`${top}${alert("info", t("allHidden"))}`;
      shownConfig = { ...config, children: ids };
    }
    // On a wall nobody may be near to reload: data the card cannot show is said, not a blank.
    try {
      const view = this.view(snapshot, shownConfig, ctx, this.#hold);
      this.#lastSize = view.size;
      // A child not listed yet is waited for while the listing is retried, as at a start.
      const missing = children.refreshing ? [] : view.missing;
      // A card none of whose children is listed shows no empty card under the warning.
      const shown =
        shownConfig.children.length === 0 || view.missing.length < shownConfig.children.length;
      this.#showedContent = shown;
      return html`${top}${missing.map((id) => alert("warning", t("childNotFound", { id })))}${
        shown ? this.content(view, shownConfig, ctx) : nothing
      }`;
    } catch (error) {
      return alert("error", t("errorGeneric", { message: String(error) }));
    }
  }
}
