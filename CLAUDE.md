# Conventions for this repository

A Home Assistant dashboard, installed through HACS, from the Aula Connect integration
(`HairingX/ha_aula_connect`): the dashboard strategy `custom:aula-connect`, whose views are built
from the bundle's card elements - the children's bar and the overview on its first page, and the
pages Important, Week, Coming and going, News, Pictures, Messages, Contacts and Notifications. It shows the
children's day that matters now, when they come and go and who collects them, the timetable with
the calendar's events in it, the week plan's
tasks and notes, the things to bring as Aula Connect works them out from the family's standard
and its changes - each thing with what it holds for the child in a window of its own, changed from
the dashboard where the login allows it - and birthdays, and is read on a phone
and on a shared wall screen, in Danish or English. What each page shows and how the dashboard is
set up: the README.

## The division of work

Agreed with the owner, and broken only where the owner has approved it:

- The cards only show. They choose what to show - which child, which day, when to move on to the
  next one, the words and the layout - and ask Aula Connect for that child and that day.
- Every fact is Aula Connect's, read as it gives it: whether a child came on a day and when, has
  gone, is sick or absent; whether a day is a school day, closed or a vacation; what may be
  changed. The cards never combine its fields into a fact of their own, as another client of the
  same API must show the same thing without rules. Where a fact is missing, Aula Connect is
  changed to give it; the cards do not work it out.
- A value Aula Connect sends as unknown is shown as unknown.

## These cards

- Only the dashboard is offered: no card is listed in Home Assistant's card picker, and none has a
  visual editor or a stub; the dashboard's settings, set in its own editor, are given to every
  card that has them. The cards are placed by the strategy alone, one card for each kind
  of window on a page.
