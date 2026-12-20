/**
 * Store snapshots and view contexts made from the scenarios, for testing views without a store.
 *
 * @packageDocumentation
 */

import { childDaysOf, INSTITUTIONS_ZONE } from "../../src/core/api.ts";
import { viewContext, type ViewContext } from "../../src/core/context.ts";
import { addDays, localTime } from "../../src/core/dates.ts";
import { DEFAULT_LIMITS, NO_NOTIFICATION_KINDS } from "../../src/core/limits.ts";
import { daysKey, extraKey, rangeFor, type StoreSnapshot } from "../../src/core/store.ts";
import {
  childKey,
  type Child,
  type ChildKey,
  type DayRange,
  type DaysData,
  type WeekData,
} from "../../src/core/types.ts";
import type { Focus } from "../../src/model/focus.ts";
import { CONTRACT } from "../contract.ts";
import { fakeHass } from "../fake-hass.ts";
import { weekDays } from "./days.ts";
import type { Wire } from "./wire.ts";
import type { Scenario } from "./scenarios.ts";

/**
 * Returns a child's dates of a range as Aula Connect sends them of its data, the runs of days off
 * reaching beyond the range; and the date a break ending beyond the range ends on, as the store
 * asks it alone. `told` tells more of a date.
 */
function heldDays(
  data: WeekData,
  range: DayRange,
  today: string,
  told: (date: string) => Wire = () => ({}),
): [DayRange, DaysData][] {
  const wide = { start: addDays(range.start, -21), end: addDays(range.end, 63) };
  const all = childDaysOf(weekDays(data, wide, told), wide).days;
  const within = ({ start, end }: DayRange): DaysData => ({
    start,
    end,
    days: all.filter((day) => day.date >= start && day.date < end),
  });
  const end = within(range)
    .days.map((day) =>
      day.date >= today && day.days_off?.weekend === false ? day.days_off.end : null,
    )
    .find((day) => day !== null && day >= range.end);
  const after = end == null ? [] : [{ start: end, end: addDays(end, 1) }];
  return [range, ...after].map((each) => [each, within(each)]);
}

/** Returns the snapshot a store holds once a scenario's data has come; `told` tells more of a date. */
export function snapshotOf(
  item: Scenario,
  children: readonly Child[] = item.children,
  told?: (child: Child, date: string) => Wire,
): StoreSnapshot {
  const today = localTime(new Date(item.clock), item.zone).day;
  const range = rangeFor(today);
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
      children.flatMap((child) =>
        heldDays(item.data(child), range, today, (date) => told?.(child, date) ?? {}).map(
          ([held, data], index) => [
            daysKey(childKey(child), index === 0 ? undefined : held),
            { range: held, data, error: undefined, stale: false },
          ],
        ),
      ),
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
