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

## These cards

- Only the dashboard is offered: no card is listed in Home Assistant's card picker, and none has a
  visual editor or a stub; the dashboard's settings, set in its own editor, are given to every
  card that has them. The cards are placed by the strategy alone, one card for each kind
  of window on a page.
- The overview, Important, Week and Contacts only show, but for an event's window, for **Edit**
  and **Delete** of what is brought, for the ticks of homework done, wherever homework is shown,
  and for the ticks of things packed, wherever what is brought is shown, which change only what
  Aula Connect keeps, on a tap. Coming and going,
  the overview's presence, request and plan windows, an event's window, a new post's
  window, an album's window, a thread's window and the window that clears notifications act in
  Aula only on a tap: one window for what is done, saying what it does and for whom,
  its one button naming it ("Report sick today and send message"), with no dialog to confirm it and no note
  that Aula is told. What cannot be taken back - a sick report, a message - is sent only after a
  choice made in the window, such as the child or the reply written, nothing chosen for the
  user: a tap in a pocket never sends it. A change that could not be sent or that Aula refused
  (`home_assistant_error`, or a refusal of Aula Connect's own) was not done: the window says so and
  offers it again on a tap. Only a change that went to Aula without a good answer is read back,
  and the window says what Aula Connect found: done all the same ("Aula answered with an error, but your answer 'Attending' is registered."), not done, with the change offered again on a tap, or that it cannot
  be seen whether it went through, with **Check again**, which only reads it back and never sends the
  change, the change itself not offered again meanwhile. Where part of it fails, the window says
  what was done and offers the rest again. A post, an album's pictures and a thread are marked read only by their own button, never by
  being shown, with one exception, as Aula does: a picture opened is marked seen, and an album
  opened has its own notifications deleted. What is
  opened closes again by itself.
- The overview shows, in Rows and Columns, each child's day with what to bring and the next
  school days' homework and notes, ticked - in Rows only the first of those days open and each
  later one a line that opens on a tap, in Columns every one open; on Board the children's own
  view - their day, what to pack and their homework - and nothing that is the family's: no
  **Waiting for you**, no requests, no tiles and no **Coming up**.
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
- The day that matters is today while any child's day goes on - until it is checked out, does not
  come, has had its last lesson where Coming and going is not used, or its institution closes - then the
  next school day; the cards
  share one store and one clock per connection, in `src/core/`.
- The layers stay apart: `src/model/` builds plain views from the store's data and imports no
  lit; `src/ui/` renders them with lit's templates (`lit/html.js`) from a small custom element of
  its own (`src/ui/card.ts`), as LitElement would cost the bundle more than it gives.
- The bundle has a budget the build enforces (`vite.config.ts`), with room for ordinary changes.
  When a change needs more, the change raises it, with room again; code is never contorted to stay
  under it.
- Its data is the integration's websocket API, and nothing else:
  - `aula_connect/children` lists the children: `entry_id`, `child_id`, `first_name`, `name`,
    `institution_name`, `own` (whether the login is the user's own: theirs, or no one's), `reads`,
    what the user may read through the entry (`day`, `unread`, `news`, `gallery`, `messages`,
    `contacts`),
    and `allowed`, the changes they may make through it (`sick_reports`, `vacations`,
    `vacation_requests`, `messages`, `read_messages`, `news_seen`, `gallery_seen`,
    `clear_notifications`, `pack_changes`, `presence_plans`, `event_answers`); a login the
    user may do nothing through is not listed, and where none is, the cards say that Aula Connect
    has no children set up or shares none with the user. A change none of a child's entries
    allows is not offered, nor said to be off; a page of what the user may read through no entry is left out of the dashboard, and a page
    whose whole purpose no entry allows, as where the children could not be listed when the
    dashboard was made, says it is turned off. Without `unread`,
    nothing is unread through a login; a login without `own` is not the user's own, and one
    without `reads` reads nothing.
  - Every subscription sends its data at once and then each time it changed, never the same
    twice, and `{"ended": true}` once when the entry is unloaded - reloaded, as when its options
    change, or removed - and nothing after; it never outlives a reload, and the user's rights are
    checked anew at each subscription. Until it has answered, it sends nothing.
  - `aula_connect/week/subscribe` with `entry_id`, `child_id`, `start` (inclusive) and `end`
    (exclusive, at most 21 days) sends the whole range - `week_plan`, `lessons`, `events` (each
    with `occurrence`, the local day of its start where Aula marks it repeating, else null; a
    repeating event is listed once for each of its times, with the same `id`, and the card tells
    them apart by `id` and `occurrence` together),
    `tasks` (each with `done`, whether the family ticked it done), `birthdays`, and what is
    brought: `pack`, by day, the things the child brings, each
    with `name`, `icon` (null without one), `text`, `subject` (the lesson's title it is brought
    for, null for the day itself), `contents` (`name` and `icon`, what it holds for the child),
    `changed` (whether a change made it what it is) and `packed` (whether the family ticked it
    packed that day); `changes`, every change that can apply to the
    child in the range, each with `id`, `children`, `from`, `to` (null until further notice),
    `ends` (where a later change ends it), `kind` (`replace`, `add`, `remove`), `where` (`kind`
    `thing`, `subject` or `day`, and `name`), `thing`, `replaces`, `icon` (the thing brought's,
    null without one), `author` (null for an automation) and `created`; `things`, the
    standard's things in order, `name` and `icon`, to choose from; and `used`, the things typed in
    the child's changes that the standard does not have, `name` and `icon`, newest first, eight at
    the most, to choose from again. The card works out nothing of what is brought, and the
    dashboard has no setting for it; it ends with `{"ended": true}` too when the child's device is disabled,
    after which subscribing for the child is `not_found` until Home Assistant reloads the entry
    for the device enabled again; while Aula no longer lists the child, it sends nothing; errors
    are `not_found` and `invalid_format`.
  - `aula_connect/pack/changes/add` with `entry_id`, `child_ids`, `from`, `to` and `changes`, 1
    to 50, each with `kind`, `where`, `thing`, `replaces` and `icon` (an `mdi:` icon for a thing
    typed, null for none, for a thing of the standard, which has its own, and for a removal), and
    `request`, keeps the changes for the entry's children, all or none, and answers `changes`,
    those kept, `aula_connect/pack/change/icon` with `entry_id`, `change_id` and `icon`
    (null for none) sets the icon of the thing a change brings - in the window that changes what
    is brought, with its save, on each of the child's changes that bring it - and `aula_connect/pack/change/delete` with `entry_id` and
    `change_id` deletes one, where the entry allows `pack_changes`, each on a tap, through the
    entry the child's day is read through; the week's subscription sends what they changed. Nothing of them goes to Aula, and each is safe to
    send again: `request` is one key per window, sent with each of its saves, and an add whose
    `request` kept changes have answers with those changes and adds nothing; deleting a change not
    kept is done; setting an icon again sets nothing more. So one whose answer was lost is offered
    again in its window, not held.
    Their errors are those of the other changes.
  - `aula_connect/pack/preview` with `entry_id`, `child_ids`, `date` and `changes`, 0 to 50, as
    `pack/changes/add` takes them, answers `children`, each `child_id` with `pack`, the day's things
    as the week sends them were the changes kept, and `idle`, the indexes of the changes that would
    change nothing for that child; it only reads and keeps nothing, where the entry allows
    `pack_changes`. The window asks it after each change made in it, never when it opens: for the
    child opened, with the changes that bring a thing to the day or a lesson, for what a thing added
    or swapped in holds, shown under it to change before saving; and for the other children chosen,
    through the entry each is read through, with every change, noting under the changes each one
    idle for a child. While it is asked the list stays as it was, only the newest answer counts, and
    one that failed is said in the window with **Try again**, never keeping the save back.
  - `aula_connect/task/tick` with `entry_id`, `child_id`, `task_id` (text), `date` and `done`
    ticks a task of the week plan done or not, and `aula_connect/pack/tick` with `entry_id`,
    `child_id`, `date`, `thing` (its name) and `done` ticks a thing packed or not on the day it is
    brought, each on a tap, through the entry the child's day is read through. Every user ticks,
    with no right, and nothing of a tick goes to Aula; the week's subscription sends `done` and
    `packed` anew. A tick waits for the connection while it is down, as every change does, by a
    note under its list; it shows at once and is taken back where it fails: `not_found`
    (`task_not_found`, `thing_not_brought`) says the task or the thing is no longer there.
  - `aula_connect/event` with `entry_id`, `event_id` and, where the card knows it, `child_id`
    answers with what Aula tells of one event alone, as it concerns the guardian, the entry's
    children it invites and the child asked for: its description (HTML), place, creator and
    co-organisers, invited groups, how many were invited and answered (never who), the
    guardian's answer, the deadline, `booked`, the time booked for the child asked for (null
    without one), `children`, those of the entry's children Aula lists among the invited, each
    `id` with its `booked` time - empty where Aula lists none, as nothing is guessed - the
    attachments counted, and whether it is private or deleted; `can_answer`, whether the guardian
    may answer it now, with `answer_options` (`accepted`, `declined`); `participants` (null where
    Aula does not ask how many come: `max`, `taken`, `free`, and `adults` and `children`, the
    guardian's earlier answer, each null where not told); `series` (null, or `occurrence`, the
    day of the time asked, and `can_answer_series`); and `meeting` (null, or `can_book`,
    `per_time` and `times`, each with `slot_id`, `index`, `start`, `end`, `location`, `free`,
    `blocked` and `own`, booked for the child asked for; without a child, `can_book` is false).
    It is asked when an event's window opens, again after a change made in it, and for a meeting
    asked without a child, again with the first of the entry's children shown that it invites;
    asked with `occurrence` too where it is known - the week's event's, the notification's, or the
    address's - and again for the time first read, never without knowing it.
    Its errors are `not_found` (the entry, the child or the event), `invalid_format` (a field of
    the wrong kind) and `home_assistant_error`.
  - `aula_connect/event/answer` with `entry_id`, `event_id`, `answer` (`accepted`, `declined`),
    `occurrence` (the time's day where the answer is for it alone, or null) and `adults` and
    `children` (null where Aula does not ask) answers an invitation; `aula_connect/meeting/book`
    and `aula_connect/meeting/move` with `entry_id`, `event_id`, `child_id`, `slot_id` and
    `index` book a time for the child or move it there, and `aula_connect/meeting/decline` with
    the same, the time booked, declines the meeting for all the child's guardians, after a step
    of its own with Aula's warning. Each is sent once, on a tap, through the entry the event was
    read through, where it allows `event_answers`, with nothing chosen for the user: the answer,
    the numbers where Aula asks (at least one where coming, no more than there is room for, 20
    of each at most), the series' choice where Aula offers it, the time. Their errors are those
    of the other changes, and `slot_taken`, a time taken meanwhile, after which the window says
    so and asks the event again for the free times.
  - `aula_connect/today/subscribe` with `entry_id` and `child_id` sends the child's presence, its
    sick-report route (`none` until first read) and memory, and the vacation requests pending,
    like the week; while it is subscribed, the vacation requests are read again once a quarter of
    an hour old. `sick/report` and
    `sick/undo`, `threads` (with `thread_ids`, those to find further back than the newest page),
    `message/reply` (`thread_id`, `text`), `vacations`, `vacation/add`
    (`entry_id`, `child_ids`, `start`, `end`, `comment`), `vacation/delete` (`entry_id`,
    `vacation_id`), `vacation_requests` (the child's requests as last read, each with its days read
    now) and `vacation_request/answer` (`request_id`, the days from today, `comment`) act on a
    tap; a change answers once Aula has taken it, and what it touched is read again after, without
    waiting; their errors are `not_found`, `invalid_format`,
    `not_supported`, `not_allowed`, `not_done`, `unknown` and `home_assistant_error`. `sick/check` (`entry_id`,
    `child_id`) sends nothing: it is asked when the sick window opens at its report step, for a
    route other than `none`, and again for another sender, and answers `route`, `child_found`,
    `same_institution`, `sick_today` and `would_send`, with the same errors; the report waits for
    it. `aula_connect/children` also gives each child's `picture_entity` and its entry's
    `guardian`.
  - Every change sent to Aula - the sick report and taking it back, the message, the vacations, the
    vacation requests' answers, the plans and the names who collect, the invitations' answers and
    the meetings' times, the replies, the read marks, a post, an album and a picture seen, and the
    notifications cleared - is read back by Aula Connect where Aula answers it with an error: found
    done, it answers with its own fields and `after_error: true`; found not done, its error is
    `not_done`; where that cannot be read, `unknown`, with `unsettled_id`, the listed change it
    is, among its translation placeholders. Each tap of a window sends its change
    with `request`, a key of its own, new for every tap and for every item a retry sends again;
    `aula_connect/request` with that key and `age`, the seconds since the tap by the wall clock,
    whose time is kept with its key wherever the key is kept, answers what became of the tap:
    `preparing` (asked again after a second), `unknown` (never made ready, nothing sent: offered
    again), `forgotten` (older than Aula Connect keeps a tap, so that it cannot be told whether it
    went: the window says so, and to look in Aula before sending it again, and offers it again),
    `done` with its `result`, `failed` with its `error`, or `unsettled` with `unsettled_id`, `same`
    and `change`, the listed change's status. It is asked where a change's answer was lost, once connected, and
    where the window's own listed change is listed no more. An album opened and a picture shown,
    sent by themselves, say nothing of how they went, and are not listed.
  - Aula Connect tells which changes are the same and which clash; the cards tell nothing apart
    themselves. `aula_connect/unsettled/subscribe`, with no `entry_id`, sends `changes`, those of
    the user's logins Aula Connect cannot yet see went through, or is sending or has just settled:
    each with `id`, `command` (without `aula_connect/`), `entry_id`, `status` (`sending`,
    `unknown`, `checking`, and for a moment `done` or `not_done`), `sent` (ISO), `about` (`from`
    and `to`, its days or null, for a change of a child's plans `repeat` (`never`, `weekly`,
    `every_2_weeks`), how its days repeat from `from`, and where told `event_id`, `occurrence`,
    `thread_id`, `post_id`, `album_id`, `media_id`, `request_id` and `kind`), `same`, `children` (none for a change of the
    login's own), `found` (by child, `done` or `not_done`, what reading it back found of each so
    far), `title`, `comment`, `text` and `untold`, the fields it does not tell, of which the cards
    say nothing. It is subscribed once per connection, again once the connection is ready, and
    sends `{"ended": true}` like the others. A window shows the listed changes that concern it: of
    a command that can clash with its own, as Aula Connect groups them, then of one of its
    children, or of its login for a change of a login's own, then about what it is about; each in
    words made from the listing's own fields. A window's own change refused or unsure is followed
    by the listed change it names: found done, the window's change is done; found not done, it is
    offered again; a change it clashed with offers it again once that one is settled or listed no
    more, or each of the window's children it has is found `done` or `not_done`, as Aula Connect
    holds a change back per child. **Check again** is `aula_connect/check` with `unsettled_id` alone; it answers `result` and
    `found`, sends nothing to Aula, and what it found is said in the change's own words. A change
    sent while the same is listed is refused with `unsettled` and `same`: it is held as that
    change is, with its **Check again**, never shown as a failure nor offered again. A change Aula
    Connect could not note before sending it is refused with `home_assistant_error` and the
    translation key `not_written`: nothing was sent, and it is offered again. "Waiting for Aula" on
    the overview lists every listed change the cards have words for but one being sent, each
    opening its page and window, with **Check again** until it is settled. Coming and going follows its
    changes the same way, and keeps in memory only a child's day surely not saved, or whose
    save's answer was lost until Aula Connect answers its `request`, with what was written for it; Times shows each listed change of the times on each day it covers, and Pickup people
    each listed change of a name.
  - `aula_connect/posts/subscribe` with `entry_id`, where the entry reads `news`, sends the
    login's newest posts, `posts`, each with `id`, `title`, `html`, `time`, `unread` (while Aula
    has a badge of it, and only for a user who may see what is unread), `important` with
    `important_from` and `important_to`, `author`, `institution`, `groups`, `comments`,
    `attachments` (`name`, `url`, `thumbnail`, `media`) and `children`, the ids of the children
    Aula relates it to; a post that names none is for every child. The posts are read when the
    first subscription of any screen starts, and again only when a notification of a post comes
    while one is subscribed, or on **Refresh**: never at an interval. `aula_connect/post/seen`
    with `entry_id` and `post_id` tells Aula the post was seen, where the entry allows
    `news_seen`, on a tap, and answers `marked`, how many of Aula's notifications of it went; its
    errors are those of the other changes.
  - `aula_connect/albums/subscribe` with `entry_id`, where the entry reads `gallery`, sends the
    login's newest albums, `albums`, each with `id`, `title`, `description`, `time`, `creator`,
    `thumbnails` and `unread`, how many of its pictures Aula has a badge of. The albums are never
    sent older than 45 minutes, as Aula's links to the pictures expire within the hour: they are
    read when a subscription starts and they are 45 minutes old, whoever else is subscribed, 45
    minutes after they were read while one is subscribed, and when a notification of a picture
    comes while one is subscribed. `aula_connect/album` with `entry_id`, `album_id` and
    `index` answers with the `album`, its `total`, and from the `index`th on its `media`, each with
    `id`, `video`, `title`, `description`, `time`, `thumbnail`, `large`, `url`, `by` (who put it
    there), `tagged` (the names of every child tagged), `children` (the entry's children tagged)
    and `unread`; it only reads. The covers, `thumbnail`, `large` and a picture's `url` are Home
    Assistant's own addresses, signed for the user, the same while Aula keeps the picture, which the
    browser keeps a week; a video's `url` is Aula's link. Where the entry allows `gallery_seen`,
    the pictures are marked seen as Aula marks them, each sent once, answering `marked`, how many of Aula's notifications
    went, with the errors of the other changes: `aula_connect/album/opened` with `entry_id` and
    `album_id`, sent when an album is opened, deletes its own notifications, that it was shared
    or had pictures added; `aula_connect/media/shown` with `entry_id` and `media_id`, sent when a
    picture is opened, deletes the badges that it is new or that the guardian is tagged in it;
    and `aula_connect/album/seen` with `entry_id` and `album_id`, on a tap of "Mark as seen",
    deletes the badges of every unseen picture of the album. Neither of the first two asks Aula
    anything where there is nothing to delete.
  - `aula_connect/messages/subscribe` with `entry_id`, where the entry reads `messages`, sends the
    login's newest `threads`, each with `id`, `subject`, `time`, `text` (null for one marked
    sensitive), `read` (by the thread's own read mark, and true for a user who may not see what
    is unread), `sensitive`, `children` and `from` (who started it), and `more`, whether Aula has
    threads further back. The threads are read hourly,
    when a notification of a message comes or goes, and while one is subscribed once a quarter of
    an hour old, at its start too.
    `aula_connect/threads/page` with `entry_id` and `page` (1 and up, the first the one after the
    newest) answers with that page of the threads further back, `threads` as the subscription
    sends them and `more`; it only reads, and is asked as the foot of the Messages list nears the
    screen, one page at a time, never again by itself after it failed: the list says so, with
    "Try again". The threads read further back are kept in the card only while Messages is shown:
    shown anew, or its entry loaded anew, it starts from the newest. Its errors are `not_found`,
    `not_allowed`, `invalid_format` and `home_assistant_error`.
    `aula_connect/thread` with `entry_id` and `thread_id` answers with the `thread` (`id`,
    `subject`, `read` - by its own read mark, and true for a user who may not see what is unread -
    `last_read`, the newest message an unread thread was read to, null where it is read or none
    was, and `children`) and its newest `messages`, each
    with `id`, `kind`, `time`, `html`, `from` (`name`, `role` and `own`) and `attachments` (`name`,
    `kind` - `file`, `media`, `link` or `document` - `url`, null for a document, which opens in Aula
    alone, and for one Aula does not have available, and `thumbnail`); a sensitive thread is
    `not_supported` and is never asked for; one not among the threads last read is looked for
    further back in Aula's list of threads, ten pages at most, and one not there is `not_found`.
    `aula_connect/thread/read` with `entry_id` and `thread_id` tells Aula the thread was read,
    where the entry allows `read_messages`, on a tap, and answers `marked`;
    `aula_connect/thread/unread` with the same tells Aula the thread was not read, as Aula's
    "Mark as unread" does, with the same right, on a tap of a thread the card knows is read,
    and answers `marked`, whether it was sent; `aula_connect/thread/reply` with `entry_id`, `thread_id` and
    `text` replies to everyone in it, where the entry allows `messages`, on a tap, and answers
    `read`, whether the thread was marked read to the reply after; their errors are those of the
    other changes. For a thread read further back, these four also send `page`, the page of
    `aula_connect/threads/page` it was first read on, and Aula Connect looks for it on that page
    and the pages beside it before the newest, so that one further back than ten pages still opens,
    is marked and is replied in; for a thread among the newest they send none.
  - `aula_connect/contact_groups/subscribe` with `entry_id`, where the entry reads `contacts`,
    sends `groups`, each with `id`, `name`, `default` (the one Aula's portal shows first) and
    `children`, the ids of the children in it; they are read when a subscription starts and they
    are a week old. `aula_connect/contacts` with `entry_id` and `group_id` answers with `group`
    (`id`, `name`) and `children`, every child of its contact list in Aula's order, so that the
    whole class is there, each with `id`, `own` (one of the household's own, shown marked),
    `name`, `first_name` and `guardians`, each with `id`, `name`, `first_name`, `relation` (empty
    where not told), `address`, `home_phone`, `mobile_phone`, `work_phone` and `email` (null where
    not shown). The groups are one list to choose from,
    under the children shown in them where they are not all one child's. Aula
    Connect keeps each list in memory a week after it was read, then forgets it; **Refresh**
    forgets them all and reads the groups again, and a reload or an unload forgets them.
    Both only read; a group none of the children is in is `not_found`. Other families' data: kept
    in the card only while it is shown, never in browser storage.
  - `aula_connect/unread/subscribe` with `entry_id`, where the entry reads `unread`, sends
    `unread`, what Aula's notifications leave unread to the login's guardian - an item while Aula
    has a badge of it, its badge and alert one item - by kind (`calendar`, `schedule`,
    `presence`, `messages`, `posts`, `pictures`, Aula's Gallery and Album as one, `documents`,
    `administration`, `file_scanning`), each a list of items with `id` (what the item's badge and
    alert share of their ids), `event_type` (Aula's, in snake case) and Aula's ids of what it is
    about: `child_id`, `event_id`, `response_id`, `post_id`, `thread_id`, `album_id`,
    `media_ids`, `common_file_id` and `document_id`, null or empty where none is told. Of
    `messages` it sends the threads unread by their own read mark, as the entity counts them,
    each with `id` and `thread_id` its thread's id and `event_type` null; of `pictures`, the
    pictures of one album are one item, with every unseen picture's id in `media_ids`, as Aula
    counts its gallery by album. The counts are its items, from it alone, for each login apart,
    with no list read.
  - The subscriptions of the posts, albums, messages, contact groups and what is unread answer
    `not_found` for an entry not loaded, `not_allowed` without their read, and
    `home_assistant_error` where nothing has been read of what they send and it could not be read
    at their start; where something was read before, a read that fails sends that.
    `aula_connect/refresh` with `entry_id` and `kind` (`posts`, `albums`, `threads`, `contacts`,
    `notifications`, each needing its read, `notifications` that of `unread`) reads it on a tap
    of **Refresh**, by Home Assistant's debouncer: it reads at once and answers once it is read,
    but within ten seconds of a read it started, it answers at once and reads at the end of those
    ten seconds, once for every tap meanwhile. The subscriptions send what it changed.
  - `aula_connect/notifications/items` with `entry_id` and `kind` (one of the kinds of
    `unread/subscribe`), where the entry reads `unread`, answers once, for the overview of what is
    unread, with `kind`, `clearable` (whether Aula clears the kind's notifications at once) and
    `items`, the kind's unread items one by one in Aula's order, each with `id`, `event_type`,
    `time` (when Aula last notified it, ISO, or null), the ids of `unread/subscribe` (`child_id`,
    `event_id`, `response_id`, `post_id`, `thread_id`, `album_id`, `media_ids`,
    `common_file_id`, `document_id`) and `title` (the post's, the event's or the vacation
    request's, as the notification tells it, null where it tells none; a post's only where the
    entry reads `news`). An item naming an event has `event`, as `aula_connect/event` answers
    without a child, or null where it cannot be read; Aula Connect reads each event once while an
    unread notification names it, so asking again reads nothing again; and `occurrence`, the local
    day of the start of the time it names where the event repeats, else null, which its window is
    asked for. The overview asks for the
    `calendar` kind's items while something in it is unread, for **Invitationer**: the invitations
    the guardian may answer whose answer is `waiting`, or none where one is required, and the
    meetings, their deadline not passed, with a child shown whose `booked` is null, each event
    once, the first due first, each opening the event's window. The pictures of one album
    are one item, with every unseen picture's id in `media_ids` and how many in `unseen`, and
    `title` the album's only where Aula Connect already holds the album list and the entry reads
    `gallery` (null otherwise: the list is never read for it; the album's window reads its album
    when it opens); a picture whose notification names no album is one item alone. A vacation
    request has `request` (`id`, `child_id`, `title`, `start`, `end`, `deadline`,
    `missing_answer`), or null where it is not among those read. Of `messages`, the items are the
    threads unread by their own read mark, each `id` its thread's id, `time` its newest message's
    and `thread` as `messages/subscribe` sends it, null where the entry does not read `messages`;
    the answer's `notifications` tells apart how many notifications of messages are unread,
    which is what clearing the messages clears. A post is never read alone: it is told by its
    notification and opened through the news. It is asked when the overview shows a kind, and
    again when `unread/subscribe` changes that kind.
  - `aula_connect/notifications/clear` with `entry_id` and `kind`, or none for every part, where
    the entry allows `clear_notifications`, tells Aula once to clear the guardian's notifications
    of the part of Aula the kind is in, as Aula's "clear notifications from" does: `calendar`
    (Calendar), `presence` (Coming and going), `messages` (Messages), `documents` (Documents), `posts`
    and `file_scanning` together (Overview), and `pictures` (Gallery, the notifications of new
    pictures included, though Aula's portal counts them apart); `schedule` and `administration` are `not_supported`. Without `kind`, only the parts with something
    unread are cleared, and nothing is sent where none has. It answers `cleared`, how many unread
    items of each kind it cleared (a kind with none left out), and where the messages were
    cleared `threads_unread`, how many threads stay unread by their own read mark, which clearing
    leaves - a thread marked unread in Aula stays unread; its errors are those of the other
    changes.
  - `aula_connect/plans/subscribe` with `entry_id`, `child_id`, `start` (inclusive) and `end`
    (exclusive, at most 21 days) sends the child's coming and going, like the week: `days`, Monday
    to Friday, each with `date`, `plan` (null, or `id`, `type` - `picked_up_by`, `self_decider`,
    `send_home`, `go_home_with` or null - `entry`, `exit`, `exit_with`, `self_decider_start`,
    `self_decider_end`, `comment`, `spare_time` (`start`, `end`, `comment`, or null), `repeat`
    (`never`, `weekly`, `every_2_weeks`), `repeat_from`, `repeat_to`, `default_entry`,
    `default_exit` and `outside_opening_hours`), `presence` (null, or `check_in` and `check_out`,
    "HH:MM" or null, when the child came and went that day as Aula told it on the day, kept 60
    days) and `locked` (null, `past`, `weekend`,
    `vacation`, `closed` or `too_far`); `types`, the types the child offers in Aula's order;
    `fields` (`entry`, `exit`, `spare_time`), what the family may set; `custody`, whether the
    guardian may plan for the child; `pickup`, `parents` (`name`, `relation`) and `others`
    (`id`, `name`); and `often`, the `entry` and `exit` times ("HH:MM") and the names who
    collected it (`picked_up_by`) Aula Connect found used most in the last 60 days, five of each
    at most, most used first. The store subscribes each child for this week and next; Times browsed to other
    weeks subscribes for that week apart, kept a minute after it moves on; one refused is asked
    again as the others are. A day is planned only where the entry allows `presence_plans`, `custody` is true and
    it is not `locked`; every change goes through the entry the plans are read through.
  - `aula_connect/plan/overlap` with `entry_id`, `child_id`, `date`, `repeat` and `repeat_to`
    answers `overlap`, null or the `start` and `end` (null for none) of the times saved before
    that a repeat overwrites; it only reads, and is asked when a day's window has a repeat or an
    end other than the series' own, the button waiting for it.
  - `aula_connect/plan/save` with `entry_id`, `child_id`, `date`, `exit_type` (the plan's type:
    not `type`, which names the command), `entry`, `exit`, `exit_with`, `self_decider_start`,
    `self_decider_end`, `comment`, `spare_time`, `repeat` and `repeat_to` saves a day, or a series
    from it; `aula_connect/plan/delete_repeat` with `entry_id`, `child_id`, `plan_id` and `date`
    deletes a series from that day on. `aula_connect/pickup/add` with `entry_id`, `child_ids` and
    `name` (2 to 100 characters) adds a name who may collect the children, before a plan naming
    it is saved, and `aula_connect/pickup/delete` with `entry_id` and `pickup_id` deletes one of
    the others. Each is sent once, on a tap, where the entry allows `presence_plans`; the plans'
    subscription sends what they changed, and their errors are those of the other changes.
  - `aula_connect/go_home_with` with `entry_id` and `child_id` answers `children`, those the
    child may go home with, each `name` and `group` (null without one); it only reads, and is
    asked when **Goes home with** is chosen, kept only while the window is open.
  - `aula_connect/opening_hours` with `entry_id`, `child_id`, `start` and `end` (both included, at
    most 62 days apart) answers with the child's institution's `closed_days` (`name`, `start`,
    `end`, both included) and its `days` from `start` to `end` (`date`, `closed`, and `open` and
    `close` as "HH:MM", null when closed or not told); its errors are `not_found`,
    `invalid_format` (a period backward or too long) and `home_assistant_error`.
  - All-day events have days (`YYYY-MM-DD`, the end the day after the last); lessons and other
    events have ISO date-times with offset. `teachers` are full names. A lesson's `status` is
    `normal`, `substitute`, or another value shown as it is.
  - Notes and birthdays come only from a week plan: without one (`week_plan` false) the card
    leaves them out, and says nothing of what is important.
  - The card moves to a new day and week by its own clock, as events come only on change. It
    subscribes again after a lost connection, and lists the children again after `ended`.
  - The store subscribes each child for this week and next; the week card browsed to other weeks
    subscribes for those days apart, kept a minute after it moves on, and comes back to this
    week after ten minutes without a touch.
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
