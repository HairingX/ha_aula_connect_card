/**
 * Store snapshots and view contexts made from the scenarios, for testing views without a store.
 *
 * @packageDocumentation
 */

import { childDaysOf, INSTITUTIONS_ZONE } from "../../src/core/api.ts";
import { viewContext, type ViewContext } from "../../src/core/context.ts";
import { localTime } from "../../src/core/dates.ts";
import { DEFAULT_LIMITS, NO_NOTIFICATION_KINDS } from "../../src/core/limits.ts";
import { daysKey, extraKey, rangeFor, type StoreSnapshot } from "../../src/core/store.ts";
import {
  childKey,
  type Child,
  type ChildKey,
  type DayRange,
  type WeekData,
} from "../../src/core/types.ts";
import type { Focus } from "../../src/model/focus.ts";
import { CONTRACT } from "../contract.ts";
import { fakeHass } from "../fake-hass.ts";
import { weekDays } from "./days.ts";
import type { Wire } from "./wire.ts";
import type { Scenario } from "./scenarios.ts";

/** Returns the snapshot a store holds once a scenario's data has come. */
export function snapshotOf(
  item: Scenario,
  children: readonly Child[] = item.children,
): StoreSnapshot {
  const range = rangeFor(localTime(new Date(item.clock), item.zone).day);
  return {
    range,
    children: { list: item.children, error: undefined, refreshing: false },
    data: new Map(
      children.map((child) => [
        childKey(child),
        { range, data: item.data(child), error: undefined, stale: false },
      ]),
    ),
    days: new Map(
      children.map((child) => [
        daysKey(childKey(child)),
        {
          range,
          data: childDaysOf(weekDays(item.data(child), range), range),
          error: undefined,
          stale: false,
        },
      ]),
    ),
    plans: new Map(),
    online: true,
    changeGroups: CONTRACT.groups,
    timeZone: INSTITUTIONS_ZONE,
    limits: DEFAULT_LIMITS,
    notificationKinds: NO_NOTIFICATION_KINDS,
  };
}

/** Returns the view context at a scenario's time, in a language. */
export function contextOf(item: Scenario, language = "da", timeFormat = "language"): ViewContext {
  const hass = fakeHass({ language, locale: { time_format: timeFormat }, timeZone: item.zone });
  return viewContext(hass, new Date(item.clock), INSTITUTIONS_ZONE);
}

/** Holds nothing: the focus chosen is the one shown. */
export function noHold(_key: string, chosen: Focus): Focus {
  return chosen;
}

/** Returns a snapshot with what `fields` tell of a child's date over what it held of it. */
export function withDay(
  snapshot: StoreSnapshot,
  child: Child,
  date: string,
  fields: Wire,
): StoreSnapshot {
  const key = daysKey(childKey(child));
  const held = snapshot.days.get(key);
  const range = held?.range ?? snapshot.range;
  const sent = weekDays(snapshot.data.get(childKey(child))?.data, range, (day) =>
    day === date ? fields : {},
  );
  const told = childDaysOf(sent, range).days.find((day) => day.date === date);
  const days = (held?.data?.days ?? []).map((day) => (day.date === date && told ? told : day));
  return {
    ...snapshot,
    days: new Map(snapshot.days).set(key, {
      range,
      data: { start: range.start, end: range.end, days },
      error: undefined,
      stale: false,
    }),
  };
}

/** Returns a snapshot holding nothing of a child's dates, as before they have come. */
export function withoutDays(snapshot: StoreSnapshot, child: Child): StoreSnapshot {
  const days = new Map(snapshot.days);
  days.delete(daysKey(childKey(child)));
  return { ...snapshot, days };
}

/**
 * Returns a snapshot holding a child's week data for `range`, this week and next's or another's,
 * and its dates as Aula Connect tells them of that data.
 */
export function withWeek(
  snapshot: StoreSnapshot,
  key: ChildKey,
  range: DayRange,
  entry: { readonly data?: WeekData; readonly error?: unknown },
): StoreSnapshot {
  const main = range.start === snapshot.range.start && range.end === snapshot.range.end;
  const data = new Map(snapshot.data).set(main ? key : extraKey(key, range), {
    range,
    data: entry.data,
    error: entry.error,
    stale: false,
  });
  const days = new Map(snapshot.days);
  if (entry.data)
    days.set(main ? daysKey(key) : daysKey(key, range), {
      range,
      data: childDaysOf(weekDays(entry.data, range), range),
      error: undefined,
      stale: false,
    });
  return { ...snapshot, data, days };
}
