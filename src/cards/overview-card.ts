/**
 * The overview, `custom:aula-connect-overview-card`: each child's day that matters now in a
 * glance, in the look the children's bar chooses, with the pages to go on to.
 *
 * @packageDocumentation
 */

import { html, nothing, type TemplateResult } from "lit/html.js";

import { fetchNotificationItems, fetchOpeningHours } from "../core/api.ts";
import type { ViewContext } from "../core/context.ts";
import { addDays } from "../core/dates.ts";
import { selection } from "../core/selection.ts";
import { daysKey, type StoreSnapshot } from "../core/store.ts";
import {
  childKey,
  type Child,
  type Day,
  type NotificationItem,
  type NotificationItems,
  type OpeningHours,
  type Read,
  type Unread,
  type Vacation,
} from "../core/types.ts";
import {
  DEFAULT_PATHS,
  resolveOverviewConfig,
  type OverviewConfig,
  type Paths,
} from "../config/family.ts";
import { vacationGroups, vacationOn } from "../model/absence.ts";
import type { Hold } from "../model/child.ts";
import { sourceOf, sourcesOf } from "../model/family.ts";
import { closedBetween, hoursPeriod } from "../model/hours.ts";
import { messagesView, type MessagesView } from "../model/messages.ts";
import { waitingEvents } from "../model/invitation.ts";
import { areaCounts, itemPath } from "../model/notifications.ts";
import { AHEAD_DAYS, overviewView, type OverviewView } from "../model/overview.ts";
import { unreadMessages, unreadPosts, unreadThreads, unseenAlbums } from "../model/unread.ts";
import { followSaves } from "../ui/plan-check.ts";
import { AulaCard } from "../ui/card.ts";
import type { UnreadList, WaitingRow } from "../ui/attention.ts";
import { AbsenceReader } from "../ui/absence-reads.ts";
import { aulaPending } from "../ui/aula-pending.ts";
import { openEvent } from "../ui/event-window.ts";
import { openHours } from "../ui/hours.ts";
import {
  openChild,
  openImportant,
  renderOverview,
  type AbsenceView,
  type ChildLinks,
  type OverviewOptions,
} from "../ui/overview.ts";
import type { OverviewChild } from "../model/overview.ts";
import { renderChildren } from "../ui/overview-children.ts";
import { openAddVacation } from "../ui/vacation.ts";
import {
  applyTheme,
  marksOf,
  childTimes,
  elsewhereLine,
  openDay,
  overviewTimes,
  RecordsLink,
  rowsFor,
  sheetHost,
  snackbar,
  type DayOf,
} from "../ui/presence.ts";
import { recordId, type PlanRecords } from "../ui/records.ts";
import type { SheetChild } from "../ui/sheet.ts";
import { placeRegion, padForSnackbar, settleFocus } from "../ui/presence-dom.ts";
import { sickOptions } from "../ui/sick.ts";
import { base, blocks, details, family, next, presence } from "../ui/styles.ts";

// The overview reads no institution's hours of its own: a day's bounds come with its plans.
const KEEP_HOURS = (): void => undefined;

// Whether an answer is on its way for the first time.
function isComing(load: { readonly data?: unknown; readonly error?: unknown }): boolean {
  return load.data === undefined && load.error === undefined;
}

