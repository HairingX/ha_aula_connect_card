/**
 * The overview, `custom:aula-connect-overview-card`: each child's day that matters now in a
 * glance, in the look the children's bar chooses, with the pages to go on to.
 *
 * @packageDocumentation
 */

import type { TemplateResult } from "lit/html.js";

import {
  fetchNotificationItems,
  fetchOpeningHours,
  fetchVacationRequests,
  fetchVacations,
} from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { addDays } from "../core/dates.ts";
import { selection } from "../core/selection.ts";
import type { StoreSnapshot } from "../core/store.ts";
import {
  childKey,
  type Child,
  type NotificationItems,
  type OpeningHours,
  type Read,
  type Unread,
  type Vacation,
  type VacationRequest,
} from "../core/types.ts";
import { resolveOverviewConfig, type OverviewConfig } from "../config/family.ts";
import {
  answeredAway,
  requestGroups,
  vacationGroups,
  vacationOn,
  type ChildReads,
} from "../model/absence.ts";
import type { Hold } from "../model/child.ts";
import { senderOf, sourceOf, sourcesOf } from "../model/family.ts";
import { closedBetween, hoursPeriod } from "../model/hours.ts";
import { messagesView, type MessagesView } from "../model/messages.ts";
import { waitingEvents } from "../model/invitation.ts";
import { dayOf, plansFor } from "../model/plans.ts";
import { areaCounts } from "../model/notifications.ts";
import { AHEAD_DAYS, overviewView, type OverviewView } from "../model/overview.ts";
import { unreadPosts, unreadThreads, unseenPictures } from "../model/unread.ts";
import { AulaCard } from "../ui/card.ts";
import type { WaitingRow } from "../ui/attention.ts";
import { openEventById } from "../ui/event-window.ts";
import { openHours } from "../ui/hours.ts";
import {
  openImportant,
  openPresence,
  renderOverview,
  type AbsenceView,
  type OverviewOptions,
} from "../ui/overview.ts";
import type { PlanTarget } from "../ui/plans.ts";
import { sickOptions } from "../ui/sick.ts";
import { base, blocks, details, family } from "../ui/styles.ts";

