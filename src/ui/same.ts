/**
 * What a change does in Aula, by its command: two changes that do the same are the same change,
 * though sent apart - through another guardian's login, from another window or device, or with a
 * routing hint such as the page of threads a thread was read on. Aula Connect tells its unsettled
 * changes apart by the same table, so that what the cards hold and what it refuses as `unsettled`
 * agree.
 *
 * A change of the child's in Aula - its presence, its plans and who collects it, its vacations, its
 * time in a meeting, a vacation request's answer for it - is the same whichever login sends it; one
 * of the login's own - its threads, its notifications, the guardian's answer to an invitation -
 * only through that login.
 *
 * @packageDocumentation
 */

import type { ChangeMessage } from "../core/api.ts";
import type { Day } from "../core/types.ts";

type Fields = Readonly<Record<string, unknown>>;

// The message's own fields, which tell nothing of what the change does.
const NOT_ARGUMENTS = new Set(["id", "type", "entry_id", "config_entry_id", "change", "page"]);

function trimmed(text: unknown): string {
  return typeof text === "string" ? text.trim() : "";
}

// Aula Connect lists a comment as null where it may not tell it to the login listing it: one not
// told is never the same as any comment written.
function told(text: unknown): string | null {
  return text === null ? null : trimmed(text);
}

function sorted(ids: unknown): unknown[] {
  return Array.isArray(ids) ? [...(ids as number[])].sort() : [];
}

const PLAN = ["exit_type", "entry", "exit", "exit_with", "self_decider_start", "self_decider_end"];

// A value as it is compared: a time with its seconds as one without, an object by its keys in
// order without those given empty, as Aula Connect keeps what it was sent as validated.
function plain(value: unknown): unknown {
  if (typeof value === "string") return /^\d{2}:\d{2}:00$/.test(value) ? value.slice(0, 5) : value;
  if (Array.isArray(value)) return value.map(plain);
  if (typeof value === "object" && value !== null)
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, each]) => each !== null && each !== undefined && each !== "")
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, each]) => [key, plain(each)]),
    );
  return value ?? null;
}

type Same = (command: string, fields: Fields, day: Day | undefined) => readonly unknown[];

const reply: Same = (_command, fields) => [
  "reply",
  fields.entry_id,
  fields.thread_id,
  trimmed(fields.text),
];

const thread: Same = (command, fields) => [command, fields.entry_id, fields.thread_id];

const SAME: Readonly<Record<string, Same>> = {
  "message/reply": reply,
  "thread/reply": reply,
  "thread/read": thread,
  "thread/unread": thread,
  "sick/report": (command, fields, day) => [command, fields.child_id, day],
  "sick/undo": (command, fields, day) => [command, fields.child_id, day],
  "vacation/add": (command, fields) => [
    command,
    sorted(fields.child_ids),
    fields.start,
    fields.end,
    told(fields.comment),
  ],
  "vacation/delete": (command, fields) => [command, fields.vacation_id],
  "vacation_request/answer": (command, fields) => [
    command,
    fields.request_id,
    fields.child_id,
    [fields.days, told(fields.comment)],
  ],
  "plan/save": (command, fields) => [
    command,
    fields.child_id,
    fields.date,
    PLAN.map((name) => fields[name]),
    trimmed(fields.comment),
    spare(fields.spare_time),
    fields.repeat ?? "never",
    fields.repeat_to,
  ],
  "plan/delete_repeat": (command, fields) => [
    command,
    fields.child_id,
    fields.plan_id,
    fields.date,
  ],
  "pickup/add": (command, fields) => [
    command,
    sorted(fields.child_ids),
    typeof fields.name === "string" ? fields.name.split(/\s+/).filter(Boolean).join(" ") : "",
  ],
  "pickup/delete": (command, fields) => [command, fields.pickup_id],
  "event/answer": (command, fields) => [
    command,
    fields.entry_id,
    fields.event_id,
    fields.occurrence,
    fields.answer,
    fields.adults,
    fields.children,
  ],
  "meeting/book": meeting,
  "meeting/move": meeting,
  "meeting/decline": (command, fields) => [command, fields.event_id, fields.child_id],
  "notifications/clear": (command, fields) => [command, fields.entry_id, fields.kind],
  "post/seen": seen,
  "album/seen": seen,
};

function spare(value: unknown): unknown {
  return typeof value === "object" && value !== null
    ? { ...value, comment: trimmed((value as Fields).comment) }
    : null;
}

function meeting(command: string, fields: Fields): readonly unknown[] {
  return [command, fields.event_id, fields.child_id, fields.slot_id, fields.index];
}

function seen(command: string, fields: Fields): readonly unknown[] {
  return [command, fields.entry_id, fields.post_id, fields.album_id];
}

/**
 * Returns what the change `message` does in Aula, `day` being the day it is for where its command
 * does not say it, as a sick report is for the day it is sent: equal for two changes that do the
 * same. A command not in the table does what its own arguments tell, through its login.
 */
export function sameKey(message: ChangeMessage, day?: Day): string {
  const command = message.type.replace(/^aula_connect\//, "");
  const same = SAME[command];
  if (same) return JSON.stringify(plain(same(command, message, day)));
  const own = Object.fromEntries(
    Object.entries(message).filter(([name]) => !NOT_ARGUMENTS.has(name)),
  );
  return JSON.stringify(plain([command, message.entry_id, own]));
}