/** The overview. */
export class AulaConnectOverviewCard extends AulaCard<OverviewConfig, OverviewView> {
  /** The card's styles. */
  static override styles = base + blocks + details + family + presence + next;
  protected override windows = ["important", "hours", "presence"] as const;
  readonly #link = new RecordsLink(() => {
    this.requestUpdate();
  });
  // An open sheet reads the children as the card last rendered them, so that it shows a child's
  // day as it is now, such as a sick report taken back.
  #sheetItems: SheetChild[] = [];
  #theme = "";
  readonly #absenceReads = new AbsenceReader(this.loads(), this.loads());
  readonly #hours = this.loads<OpeningHours>();
  readonly #calendar = this.loads<NotificationItems>();
  readonly #listed = this.loads<NotificationItems>();
  // Each child the overview showed last, with what it was shown with, for the child's window.
  readonly #shown = new Map<number, { item: OverviewChild; options: OverviewOptions }>();

  /** Returns the card's size in a sections view: the section's whole width. */
  getGridOptions(): { columns: string; rows: string; min_columns: number; min_rows: number } {
    return { columns: "full", rows: "auto", min_columns: 6, min_rows: 4 };
  }

  // The day the overview was browsed to; it comes back to the day that matters once no one
  // touched it for a while.
  #browsed: Day | undefined;

  protected override idle(): void {
    super.idle();
    this.#browsed = undefined;
  }

  protected override wantsDays = true;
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
    return overviewView(snapshot, config, ctx, hold, this.#browsed);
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
    const unreadFeed =
      unreadSource && this.feeds.get(this.connection, unreadSource.entry_id, "unread");
    const allUnread = unreadFeed?.data;
    const waitingRows = unreadSource
      ? this.#invitations(view, unreadSource)
      : { rows: [], coming: false };
    const area = (slug: string): string | null =>
      paths.notifications === null ? null : `${paths.notifications}?area=${slug}`;
    const messages = paths.messages === null ? undefined : this.#messages(view, ctx);
    const posts = reading("news") ? unreadPosts(this.#unread(view, "news")) : 0;
    const pictures = reading("gallery") ? unseenAlbums(this.#unread(view, "gallery")) : 0;
    const messagesUnread = messages ? this.#unread(view, "messages") : undefined;
    const threads = unreadThreads(messagesUnread);
    const messageCount = unreadMessages(messagesUnread);
    const { absence, vacation, requestsComing } = this.#absence(view, config, ctx);
    const { plan, elsewhere, times, open } = this.#presence(view, config, ctx);
    const links: ChildLinks = {
      current: (id) => this.#shown.get(id),
      times,
      plan: open,
      vacation,
    };
    const options: OverviewOptions = {
      look: selection().look,
      paths,
      sick: sickOptions(config),
      absence,
      news: posts,
      gallery: pictures,
      messages: messages ? messageCount : undefined,
      notifications: allUnread
        ? areaCounts(allUnread).reduce((sum, item) => sum + item.count, 0)
        : 0,
      attention: {
        requests: absence.requests,
        invitations: waitingRows.rows,
        messages,
        unreadThreads: threads,
        unreadMessages: messageCount,
        news: this.#unreadList(view, "news", posts, paths),
        gallery: this.#unreadList(view, "gallery", pictures, paths),
        paths: {
          requests: config.paths.absence,
          invitations: area("calendar"),
          messages: paths.messages,
          news: area("posts"),
          gallery: area("pictures"),
        },
        coming:
          requestsComing ||
          waitingRows.coming ||
          (unreadFeed !== undefined && isComing(unreadFeed)),
        changed: absence.answered,
      },
      contacts: reading("contacts"),
      browse: (day) => {
        this.#browsed = day;
        this.requestUpdate();
      },
      plan,
      elsewhere,
      links,
      board: config.board,
      tabs: config.tabs,
      hours: new Map(hours.flatMap(({ child, data }) => (data ? [[child.child_id, data]] : []))),
      closed: closedBetween(hours, ctx.today, addDays(ctx.today, AHEAD_DAYS - 1)),
      hoursFailed: hours.some(({ data, error }) => data === undefined && error !== undefined),
      hoursComing: hours.some(isComing),
    };
    this.#shown.clear();
    for (const item of view.children) this.#shown.set(item.child.child_id, { item, options });
    this.#follow(
      view,
      ctx,
      options,
      new Set(hours.flatMap(({ child, error }) => (error === undefined ? [] : [child.child_id]))),
    );
    return html`${aulaPending(this, ctx, paths)}${renderOverview(view, ctx, this, options, renderChildren)}`;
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
      if (address.kind === "important") {
        return () => {
          openImportant(item, ctx, this, options, `important|${String(id)}`);
        };
      }
      if (address.kind === "presence") {
        if (item.today) {
          return () => {
            openChild(item, this, options, `child|${String(id)}`);
          };
        }
        return this.aula.snapshot?.days.get(daysKey(childKey(item.child)))?.error === undefined
          ? "wait"
          : "addressUnavailable";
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

  // A child's times are changed through the entry they are read through, in the sheet Coming and going
  // opens, for the day the overview shows; what was not saved is said where its day is shown.
  #presence(
    view: OverviewView,
    config: OverviewConfig,
    ctx: ViewContext,
  ): Pick<OverviewOptions, "plan" | "elsewhere"> &
    Pick<ChildLinks, "times"> & { readonly open: ChildLinks["plan"] } {
    const records = this.#link.of(this.connection);
    // A save that may have gone through is followed wherever Coming and going's days are shown.
    followSaves(this, records, ctx, KEEP_HOURS);
    this.#sheetItems = view.children.map((item) => ({
      family: {
        child: item.child,
        entries: item.entries,
        today: item.today,
        dates: item.basis.dates,
        error: undefined,
        earlierComing: item.earlierComing,
        showsInstitution: item.showsInstitution,
      },
      entry: item.child,
      hidden: false,
    }));
    const items = this.#sheetItems;
    const contacts = sourceOf(view.children, "contacts");
    const sick = sickOptions(config);
    const host = sheetHost({
      state: this,
      records,
      snapshot: () => this.aula.snapshot,
      children: () => this.#sheetItems,
      refreshHours: KEEP_HOURS,
      contacts: () =>
        contacts && {
          entry: contacts,
          groups: () => this.feeds.get(this.connection, contacts.entry_id, "contact_groups"),
          retry: () => {
            this.feeds.retry(contacts.entry_id, "contact_groups");
          },
        },
      sick: () => this.#sheetItems.map(({ family: child }) => ({ family: child, ...sick })),
      sender: config.sender,
      root: () => this.renderRoot,
    });
    // The overview's times say what was not saved; a change Aula Connect lists is its own line.
    const rows = rowsFor(items, this.aula.snapshot, records, ctx.today, []);
    const online = this.aula.snapshot?.online !== false;
    const actions = {
      online,
      open: (day: string, ids: readonly number[], key: string) => {
        openDay(host, day, ids, key);
      },
      state: this,
    };
    const days = new Map(view.children.map(({ child, focus }) => [child.child_id, focus.day]));
    const show = this.#showIn(records, config.paths.absence);
    // The overview's times show one record of the day shown; a series delete, or a second record
    // of that day, is said elsewhere.
    const away = marksOf(records, ctx.today).filter((mark) => {
      const day = days.get(mark.childId);
      return (
        day !== mark.day ||
        !rows(day).some((each) => each.record !== undefined && recordId(each.record) === mark.id)
      );
    });
    return {
      times: (child, day) => childTimes(rows, child, day, ctx),
      open: (child, day, key) => {
        openDay(host, day, [child.child_id], key);
      },
      plan: (child, show) => {
        const day = days.get(child.child_id);
        const row =
          day === undefined
            ? undefined
            : rows(day).find((each) => each.item.family.child.child_id === child.child_id);
        // The child's head says the times; what was not saved has a line of its own.
        return day && row?.record ? overviewTimes(row, day, ctx, actions, show) : undefined;
      },
      elsewhere: html`${
        away.length > 0 && away.every((record) => record.hidden)
          ? elsewhereLine(away, ctx, show)
          : nothing
      }${snackbar(records, ctx, {
        show,
        name: (child) => this.face(child).name,
        settle: (at) => {
          this.#settle(at, config);
        },
      })}`,
    };
  }

  // Where the snackbar's Luk took the focus with it, it goes to its day's times, else to what is
  // left of Coming and going on the overview.
  #settle(at: DayOf, config: OverviewConfig): void {
    settleFocus(this.renderRoot, [
      `[data-detail="plan|${String(at.childId)}|${at.day}"]`,
      ".kg-elsewhere",
      '[data-detail^="plan|"]',
      `.ov-tile[data-path=${JSON.stringify(config.paths.absence)}]`,
    ]);
  }

  // **Vis** opens Coming and going's times at the day, which brings it into sight with the focus.
  #showIn(records: PlanRecords, path: string | null): ((record: DayOf) => void) | undefined {
    if (path === null) return undefined;
    return (record) => {
      records.focus = { childId: record.childId, day: record.day };
      this.navigate(path);
    };
  }

  // A live region taken off the page with a window would say nothing more.
  protected override windowLeaving(): void {
    this.#link.records?.leave(this.renderRoot);
  }

  override disconnectedCallback(): void {
    this.#link.close();
    super.disconnectedCallback();
  }

  protected override rendered(): void {
    this.#theme = applyTheme(this, this.#theme);
    const records = this.#link.records;
    if (!records) return;
    placeRegion(records, this.renderRoot);
    padForSnackbar(this.renderRoot);
  }

  // The calendar's unread items are read when they change, through the login what is unread is
  // read through; an invitation or a meeting waits while Aula Connect reads it so. Its window is
  // read through the same login, and the items are read again once a change in it is done.
  #invitations(
    view: OverviewView,
    entry: Child,
  ): { readonly rows: WaitingRow[]; readonly coming: boolean } {
    const unread = this.feeds.get(this.connection, entry.entry_id, "unread").data?.calendar ?? [];
    if (unread.length === 0) return { rows: [], coming: false };
    const load = this.#calendar.get(entry.entry_id, JSON.stringify(unread), () =>
      fetchNotificationItems(this.callWS, entry.entry_id, "calendar"),
    );
    const rows: WaitingRow[] = waitingEvents(
      load.data?.items ?? [],
      view.children.map((item) => item.child),
    ).map((item) => ({
      item,
      open: (key) => {
        openEvent(this, entry, item.id, this.listedChildren(), key, {
          changed: () => {
            this.#calendar.refresh();
          },
          occurrence: item.occurrence,
        });
      },
    }));
    return { rows, coming: isComing(load) };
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

  // The unread posts or albums are listed while there are any, read anew as what is unread changes;
  // one no longer unread goes at once, before the list has come again.
  #unreadList(
    view: OverviewView,
    read: "news" | "gallery",
    count: number,
    paths: Paths,
  ): UnreadList {
    const entry = sourceOf(view.children, read);
    const page = paths[read];
    const kind = read === "news" ? "posts" : "pictures";
    const unread = this.#unread(view, read)?.[kind];
    if (!entry || !unread?.length || page === null) return { count, items: [], coming: false };
    const load = this.#listed.get(`${entry.entry_id}|${kind}`, JSON.stringify(unread), () =>
      fetchNotificationItems(this.callWS, entry.entry_id, kind),
    );
    const reads = new Set<Read>([read]);
    // Aula may tell of a post more than once, as when it is changed: it is one row.
    const items = new Map<string, NotificationItem>();
    for (const item of load.data?.items ?? []) {
      const path = itemPath(item, kind, reads, { ...DEFAULT_PATHS, [read]: page });
      const still = unread.some((each) => each.key === item.key);
      if (path !== undefined && still && !items.has(path)) items.set(path, item);
    }
    return {
      count,
      items: [...items].map(([path, item]) => ({ item, path })),
      coming: isComing(load),
    };
  }

  // A child's hours are read once a day, through the entry its day comes through, as every
  // guardian's login tells the same institution's hours.
  #institutions(view: OverviewView, ctx: ViewContext) {
    return view.children.map(({ child }) => ({ child, ...this.#hoursOf(child, ctx) }));
  }

  #hoursOf(child: Child, ctx: ViewContext) {
    const { start, end } = hoursPeriod(ctx.today);
    return this.#hours.get(`${child.entry_id}|${String(child.child_id)}`, ctx.today, () =>
      fetchOpeningHours(this.callWS, child, start, end),
    );
  }

  // The days an answer says a child does not come are its vacation as much as one registered. A
  // child's vacation is registered through the entry Absence registers it through.
  #absence(
    view: OverviewView,
    config: OverviewConfig,
    ctx: ViewContext,
  ): {
    absence: AbsenceView;
    vacation: ChildLinks["vacation"];
    requestsComing: boolean;
  } {
    const { children, parts } = this.#absenceReads.read(
      view.children,
      config.sender,
      this.callWS,
      ctx.today,
    );
    const ongoing = new Map<number, Vacation>();
    const vacations = children.map(({ family, entry, load }) => {
      const away = load.data ?? [];
      const now = vacationOn(away, view.browse?.browsed ?? ctx.today);
      if (now) ongoing.set(family.child.child_id, now);
      return { child: family.child, entry, data: away };
    });
    const last = addDays(ctx.today, AHEAD_DAYS - 1);
    const vacation: ChildLinks["vacation"] = (child) => {
      const allowed = children.filter(
        (item) =>
          item.family.child.child_id === child.child_id && item.entry.allowed.includes("vacations"),
      );
      return allowed.length === 0
        ? undefined
        : (key) => {
            openAddVacation(
              this,
              allowed.map((item) => ({
                ...item,
                family: { ...item.family, dates: item.family.basis.dates, error: undefined },
              })),
              key,
              parts.changed,
            );
          };
    };
    const absence = {
      requests: parts.requests.filter((group) => group.missing),
      requestsFailed: children.some(
        ({ family, requests }) =>
          (family.child.vacation_requests_pending ?? 0) > 0 &&
          requests.data === undefined &&
          requests.error !== undefined,
      ),
      vacationsFailed: children.some(
        ({ load }) => load.data === undefined && load.error !== undefined,
      ),
      vacationsComing: children.some(({ load }) => isComing(load)),
      ongoing,
      coming: vacationGroups(vacations, ctx.today).filter(
        (group) => group.start > ctx.today && group.start <= last,
      ),
      answered: parts.answered,
    };
    return { absence, vacation, requestsComing: children.some((item) => isComing(item.requests)) };
  }

  protected override emptySize(): number {
    return 10;
  }
}