/** The overview. */
export class AulaConnectOverviewCard extends AulaCard<OverviewConfig, OverviewView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family;
  protected override windows = ["vigtigt", "aabningstider", "fremmoede"] as const;
  readonly #requests = this.loads<VacationRequest[]>();
  readonly #vacations = this.loads<Vacation[]>();
  readonly #hours = this.loads<OpeningHours>();
  readonly #calendar = this.loads<NotificationItems>();

  /** Returns the card's size in a sections view: the section's whole width. */
  getGridOptions(): { columns: string; rows: string; min_columns: number; min_rows: number } {
    return { columns: "full", rows: "auto", min_columns: 6, min_rows: 4 };
  }

  protected override wantsToday = true;
  protected override wantsPlans = true;

  protected override resolve(raw: unknown): OverviewConfig {
    return resolveOverviewConfig(raw);
  }

  protected override view(
    snapshot: StoreSnapshot,
    config: OverviewConfig,
    ctx: ViewContext,
    hold: Hold,
  ): OverviewView {
    return overviewView(snapshot, config, ctx, hold);
  }

  protected override content(
    view: OverviewView,
    config: OverviewConfig,
    ctx: ViewContext,
  ): TemplateResult {
    const hours = this.#institutions(view, ctx);
    // A page the user may read nothing of is left out, with its tile.
    const reading = (read: Read): boolean => sourcesOf(view.children, read).length > 0;
    const paths = {
      ...config.paths,
      ...(reading("news") ? {} : { news: null }),
      ...(reading("gallery") ? {} : { gallery: null }),
      ...(reading("unread") ? {} : { notifications: null }),
    };
    // What is unread is counted, and listed by area, through the login it is read through.
    const unreadSource = sourceOf(view.children, "unread");
    const allUnread =
      unreadSource && this.feeds.get(this.connection, unreadSource.entry_id, "unread").data;
    const area = (slug: string): string | null =>
      paths.notifications === null ? null : `${paths.notifications}?omraade=${slug}`;
    const messages = paths.messages === null ? undefined : this.#messages(view, ctx);
    const posts = reading("news") ? unreadPosts(this.#unread(view, "news")) : 0;
    const pictures = reading("gallery") ? unseenPictures(this.#unread(view, "gallery")) : 0;
    const threads = messages ? unreadThreads(this.#unread(view, "messages")) : new Set<number>();
    const absence = this.#absence(view, config, ctx);
    const options: OverviewOptions = {
      look: selection().look,
      paths,
      sick: sickOptions(config),
      absence,
      news: posts,
      gallery: pictures,
      messages: messages ? threads.size : undefined,
      notifications: allUnread
        ? areaCounts(allUnread).reduce((sum, item) => sum + item.count, 0)
        : 0,
      attention: {
        requests: absence.requests,
        invitations: unreadSource ? this.#invitations(view, unreadSource) : [],
        messages,
        unreadThreads: threads,
        unreadPosts: posts,
        unseenPictures: pictures,
        paths: {
          requests: config.paths.absence,
          invitations: area("kalender"),
          messages: paths.messages,
          news: area("overblik"),
          gallery: area("galleri"),
        },
        changed: () => {
          this.#requests.refresh();
        },
      },
      contacts: reading("contacts"),
      plans: this.#plans(view),
      looks: { rows: config.rows, columns: config.columns, board: config.board },
      hours: new Map(hours.flatMap(({ child, data }) => (data ? [[child.child_id, data]] : []))),
      closed: closedBetween(hours, ctx.today, addDays(ctx.today, AHEAD_DAYS - 1)),
      unreadHours: hours.some(({ data, error }) => data === undefined && error !== undefined),
    };
    this.#follow(
      view,
      ctx,
      options,
      new Set(hours.flatMap(({ child, error }) => (error === undefined ? [] : [child.child_id]))),
    );
    return renderOverview(view, ctx, this, options);
  }

  // A child's important notes, its institution's hours or its presence the page's address names
  // open once what they show has come.
  #follow(
    view: OverviewView,
    ctx: ViewContext,
    options: OverviewOptions,
    failed: ReadonlySet<number>,
  ): void {
    this.follow((address) => {
      const [id] = address.ids;
      const item = view.children.find((found) => String(found.child.child_id) === id);
      if (!item) {
        const listed = this.listedChildren().some((child) => String(child.child_id) === id);
        return listed ? "addressGone" : "addressChild";
      }
      // Each opens as by a tap on its button, which has the focus once it closes.
      if (address.kind === "vigtigt") {
        return () => {
          openImportant(item, ctx, this, options, `important|${String(id)}`);
        };
      }
      if (address.kind === "fremmoede") {
        const { presence } = item;
        if (presence) {
          return () => {
            openPresence(item, presence, this, options, `presence|${String(id)}`);
          };
        }
        if (this.aula.snapshot?.today.get(childKey(item.child))?.error !== undefined) {
          return "addressUnavailable";
        }
        return item.today ? "addressNoPresence" : "wait";
      }
      const data = options.hours.get(item.child.child_id);
      if (data) {
        return () => {
          openHours(this, item.child, data, `hours|${String(id)}`);
        };
      }
      return failed.has(item.child.child_id) ? "addressUnavailable" : "wait";
    });
  }

  // A plan is changed through the entry it is read through, whose ids and custody it has.
  #plans(view: OverviewView): Map<number, PlanTarget> {
    const snapshot = this.aula.snapshot;
    const plans = new Map<number, PlanTarget>();
    for (const { child, focus } of view.children) {
      const data = snapshot && plansFor(snapshot, child)?.data;
      const day = dayOf(data, focus.day);
      if (data && day) plans.set(child.child_id, { child, entry: child, data, day });
    }
    return plans;
  }

  // The calendar's unread items are read when they change, through the login what is unread is
  // read through; an invitation or a meeting waits while Aula Connect reads it so. Its window is
  // read through the same login, and the items are read again once a change in it is done.
  #invitations(view: OverviewView, entry: Child): WaitingRow[] {
    const unread = this.feeds.get(this.connection, entry.entry_id, "unread").data?.calendar ?? [];
    if (unread.length === 0) return [];
    const items = this.#calendar.get(entry.entry_id, unread.map((item) => item.id).join(), () =>
      fetchNotificationItems(this.callWS, entry.entry_id, "calendar"),
    ).data?.items;
    return waitingEvents(
      items ?? [],
      view.children.map((item) => item.child),
    ).map((item) => ({
      item,
      open: (key) => {
        openEventById(
          this,
          entry,
          item.id,
          this.listedChildren(),
          key,
          undefined,
          () => {
            this.#calendar.refresh();
          },
          item.event.details.series?.occurrence,
        );
      },
    }));
  }

  // With no login, the tile is left out.
  #messages(view: OverviewView, ctx: ViewContext): MessagesView | undefined {
    const logins = sourcesOf(view.children, "messages");
    if (logins.length === 0) return undefined;
    return messagesView(
      logins.map((entry) => {
        const feed = this.feeds.get(this.connection, entry.entry_id, "messages");
        return { entry, ...feed, data: feed.data?.threads };
      }),
      ctx.zone,
      view.children.map((item) => item.child),
    );
  }

  // What is unread of a kind is counted for the login the kind is read through, where the user may
  // see what is unread through it.
  #unread(view: OverviewView, read: Read): Unread | undefined {
    const entry = sourceOf(view.children, read);
    return entry?.reads.includes("unread") === true
      ? this.feeds.get(this.connection, entry.entry_id, "unread").data
      : undefined;
  }

  // A child's hours are read once a day, through the entry its day comes through, as every
  // guardian's login tells the same institution's hours.
  #institutions(view: OverviewView, ctx: ViewContext) {
    const { start, end } = hoursPeriod(ctx.today);
    return view.children.map(({ child }) => {
      const { data, error } = this.#hours.get(
        `${child.entry_id}|${String(child.child_id)}`,
        ctx.today,
        () => fetchOpeningHours(this.callWS, child, start, end),
      );
      return { child, data, error };
    });
  }

  // The requests are read each day, and again when the number awaiting an answer changes; the
  // vacations each day, as a wall screen stays for days. The days an answer says a child does
  // not come are its vacation as much as one registered.
  #absence(view: OverviewView, config: OverviewConfig, ctx: ViewContext): AbsenceView {
    const requests: ChildReads<VacationRequest>[] = [];
    const vacations: ChildReads<Vacation>[] = [];
    const ongoing = new Map<number, Vacation>();
    let unread = false;
    let unreadVacations = false;
    for (const item of view.children) {
      const id = String(item.child.child_id);
      const pending = item.today?.vacation_requests_pending ?? 0;
      const asked = senderOf(item, config.sender, "vacation_requests");
      const answers = this.#requests.get(
        `${asked.entry_id}|${id}`,
        `${String(pending)}|${ctx.today}`,
        () => fetchVacationRequests(this.callWS, asked),
      );
      unread ||= pending > 0 && answers.data === undefined && answers.error !== undefined;
      requests.push({ child: item.child, entry: asked, data: answers.data });
      const entry = senderOf(item, config.sender, "vacations");
      const read = this.#vacations.get(`${entry.entry_id}|${id}`, ctx.today, () =>
        fetchVacations(this.callWS, entry),
      );
      unreadVacations ||= read.data === undefined && read.error !== undefined;
      const registered = read.data ?? [];
      const away = [...registered, ...answeredAway(answers.data ?? [], registered)];
      vacations.push({ child: item.child, entry, data: away });
      const now = vacationOn(away, ctx.today);
      if (now) ongoing.set(item.child.child_id, now);
    }
    const last = addDays(ctx.today, AHEAD_DAYS - 1);
    return {
      requests: requestGroups(requests, ctx.today).filter((group) => group.missing),
      unread,
      unreadVacations,
      ongoing,
      coming: vacationGroups(vacations, ctx.today).filter(
        (group) => group.start > ctx.today && group.start <= last,
      ),
      answered: () => {
        this.#requests.refresh();
      },
    };
  }

  protected override emptySize(): number {
    return 10;
  }
}
