/**
 * Ties a card element to the store of its connection and to the page's clock, while the element
 * is on the page with both `hass` and a configuration.
 *
 * @packageDocumentation
 */

import { INSTITUTIONS_ZONE } from "../core/api.ts";
import { onMinute } from "../core/clock.ts";
import { settingsKey } from "../core/context.ts";
import { storeFor, type AulaStore, type StoreSnapshot } from "../core/store.ts";
import type { DayRange, HomeAssistant } from "../core/types.ts";

/** The card a controller serves, which it asks to render again. */
export interface ControllerHost {
  /** Renders the card again at the end of the task. */
  requestUpdate(): void;
}

/** What a card shows of the store. */
export interface Wanted {
  /** The child ids; every child when empty. */
  readonly children: readonly number[];
  /** The days beyond the store's range the card shows. */
  readonly extra: DayRange | undefined;
  /** Whether it shows the children's dates as Aula Connect tells them. */
  readonly days: boolean;
  /** Whether it shows what the dates before today tell. */
  readonly earlier: boolean;
  /** Whether it shows the children's coming and going this week and next. */
  readonly plans: boolean;
  /** Other days it shows the children's coming and going of. */
  readonly planDays: readonly DayRange[];
}

// The days a card shows beyond the store's range, as one text.
function beyond(wanted: Wanted | undefined): string {
  const days: (DayRange | undefined)[] = [wanted?.extra].concat(wanted?.planDays);
  return days.map((range) => (range ? `${range.start}/${range.end}` : "")).join("|");
}

/** What a controller asks its card. */
export interface ControllerHooks {
  /**
   * The child ids the card shows, and the days beyond the store's range it shows, as when
   * browsed to another week; undefined while it has no configuration.
   */
  readonly wanted: () => Wanted | undefined;
  /** Called on each tick of the clock, before the card renders again. */
  readonly tick: (now: Date) => void;
}

/** Watches the store and the clock for a card. */
export class AulaController {
  readonly #host: ControllerHost;
  readonly #hooks: ControllerHooks;
  #hass: HomeAssistant | undefined;
  #settings = "";
  #store: AulaStore | undefined;
  #release: (() => void) | undefined;
  #stopClock: (() => void) | undefined;
  #connected = false;
  #extra = "";

  /** Makes the controller of `host`, which tells it when it comes onto the page and leaves it. */
  constructor(host: ControllerHost, hooks: ControllerHooks) {
    this.#host = host;
    this.#hooks = hooks;
  }

  /** The store the card watches; undefined until it does. */
  get store(): AulaStore | undefined {
    return this.#store;
  }

  /** What the store holds now; undefined until the card watches it. */
  get snapshot(): StoreSnapshot | undefined {
    return this.#store?.snapshot;
  }

  /** The time zone the institutions' days are dated in: the store's, else the usual one. */
  get timeZone(): string {
    return this.#store?.snapshot.timeZone ?? INSTITUTIONS_ZONE;
  }

  /**
   * Takes Home Assistant's state. Tells whether the card must render again: for a new connection,
   * or other language, time format or time zone. Home Assistant sets a new `hass` on every change
   * of an entity's state, which the cards ignore.
   */
  setHass(hass: HomeAssistant): boolean {
    const settings = settingsKey(hass);
    const changed = this.#hass?.connection !== hass.connection || settings !== this.#settings;
    this.#hass = hass;
    this.#settings = settings;
    if (changed) this.#sync();
    return changed;
  }

  /** Watches again with the children and the days the card now shows. */
  configChanged(): void {
    this.#sync();
  }

  /** Starts watching, when the card has what it needs. */
  hostConnected(): void {
    this.#connected = true;
    this.#sync();
  }

  /** Stops watching; the store keeps the data a minute, should the card come back. */
  hostDisconnected(): void {
    this.#connected = false;
    this.#unwatch();
  }

  #sync(): void {
    if (!this.#connected || !this.#hass) {
      this.#unwatch();
      return;
    }
    const store = storeFor(this.#hass);
    if (store !== this.#store) this.#unwatch();
    // The store first, as what the card wants may follow its days.
    this.#store = store;
    const wanted = this.#hooks.wanted();
    if (wanted === undefined) {
      this.#unwatch();
      return;
    }
    const previous = this.#release;
    const { children, extra, days, earlier, plans, planDays } = wanted;
    this.#extra = beyond(wanted);
    // Watching before letting go keeps a child both want from lingering or resubscribing.
    this.#release = store.watch({
      children,
      extra,
      days,
      earlier,
      plans,
      planDays,
      onChange: () => {
        this.#host.requestUpdate();
      },
    });
    previous?.();
    this.#stopClock ??= onMinute((now) => {
      this.#store?.touch(now);
      // Days beyond the range move with it, as at Monday 00:00 while another week is shown.
      if (beyond(this.#hooks.wanted()) !== this.#extra) this.#sync();
      this.#hooks.tick(now);
      this.#host.requestUpdate();
    });
  }

  #unwatch(): void {
    this.#release?.();
    this.#release = undefined;
    this.#stopClock?.();
    this.#stopClock = undefined;
  }
}
