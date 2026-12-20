/**
 * What every view needs to know besides the data: the user's language, time format and time
 * zone, and the time now in that zone.
 *
 * @packageDocumentation
 */

import { localTime, timeZone, useAmPm } from "./dates.ts";
import { cardLanguage, translator, type Translate } from "./i18n.ts";
import { DEFAULT_LIMITS, type Limits } from "./limits.ts";
import type { Day, HassLocale, HomeAssistant } from "./types.ts";

/** The user's settings and the time now. */
export interface ViewContext {
  /** The cards' texts in the user's language, their dashes and dots joined to the words beside them. */
  readonly t: Translate;
  /** The language of the cards' texts. */
  readonly lang: "da" | "en";
  /** The language dates and times are formatted in. */
  readonly language: string;
  /** The time zone times are shown in. */
  readonly zone: string;
  /** Whether times are shown with AM and PM. */
  readonly amPm: boolean;
  /** The time now. */
  readonly now: Date;
  /** The time zone Aula Connect counts days in, which `today` and `minute` are of. */
  readonly dayZone: string;
  /** The day it is now in `dayZone`. */
  readonly today: Day;
  /** The minutes since `today`'s midnight on the clock in `dayZone`. */
  readonly minute: number;
  /** The bounds Aula Connect holds requests to, which the inputs are shaped by. */
  readonly limits: Limits;
  /**
   * Where the window shown was opened from another window: going back to that one, as it was
   * left, and closing every window. Undefined for a window opened from the card itself.
   */
  readonly stacked?: Stacked;
}

/** The ways out of a window opened from another window. */
export interface Stacked {
  /** Goes back to the window it was opened from. */
  readonly back: () => void;
  /** Closes it and every window under it. */
  readonly closeAll: () => void;
}

// Home Assistant leaves the locale's language empty until the user's profile has loaded.
function locale(hass: HomeAssistant): HassLocale {
  return { ...hass.locale, language: hass.locale.language || hass.language };
}

/**
 * Returns the view context of `hass` at `now`, today being of `dayZone`'s clock, with the bounds
 * Aula Connect told.
 */
export function viewContext(
  hass: HomeAssistant,
  now: Date,
  dayZone: string,
  limits: Limits = DEFAULT_LIMITS,
): ViewContext {
  const zone = timeZone(hass);
  const { day, minute } = localTime(now, dayZone);
  const settings = locale(hass);
  return {
    t: translator(hass.language, true),
    lang: cardLanguage(hass.language),
    language: settings.language,
    zone,
    amPm: useAmPm(settings),
    now,
    dayZone,
    today: day,
    minute,
    limits,
  };
}

/**
 * Returns a key that changes when anything `viewContext` reads from `hass` changes. Home
 * Assistant sets a new `hass` on every change of an entity's state, which the cards ignore.
 */
export function settingsKey(hass: HomeAssistant | undefined): string {
  return JSON.stringify([
    hass?.language,
    hass?.locale.language,
    hass?.locale.time_format,
    hass?.locale.time_zone,
    hass?.config.time_zone,
  ]);
}