- The overview, Important, Week and Contacts only show, but for the windows of what waits and
  an event's window, for **Edit**
  and **Delete** of what is brought, for the ticks of homework done, wherever homework is shown,
  and for the ticks of things packed, wherever what is brought is shown, which change only what
  Aula Connect keeps, on a tap. Coming and going,
  the overview's presence, request and plan windows, an event's window, a new post's
  window, an album's window, a thread's window and the window that clears notifications act in
  Aula only on what the user does: one window for what is done, saying what it does and for whom,
  its one button naming it ("Report sick today and send message"), with no dialog to confirm it and no note
  that Aula is told. What cannot be taken back - a sick report, a message - is sent only after a
  choice made in the window, such as the child or the reply written, nothing chosen for the
  user: a tap in a pocket never sends it. A change that could not be sent or that Aula refused
  (`home_assistant_error`, or a refusal of Aula Connect's own) was not done: the window says so and
  offers it again on a tap. Only a change that went to Aula without a good answer is read back,
  and the window says what Aula Connect found: done all the same ("Aula answered with an error, but your answer 'Attending' is registered."), not done, with the change offered again on a tap, or that it cannot
  be seen whether it went through, with **Check again**, which only reads it back and never sends the
  change, the change itself not offered again meanwhile. Where part of it fails, the window says
  what was done and offers the rest again. What is opened closes again by itself.
- A post and a thread are marked read once the user leaves them - by the X, the arrow, dragging them
  down, a tap outside, Escape or the browser's back - never by being shown, and never where the
  window closes by itself, the page goes or the connection is lost. They are shown read at once,
  with **Undo**, and Aula is told once its six seconds have passed (`src/ui/read-marks.ts`); a mark
  Aula refused is taken back and said. A thread marked unread in its window is left unread. An
  album's pictures are marked seen by their own button and as Aula does: a picture opened is
  marked seen, and an album opened has its own notifications deleted.
- What waits opens over the overview in one window: the list of its kind, and each of it in the
  list's place, with an address and a step of the history of its own; the arrow and the browser's back go to the
  list, and the X, Escape and a tap outside close it all.
- Each kind - messages, news, pictures, the calendar with the vacations - has its colour, its icon
  and one row (`src/ui/kinds.ts`), the same wherever it is shown; red is for counts alone. What is unread has a bold title and a dot
  of the kind's colour, said to a screen reader, and no label.
- The overview shows, in Rows and Columns, each child's day with what to bring and the next
  school days' homework and notes, ticked - in Rows only the first of those days open and each
  later one a line that opens on a tap, in Columns every one open; on Board each child's
  day, what to pack and its homework as large tiles. A look changes only how the children's day is
  shown: **Waiting for you**, the requests, the tiles and **Coming up** are on every one. What a
  shared screen must not show is kept from its user by Aula Connect's rights, never by the look nor
  by a setting of the cards.
- The dashboard's first page shows only what matters now; what needs the family comes to the
  overview and goes once it is done. When the children come and go, who may collect them,
  sickness, vacations and vacation requests are Coming and going, a page of their own with Aula's three
  parts in Aula's order - Times, Absence and Pickup people - at the path `presence`.
- The children's bar's choice (hidden children, the overview's look, the guardian last acted as)
  is kept per device in browser storage, wrapped in try/catch: ids and words, never a child's
  data. People standing in for children come from configuration.
- Each child is shown once, however many guardians' entries list it, where its day is read
  through one of them, from the first. Whose a login is, what the user signed in may read through
  it and what they may change is Aula Connect's to say: the cards choose nothing of it. The news,
  the pictures, the messages and the contact lists are each read through one login, the first the
  user may read them through, as Aula Connect lists the user's own first.
- The dashboard strategy `custom:aula-connect` is defined as soon as the bundle loads. Its pages are
  Home Assistant's own tabs, which carry no count: what is unread is counted in **Waiting for you**;
  `tabs: false` makes them subviews, reached from the overview's tiles.
- A link to another page is followed by `navigate` of the card alone, on a step of the history that
  says which page it came from: a window it opens leads back there as it closes, and the children's bar
  has a way back on a page without one. A tab the user chose has neither.
- The day that matters is today while any child's day goes on - until it is checked out, does not
  come, has had its last lesson where Coming and going is not used, or its institution closes - then
  the next school day; a break - a run of days off holding a weekday - is shown in each child's day until the
  day before its end, which then has its end as tomorrow, and is one step on the overview; the cards
  share one store and one clock per connection, in `src/core/`.
- The layers stay apart: `src/model/` builds plain views from the store's data and imports no
  lit; `src/ui/` renders them with lit's templates (`lit/html.js`) from a small custom element of
  its own (`src/ui/card.ts`), as LitElement would cost the bundle more than it gives.
- The bundle has a budget the build enforces (`vite.config.ts`), with room for ordinary changes.
  When a change needs more, the change raises it, with room again; code is never contorted to stay
  under it.
- Its data is Aula Connect's websocket API, API 1, and nothing else. What each command takes,
  answers, sends and is refused with is the integration's
  [`docs/websocket-api.md`](https://github.com/HairingX/ha_aula_connect/blob/main/docs/websocket-api.md),
  and nowhere here. `contract/` holds a copy of the integration's contract and golden transcripts,
  from the tag or commit that `contract/source.json` names with the contract's hash;
  `npm run contract -- <tag or sha>` copies them anew. The tests hold every message the cards
  send, and every answer and event the fake `hass` gives, to that copy, refusing a key it does not
  have, replay its transcripts, and fail where a command of it is never sent; a command not yet
  moved to API 1 is listed as pending in the tests until it is. How the cards use it:
  - Every connection asks `aula_connect/info`, again after every reconnect, and the children are
    listed - by the cards and by the dashboard - only once it has answered. Where Aula
    Connect answers `unknown_command` - not set up, or older than API 1 - the cards wait while Home
    Assistant starts, then say that Aula Connect is not loaded or too old; where it speaks
    another API, or an older revision than the cards need, they say which to update, Aula Connect
    or the dashboard, in place of what they show.
  - The children come from `aula_connect/child/subscribe`, once per connection; what the user
    may read and change through each login is its `rights`. A login the user may do nothing
    through is not listed, and where none is, the cards say that Aula Connect has no children set
    up or shares none with the user. A change none of a child's entries allows is not offered, nor
    said to be off; a page of what the user may read through no entry is left out of the
    dashboard, and a page whose whole purpose no entry allows, as where the children could not be
    listed when the dashboard was made, says it is turned off. Without `unread`, nothing is unread
    through a login; a login without `own` is not the user's own.
  - An error is worded by its `translation_key`, with its placeholders, and by its code where the
    cards have no words for the key, never by its English `message`; `not_found` says by its key
    what was not found - the login not loaded, the child, the event, the thread, and so on.
  - A value of an open enum the cards do not know is read as `unknown`, as the contract's client
    rule says, and shown as unknown; a way home or a repeat that is unknown is not saved as
    another, as the user chooses one first. An event's type `other` is Aula's own, and stays a
    value. Whom a plan names - who collects a child, or the child it goes home with - is read from
    its `person`; a guardian of the pickup list is offered and sent by the `text` Aula Connect gives
    of them. Ids are integers; every key is there, null where it could not be read.
    Every period's `end` is excluded - the weeks, the vacations, the requests, the closures, the
    overlap of a repeat, the days off - and the cards show its last day. A day `locked` as `weekend`
    is not shown; of the times used most, the cards offer four times and five names.
  - The store subscribes each child's week, its dates (`aula_connect/day/subscribe`) and its coming
    and going for this week and next; the date a break of them from today on ends on, where it ends
    beyond them, else their dates further on where none of them after today is attended; and the 21
    days before today only for the last date the child attended - whether it was sick or written
    about then - where the sick window asks or none of this week's dates before today is attended,
    until they have come; the week card and Times browsed to other weeks subscribe for those days
    apart, kept a minute after they move on, and the week card comes back to this week after ten
    minutes without a touch. One refused is asked again as the others are. The cards move to a new
    day and week by their own clock, as events come only on change, and subscribe again after a lost
    connection; a subscription that ends is made again where its entry is loaded.
  - The overview's next days leave out the week plan's notes that are no homework on a day the child
    is off (`attends` false) and its school holds no lessons (`school_day` false); a child on a
    vacation while its class has school keeps them, as does a day where that is not known.
  - Notes and birthdays come only from a week plan: without one the cards leave them out, and say
    nothing of what is important. A lesson with a substitute says so, and one whose status is
    unknown says that; any other status says nothing.
  - Every change is sent once, on a tap, through the entry the child's day, the plans or the
    event were read through, with `request_key`, a key of its own, new for every tap and for every
    item a retry sends again; the saves of what is brought, which keep theirs and are never asked
    after, are below. Where its answer was lost, `aula_connect/request/get` with that key
    and `age`, the seconds since the tap by the wall clock, is asked once connected, and where the
    window's own listed change is listed no more: `preparing` is asked again after a second,
    `not_sent` offers the change again, `forgotten` - and any answer the cards cannot read - says
    that it cannot be told whether it went and to look in Aula before sending it again, and offers
    it again.
  - `aula_connect/unsettled/subscribe` is subscribed once per connection. A window shows the listed
    changes that concern it - of a change group its own command is in, as `info`'s `change_groups`
    and the listed change's `groups` say, never a table of the cards', then of one of its children,
    or of its login for a change of a login's own, then about what it is about - each in words made
    from the listing's own fields, saying nothing of what it does not tell. A window's own change
    refused or unsure is followed by the listed change it names: found done, the window's change is
    done; found not done, it is offered again; a change it clashed with offers it again once that
    one is settled or listed no more, or each of the window's children it has is found `done` or
    `not_done`. **Check again** is `aula_connect/unsettled/check`, which sends nothing to Aula; what
    it found is said in the change's own words. A change refused as `unsettled` with the same change
    is held as that change is, never shown as a failure nor offered again; one refused as `not_sent`
    sent nothing, and is offered again. "Waiting for Aula" on the overview lists every listed change
    the cards have words for but one being sent, each opening its page and window by its `groups`
    and `about`, with **Check again** until it is settled. Coming and going keeps in memory only a
    child's day surely not saved, or whose save's answer was lost until Aula Connect answers its
    key, with what was written for it; Times shows each listed change of the times on each day it
    covers, and Pickup people each listed change of a name.
  - `aula_connect/event/get` is asked when an event's window opens, again after a change made in
    it, and for a meeting asked without a child, again with the first of the entry's children
    shown that it invites; with `occurrence` where it is known - the week's event's, the
    notification's or the address's - and again for the time first read. The window answers and
    books with nothing chosen for the user: the answer, the numbers where Aula asks (shaped by
    `info`'s `limits.participants`, too few or too many being Aula Connect's refusal, worded as it
    is), the series' choice where Aula offers it, the time; after `slot_taken` it says so and asks
    the event again.
  - `aula_connect/sick/check` is asked when the sick window opens at its report step, for a route
    other than `none`, and again for another sender; the report waits for it.
    `aula_connect/plan/overlap/get` is asked when a day's window has a repeat or an end other than
    the series' own, the button waiting for it; `aula_connect/go_home_with/list` when **Goes home
    with** is chosen, kept only while the window is open.
  - A tick of a task or a thing packed shows at once, is taken back where it fails, and waits for
    the connection while it is down, by a note under its list; `not_found` of the task or the
    thing says it is no longer there.
  - The window that changes what is brought saves the day shown or the days to a date as dated
    changes, `aula_connect/pack/change/create`, and **Always** as changes of the family's standard,
    `aula_connect/pack/standard/update`; a thing's icon is set by `aula_connect/pack/thing/update`,
    and a thing has no text. It asks its preview after each change made in it, never when it
    opens, with `standard` where the changes are always: for the child opened, with the changes
    that bring a thing, for what a thing holds; for the other children chosen, through the entry
    each is read through, noting the changes idle for each. While it is asked the list stays as it
    was, only the newest answer counts, and one that failed is said with **Try again**, never
    keeping the save back. Each tap's save has a `request_key` of its own for each entry, as a key
    is known across Aula Connect's logins. Its saves are safe to send again, so one whose answer
    was lost is offered again in its window, not held, and sent again under the same keys, so
    that Aula Connect keeps it only once.
  - The news are read through the subscription and **Refresh** alone. The pictures are marked seen
    as Aula marks them: an album opened, a picture opened, and "Mark as seen". Messages asks the
    threads further back a page at a time as the foot of its list nears the screen, never again by
    itself after one failed, saying so with "Try again", and keeps them only while it is shown; a
    sensitive thread is never asked for. Contacts keeps other families' data only while it is
    shown, never in browser storage. The overview asks the unread items of a kind when it shows
    the kind, and again when what is unread changes it; **Invitationer** are the events Aula
    Connect says await the guardian's answer (`awaits_answer`) or have a child shown that needs a
    time (`needs_booking`), each event once, the first due first.
- What is attached to a post or a message, an album's pictures and the pictures of a contact list's
  people are shown in place by one viewer
  (`src/ui/viewer.ts`), and saved by a plain link of Home Assistant's own origin with `download`:
  Home Assistant's apps hand any other link to the browser. A video has controls of the cards' own
  (`src/ui/player.ts`), never the browser's, which take every touch on it, a swipe too. Aula Connect gives each file's address
  and its `format`; the cards never tell a file by its name. A file's window is named in the page's
  address by the key Aula Connect's address of it ends with.
- A person Aula names is shown by one face (`src/ui/kinds.ts`): the picture Aula Connect gives, over
  their initials in the same space, so that nothing moves as it comes or cannot be read.
- PDFs are drawn by pdf.js, as the apps' own browsers show none, or only its first page, within a page. Its
  library, its worker and its decoders are files of their own beside the bundle in `dist/`, copied
  from the package unchanged by `vite.config.ts` and released with it, and read only when a PDF is
  opened; the bundle's budget does not count them. Where they cannot be read, the window offers the
  PDF to be saved.
- A post's, a message's, a week plan's note's and an event's description's text keep Aula's
  paragraphs, line breaks, bold, italic, underline, lists and links to the web, an email address
  or a phone number, and nothing else: the card parses the HTML into those alone and makes each
  element itself, copying no attribute but a link's checked address, never inserting Aula's
  markup. A text cut to one line, as in a list, is plain.
- The tests run the card against a fake `hass` and made-up data (`tests/fixtures/`): no real
  child, school, teacher or text from a real Aula account is ever committed.
- The screenshots in `docs/` are made from the same made-up data: `npm run build`, then
  `node scripts/screenshot.ts --set docs` (Playwright with Chromium, installed outside the
  repository). Every shot is also a test of its layout; the other sets (`review`, `round`,
  `extra`, and `phone`, the pictures and a thread on a phone, upright and on its side, tapped and
  swiped by a finger) are written outside the repository with `--out`.

<!-- BEGIN HairingX/workflows: shared; edit it there -->
## Shared by every card

This section, the workflows and the release tools are the same in every Home Assistant dashboard
card of the owner. They come from `HairingX/workflows`: the workflows in `.github/` are copies of
its template, which call its reusable workflows and actions at `@v2`, and this section is a copy
of its `card/template/CLAUDE.md`. The tests check that the copies agree; a change to any of them
is made there, released, and synced into every repository with its
`common/tools/template.py sync card`. What is this repository's own is above this section.

## Comments and TSDoc

Based on the TSDoc standard and the Google TypeScript Style Guide (Comments and documentation),
held to the rules the owner's Python repositories follow for docstrings.

**TSDoc describes the unit's own contract, and nothing else.**
- Every exported module, class, function, method, property, type and constant has a `/** */`
  comment; a module's is a `@packageDocumentation` comment at its top.
- The first sentence is a one-sentence summary. Add more only when a caller needs it:
  parameters, return value, errors thrown, events fired, side effects, invariants.
- Use `@param`, `@returns` and `@throws` only when they say something the signature does not.
  Never repeat types; TypeScript carries them.
- Describe what the unit does, not who calls it, how other classes use its data, or where its
  result ends up. That knowledge belongs to those other units and goes stale here.

**Comments explain why, never what.**
- Write one only where the code cannot say it: a quirk of Home Assistant's frontend or of a
  browser, a non-obvious constraint, the reason for an order of operations.
- No history: no "used to", "previously", "the old code", "this was a bug". Version control
  holds history; a regression test's name holds the reason it exists.
- No references to other files, classes, line numbers or design-document sections. They rot the
  moment the other side changes.
- No commented-out code. No TODO without an issue reference.

**Keep them short.** A comment longer than a few lines is design rationale; it belongs in
`docs/`, where it can cover several modules at once.

**Tests.** The test name states the behaviour. Add a comment only when the reason is not
obvious from the name - one or two lines, no narrative.

## Conventions

- All documentation, comments and commit messages are in English.
- The card is TypeScript and lit, in `src/`, bundled by vite in library mode into one ES module,
  `dist/<filename>`, `<filename>` being `hacs.json`'s `filename`. `dist/` is built, never
  committed, and in `.gitignore`.
- npm, on the newest Node LTS, installs exactly what the committed `package-lock.json` locks:
  `npm ci`.
- The scripts the tests run: `npm run lint` (eslint, and prettier's check), `npm run typecheck`
  (`tsc --noEmit`, strict), `npm test` (vitest with happy-dom) and `npm run build`. The build
  embeds the version the environment variable `CARD_VERSION` gives it, `0.0.0` without one.
- TypeScript is strict and reports 0 errors, as does eslint: no `@ts-ignore`, `@ts-expect-error`,
  `@ts-nocheck`, `eslint-disable` or `any`, and no rule turned off. Where Home Assistant's
  frontend gives no types, declare the part the card uses, narrowed from `unknown`.
- The tests are vitest, beside the code they test or in `tests/`, and cover every line, branch,
  function and statement of the card; the build fails below 100%, whatever the repository's own
  configuration says.
- Every problem found gets a test that fails without the fix.
- `hacs.json` names the card (`name`), its bundle (`filename`) and the oldest Home Assistant it
  supports (`homeassistant`); the tests check it.
- No real IP addresses, hostnames, serial numbers, email addresses or credentials in tracked
  files. Examples use the documentation ranges, such as 192.0.2.0/24.

## Keeping up with Home Assistant

Best practice is what Home Assistant and HACS require and recommend now; it moves with every
release. After any change to the card or to the packages it uses:

1. Read the Home Assistant developer blog since the last check for changes to the frontend and
   to custom cards, and raise `homeassistant` in `hacs.json` when the card needs something newer.
2. Read HACS's publishing requirements for dashboard repositories again.
3. Try the card on a real Home Assistant with a test build.

## Releasing

**`package.json` in the repository always says `0.0.0`, and the draft release is never
published by hand.** HACS installs the bundle a release carries, as the asset `hacs.json`'s
`filename` names, and only Release builds it: it embeds the release's version in the bundle on
the runner, and refuses a bundle that does not hold that version. Nothing is committed by a
release: the tested commit is tagged, and the version exists only in the tag and the bundle.

1. Merge pull requests into `main`. Release Drafter keeps a draft release proposing the next
   version: a minor bump for the label `breaking-change` or `minor`, a patch otherwise.
   **A new major version is never worked out**, as a label placed wrongly must not release one;
   type it into Release as the override.
2. Wait until the Release Drafter run on `main` has finished. Release refuses a draft that is not
   up to date with `main`.
3. Show the maintainer the draft's notes and its version, and get explicit approval before
   running Release.
4. Run the **Release** workflow from the Actions tab, on `main`, and choose **release
   candidate** or **final release**. It works out the version: the next release candidate of the
   open series (`0.2.0rc1` -> `0.2.0rc2`), or the final release that ends it (`0.2.0`); a draft
   naming a higher version starts a new series. Type a version only for a new major, or to
   override one worked out wrongly: canonical PEP 440, of the kind chosen.

Release refuses any version not higher than every version released, and a version with no pull
request merged since the release before it - for a final release, the final release before it.
It runs the tests and the HACS validation on the exact commit it releases, builds the bundle from
that commit with the version embedded and checks it, tags that commit, and publishes the GitHub
release with the bundle, marked as a pre-release where it is one; HACS offers a pre-release only
to those who switch beta versions on, and then the newest one.

HACS installs a card from the newest final release's assets, so it finds none before the first
final release: until then, its validation is skipped with a notice.

A release candidate's notes are written by GitHub from the pull requests merged since the
previous release candidate or final release, grouped by label as `.github/release.yml` says, and
the draft is kept. A final release's notes are the draft's - the first final release says only
that it is the initial release - and the final release deletes the draft. To change what a
release says, change the pull requests: the title is the line, the labels decide the section.

If publishing fails part-way, **Re-run failed jobs** resumes it: it accepts the tag it pushed on
the same commit, removes a draft an interrupted upload left behind, and uploads the bundle to the
release it already created. **Re-run all jobs** is refused once the version is tagged.

Actions are referred to by their major version where they publish one. Dependabot proposes each update of the npm packages once it is three days old, all
that are no new major version in one pull request a week, and **Merge Dependabot's updates**
merges it once every check passes, then updates the release draft. It assigns the owner only an
update that needs them: a new major version, or one a check fails. The actions are the
template's, kept up to date in HairingX/workflows.

## Testing a branch on a real Home Assistant

HACS installs only releases, pre-releases and the default branch. To try a development branch
on a real Home Assistant, run the **Test build** workflow from the Actions tab on that branch:

1. It tests and validates the branch's commit, then publishes it as a pre-release such as
   `v0.1.0b57`: the next release's version - the draft's, or the patch after the last release
   when there is no draft - with `b<n>` the number of its run, or higher, so that a new test
   build is always higher than any before it and HACS offers it as an update. The branch's
   commit is tagged; the version is set only in the bundle the pre-release carries.
2. In Home Assistant, switch beta versions on for this repository in HACS, and install the test
   build; HACS updates the dashboard resource, so a reload of the browser loads it. Switch beta
   versions off and install the latest release to go back.

A new test build of a branch replaces its previous one, and closing the branch's pull request or
deleting the branch removes them. Test builds never count as releases.

## Branches and pull requests

- Every change goes through a branch and a pull request: `main` takes no push. The ruleset in
  `.github/rulesets/main.json` enforces it, with the checks "Tests and type check" and "HACS"
  required; its only bypass is the owner's, and only for merging a pull request. A change to
  what a user gets - the card's code or documentation - comes with its tests.
- Name every branch by the kind of change, as the release draft's labels follow the name;
  `.github/rulesets/branch-names.json` refuses any other name. `feature/<what>` is labelled
  `feature request`, `fix/<what>` is labelled `bug`, `docs/<what>` is labelled `documentation`,
  and `chore/<what>` - CI, tooling, anything that stays in the repository - is labelled `chore`.
  The release notes list features and fixes; documentation, chores and Dependabot's
  `dependencies` are left out. A change to what a user installs, such as a new package the
  bundle includes, is a `fix/` or a `feature/`, never a `chore/`.
- A pull request's text describes only its own change: what it does and how it was tested. Never
  releases to come, merge order, or other repositories.
- Put `breaking-change` on a pull request that breaks the card's configuration - a `feature/` or
  `fix/` one, as a chore is left out of the notes - and `minor` on one that needs a minor bump;
  both give a minor bump, and a patch is the default. No label gives a major.
<!-- END HairingX/workflows -->
