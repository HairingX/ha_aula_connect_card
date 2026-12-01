# Aula Connect Cards

Home Assistant dashboard cards for the Danish school platform Aula, from the
[Aula Connect](https://github.com/HairingX/ha_aula_connect) integration: **the school day** that
matters now, **the week plan** for the days ahead, and **the week** day by day; and for the family,
**the children's bar**, **an overview** of every child's day, **what is important**, and
**Fravær**: the cards that **report a child sick**, and that **answer vacation requests** and
**register vacations** in one, and **the opening hours** and closed days of the children's schools
and institutions; and **the news feed**, Aula's posts read whole. They are
made to be read on a phone in the evening and on a wall screen in the morning, in Danish or
English. The school day cards only show; the family's cards act in Aula only on a tap, and only
once what is sent has been seen. An [Aula dashboard](#dashboard) puts them together.

| School day, on a phone in the evening                                             | The wall screen, two children                                                                 |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| ![The school day card on a phone](docs/day-thu-1930-380-light-blue-da-1child.png) | ![The school day card on a wall screen](docs/day-thu-1930-800-light-blue-da-2child-large.png) |

| Week plan                                                                  | Week                                                              |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| ![The week plan card](docs/weekplan-thu-1930-380-light-blue-da-1child.png) | ![The week card](docs/week-thu-1010-380-light-blue-da-1child.png) |

| During school, in a dark theme                                                        | In English, 12-hour times, an orange primary                                           | The wall in the morning                                                                 |
| ------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| ![The school day card in a dark theme](docs/day-thu-1010-380-dark-blue-da-1child.png) | ![The school day card in English](docs/day-fri-1240-380-light-orange-en-US-1child.png) | ![The wall screen in the morning](docs/day-thu-0715-800-light-blue-da-2child-large.png) |

| The overview, on a phone                                                             | The overview on the wall                                                                          |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| ![The overview on a phone](docs/overview-thu-1000-380-light-blue-da-2child-rows.png) | ![The overview on a wall screen](docs/overview-thu-1000-1216-light-blue-da-2child-large-rows.png) |

The screenshots show made-up data; no real child, school or teacher.

## Installation

You need [Aula Connect](https://github.com/HairingX/ha_aula_connect) **0.0.4 or later** set up:
the cards read the websocket API that release added. An event's window shows all Aula tells of
the event from Aula Connect **0.0.11**.

Through HACS:

1. In HACS, open the menu, choose **Custom repositories**, and add
   `https://github.com/HairingX/ha_aula_connect_card` with the type **Dashboard**.
2. Find **Aula Connect Card** in HACS and download it. HACS adds the dashboard resource; the one
   download holds all three cards.
3. Reload the browser, edit a dashboard, add a card, and choose one of the **Aula Connect**
   cards, or make a new dashboard from the [Aula Connect dashboard](#dashboard).

The family's cards need an Aula Connect with the commands [listed below](#the-api-it-uses); with
an older one, a card says that Aula Connect needs an update. The dashboard needs Home Assistant
2026.11 or later.

Every option can be set in each card's visual editor, or in YAML as below.

## The day the cards show

The cards look at **the school day that matters now**, for each child:

- **Until noon** it is today, when today is a school day.
- **From noon** it is the next school day, as what matters then is what is important for tomorrow, and the bag.
  On a Friday afternoon, a Saturday and a Sunday that is Monday; before a holiday, the first day
  after it.
- The header says which day it is, so that it is never taken for today: **I dag** or
  **I morgen** with the date, or the weekday with its date and "næste skoledag". Today's date tile has a bar in the theme's
  colour.
- A school day is a day with lessons. A weekday without lessons counts when the week plan has a
  note for it or the school an event, as a camp or a trip has; a holiday or a weekend without
  lessons never does. Where a school keeps no timetable in Aula, every weekday is a school day.
- `switch_time` moves noon: `switch_time: "15:00"` keeps today until three, and `"00:00"` keeps
  today all day.

While someone touches the card, the day it shows stays put for a minute. What was opened closes
again when the day moves on, and after ten minutes without a touch, so that a shared screen is
always as it should be.

## School day card

`type: custom:aula-connect-day-card` - the day that matters now, for the phone and the wall.

![The school day card with the whole timetable unfolded](docs/day-thu-1930-380-light-blue-da-1child-timetable-open.png)

- **Above the header**, after noon: what is left of today ("I dag · fri kl. 13.40", with several
  children each child's end), and the days passed over when they are not just a weekend: a
  Saturday's flea market, a holiday with its dates, a weekday with no timetable.
- **The header**: the day, its date, and under it the school hours on a line of their own; then
  the day's birthdays as one line: "Alma, Bo og Carl har fødselsdag". Before a holiday it names
  the holiday, its dates and the day school starts again.
- **The blocks**, in this order unless you choose another. Vigtigt's box, with a flag in its
  corner, and the timetable's bar need no heading; Noter has a quiet one:
  - **Vigtigt** (important), in one box: what the week plan marks as a task for that day -
    homework, a test, a thing to do - every one in full, as it is never folded, or why it marks
    none; then "Husk:" and the things to bring for the day's subjects, from your own
    [packing rules](#things-to-bring), each in its subject's [colour](#subject-names) as in the
    timetable's bar - a subject with no colour is named after its things.
  - **Skema** (timetable): the day as a bar from its first lesson to its last, with the times
    under it where lessons begin and end - its first and last, then every start, then every end,
    as many as have room - a faint line at each full hour and, today, a line at the time it is now.
    Each lesson is a part of the bar in its subject's [colour](#subject-names), grey without one,
    named in full where it has room, else by its abbreviation, else by its colour alone. Lessons
    of one subject with no break between them are one part, so the breaks show. A lesson at the
    time of another goes into it as its subject [merges](#subject-names) - "2 lærere" into the
    lessons it overlaps - or gets a lane of its own under it. The events with a time have an
    outlined lane under the lessons, and each event lasting the whole day a hatched one. A
    substitute's part has its icon after the subject where there is room, else a mark in its
    corner, as has a part with other news, as the subject comes first; its window says what
    changed. A cancelled lesson's is an outline, struck through. A tap
    anywhere on the timetable opens it as a calendar shows a day, and another folds it again; the
    small ⇕ mark at its right end says it can, with no words to read past. Opened, it shows the events lasting the whole day
    first, marked "Hele dagen", then the lessons and the events with a time in the order they
    begin, each lesson with its time first and a line in its subject's colour, its room and
    teachers, the breaks and the lesson going on now. A tap on a lesson or an event there opens
    [its window](#a-lesson-or-an-event-in-full).
  - **Noter** (notes): the week plan's other notes for the day, in a quieter column; each folds
    after six lines with its own "Vis mere", as a teacher may write fifty.

A block with nothing in it for any child is left out, or says so once. Where `order` puts the
timetable before Vigtigt, as the week card does, Vigtigt has no box: Husk follows the timetable,
with a line below it, and what the plan marks follows in rows beside a flag.

### A lesson or an event in full

In the whole timetable, on the school day card and in the week card's open day, a tap on a
lesson or an event opens a window with everything known of it; the week plan is not in it.

![The window of a parent–teacher meeting](docs/day-thu-1930-meeting-380-light-blue-da-1child-event.png)

Its time stands first, as a ticket with the day's tile beside it, and the rest follows in quiet
sections. It has no colour of its own, as colours on the cards mean subjects; only a warning,
such as a deadline passed, is marked.

- **A lesson**: its subject, in its colour, and as Aula names it too where the card writes it out;
  its time; then the room, the teachers by their full names, and a substitute or other news Aula
  has for it.
- **An event**: its title and type, and at once when and where it is, as the week has it. The rest
  is asked of Aula Connect and follows. For a parents' meeting the ticket shows the time booked
  for your child ("Jeres tid") and its room, with the whole meeting's time under it. Then
  **Om samtalen**: another place, and the description as plain text; **Deltagere**: who made it
  and with whom, the groups invited and how many have answered; and last **Svar**: your own
  answer, with a tick when you said yes, and when you gave it, the deadline for answering, marked
  as passed only where you have not answered by it, and how many files are attached (they are seen in Aula). A private or
  deleted event is marked under its title. What Aula has nothing for is left out. Where the rest
  cannot be had, the window says so and shows what it has.

The window only shows: nothing in it answers or changes anything in Aula, and it names no parent
and no other child. It closes with its button, with Escape and at a tap outside it, and by itself
after ten minutes without a touch, as everything opened does; the focus goes back to the lesson or
event it was opened from. On the wall, with `size: large`, it is larger, and an event's people
and answer stand in a column of their own.

## Week plan card

`type: custom:aula-connect-weekplan-card` - the week plan ahead, by the day it is for.

![The week plan card with two children](docs/weekplan-thu-1930-800-light-blue-da-2child.png)

It reads from top to bottom in date order: the days before folded into "Tidligere" at the top,
then the day that matters now and every later day with something in the week plan this week and
next. A week whose plan is not in Aula yet says so. On a wide card one child's days stand in two
columns, and several children each have a column, named once at the top.

`notes` chooses what it shows of the week plan:

- `all`, the default: the whole plan, what it marks as important in boxes and its notes in a
  quieter column under them.
- `tasks`: only what the plan marks as important, in boxes, as in **Vigtigt**.
- `comments`: only the plan's notes, as in **Noter**.

A day with nothing of what it shows says that, in those words: "Intet markeret som vigtigt",
"Ingen noter" or "Intet i ugeplanen" - never that the plan is empty where it only has no box.

![The week plan card with notes: tasks](docs/weekplan-thu-1930-380-light-blue-da-1child-notes-tasks.png)

## Week card

`type: custom:aula-connect-week-card` - the week day by day, for planning.

![The week card on a wide screen](docs/week-thu-1930-800-light-blue-da-1child.png)

This week and next, a row a day: the day that matters now opened, with its blocks as on the
school day card and the teachers' initials in the timetable; the days before it folded into one
row; the rest closed, each summed up in a line: the hours, a flag with how many things the
plan marks as important ("08.00–13.40 · ⚑ 2"), and an event and a birthday, or "2 begivenheder"
and "3 fødselsdage" when there are more. The opened day names itself on one line, with how far
away it is on the other side ("Mandag", "om 3 dage") and its hours under it, and shows its
timetable first, between thin lines, opened whole at a tap on it. Husk follows the bar
it comes from, above the line; what the plan marks follows in rows beside a flag. A day the week plan
marks nothing for says nothing of it. Where the week's plan is not in Aula yet, the opened day
says so first, with a mark, and each closed row has "⚑ ?" in place of its count, so that a day
with nothing important is never taken for one whose plan is still to come. A weekend with something on is one
row, and a holiday's days are one row with its dates. From Friday afternoon this week collapses
and next week opens at Monday:

![The week card on a Sunday evening](docs/week-sun-1800-380-light-blue-da-1child.png)

A day the child's institution is closed says so on its row (**Lukket · Planlægningsdag**), and
after the weeks come the institutions' hours this week and next and the days they are closed
ahead, each institution once, as on the opening hours card.

**‹ and ›** step a week back or ahead, as far as you like: to see what last week's plan said, or
what is on in three weeks. The week browsed is in the page's address (`?uge=2026-W46`), written in
place, so that the back button does not step through the weeks. A week back shows every day as a row of its own. **I dag** brings the
card back, and it comes back by itself after ten minutes without a touch, so a shared screen is
always on this week. With one child the steps sit beside the first week's name; with several,
above the children.

![The week card a week back](docs/week-thu-1010-380-light-blue-da-1child-browsed-back.png)

## Dashboard

The **Aula Connect** dashboard is made from the cards, and shows on its first page only what
matters now: the children's bar and the overview, the whole width. What needs you comes to the
overview by itself - a vacation request awaiting an answer, a child sick yesterday who may still
be - and goes again once it is done. Under it the overview's pages are subviews, each under the
children's bar: **Vigtigt**, **Uge**, **Fravær**, with the
[absence card](#absence-card), **Nyheder**, with the news feed, and **Billeder**, with the
[pictures card](#pictures-card), **Beskeder**, with the [messages card](#messages-card), and
**Kontakter**, with the [contacts card](#contacts-card), and **Notifikationer**, with the
[notifications card](#notifications-card), where Aula Connect lets you see what is unread. Make a new dashboard and choose **Aula Connect**; **Rediger betjeningspanel** in its
menu opens its settings in Home Assistant's own form, as the cards' editors do. The settings are
set once for the whole dashboard and given to every card that has them: the children, whether it
has the sick card and the vacations, the [things to bring](#things-to-bring), the
[subject names](#subject-names), when the next school day takes over (`switch_time`), the people
standing in for children, how each of the overview's looks shows what is important, the message about an
illness, the thread each child's is written in, whether a report goes on to it, and the guardian
to act as. In YAML:

```yaml
strategy:
  type: custom:aula-connect
  children: [1001, 1002] # every child when left out
  sick: true # false leaves reporting sick out: Fravær is then the Ferie/fri card
  vacation: true # false leaves the vacations out: Fravær is then the sick card; both false leave Fravær out
  packing:
    - subject: Idræt
      items: [Idrætstøj, Idrætstaske]
  pack_icons: # an icon for a thing to bring, over the built-in ones
    - thing: Idrætstaske
      icon: mdi:bag-personal
  board: # each look of the overview set apart; see the overview
    important: list
    important_max: 3
    clock: analog
  rows:
    important: button
```

The dashboard is made anew each time it is opened, so it follows the cards' later versions. To
change it beyond its settings, take control of it in the dashboard's menu: Home Assistant writes
out what it made, to be edited as any dashboard.

### Addresses

Every page of the dashboard is its own view, and each window below has an address of its own on
its page, `?aula=<kind>-<ids>`, so that a notification can open exactly that, for example
`/aula/uge?aula=begivenhed-4711`. The address names no login: the window reads it through the
login it reads that kind through, your own first.

| Window                             | Page           | Address                                                                           |
| ---------------------------------- | -------------- | --------------------------------------------------------------------------------- |
| A post                             | Nyheder        | `?aula=opslag-<post>`                                                             |
| An album, a picture in it          | Billeder       | `?aula=album-<album>`, `?aula=billede-<album>-<id>`                               |
| A thread                           | Beskeder       | `?aula=traad-<thread>`                                                            |
| An event or a lesson               | Uge            | `?aula=begivenhed-<id>`, with `?uge=` its week                                    |
| A vacation request                 | Fravær         | `?aula=anmodning-<id>`, the guardian's answer's id                                |
| Reporting sick, Ferie/fri          | Fravær         | `?aula=sygemeld`, `?aula=ferie`                                                   |
| What is important, hours, presence | the overview   | `?aula=vigtigt-<child>`, `?aula=aabningstider-<child>`, `?aula=fremmoede-<child>` |
| A contact                          | Kontakter      | `?aula=kontakt-<group>-<contact>`                                                 |
| An area of what is unread          | Notifikationer | `?omraade=<area>`, such as `?omraade=galleri`, written in place                   |

- A window opened by a tap adds one step to the browser's history, marked as the cards', so that
  the phone's back button closes it and stays on the page. Its **X** closes it and takes that step
  away again: whenever the step it stands on carries the mark, also after a reload of the page,
  the back and forward buttons, or another card taking the window over.
- A picture opened by a tap in an album's window adds a step of its own: the back button closes the
  picture first, then the album.
- A window opened from an address, as from a notification, adds no step: **X** closes it and stays
  on the page, and the back button goes back to where you came from.
- An event's window reads the event by its id, also one outside the weeks shown, and finds the
  child itself among those Aula lists as invited; where several of your children are, you choose,
  and where none is, it says so. A lesson is found in the weeks shown, and where it is several
  children's, you choose.
- A window that acts, such as reporting sick, opens at its first step with nothing chosen: an
  address never sends anything by itself.
- Where what an address names is gone, is not shared with you, is of a child turned off, or is a
  thread marked sensitive, the window opens and says so. A week that does not exist is this week.
- The week browsed on the week card and the Vigtigt page is `?uge=YYYY-Www`, written in place, so
  that the back button does not go week by week. After ten minutes without a touch the window
  closes and the week comes back, as with **X**.
- Each kind of window is opened from its address by one card on the page, the one in the table,
  and the others leave it alone. Home Assistant keeps the address's parameters when another view of
  the dashboard is chosen; as its page goes, a card takes away only its own window and week, where
  the new address still names them, and leaves what a new page names.
- The children's bar's choice and the overview's look are the device's own, never in the address.

### A child's section

A section of its own for one child, with its name, its school day, its week plan and the sick
card, for a view of your own:

```yaml
type: sections
sections:
  - strategy:
      type: custom:aula-connect-child
      child_id: 1001
```

## Children's bar

![The children's bar](docs/children-thu-1000-380-light-blue-da-2child.png)

`custom:aula-connect-children-card` shows a face for each child: the picture Aula Connect has of
the child, or its initial. A tap hides the child on every Aula card of the page, and a second
shows it again; the last child shown stays. The switch at its end chooses the overview's look:
**Rækker**, **Kolonner** or **Tavle**. The choice is kept in the browser, per device; on a wall
screen (`size: large`) every child and the rows come back after ten minutes without a touch.

Where two guardians each have Aula Connect set up for the same children, each child is still
shown once. What is shown, and as whom anything is done, is Aula Connect's to say, by whose each
login is: your phone, signed in as you, reads your own login and acts as you; a wall screen,
signed in as its own user, reads and does only what each login shares with everyone else - the
children's days always, and the news, the pictures or more where it shares them - with nothing
unread on it unless that is shared too.
Each thing is read through one login: your own first, else the first that shares it. There is
nothing to choose.

`people` puts a `person` in a child's place, with that person's name and picture:

```yaml
type: custom:aula-connect-children-card
people:
  - child: 1001
    person: person.ida
look_switch: true
```

## Overview card

![The overview as a board of large tiles](docs/overview-thu-1000-800-light-blue-da-2child-board.png)

`custom:aula-connect-overview-card` shows each child's day that matters now at a glance: its
hours, its day as a bar on one axis for all the children, what to bring with an icon for each
thing, and what the week plan marks as important from that day on. Each note is said whole, its title first and every
line of it: on one line in the rows and columns, on up to three on the board, ending in "…" where
it is longer, and a tap opens them all. Beside the name, the child's
presence today as the institution registers it: at school, here since a time,
coming, gone home, or sick; **Ferie/fri til fre. 30. okt.** on a vacation registered; and
**Syg i går – stadig syg?** for a child sick the school day before, until it is checked in or
`switch_time` comes, as Aula takes a report back by itself the next day. After `switch_time` it
says that it is today's.

Beside the hours, quietly, until when the child's institution is open that day as Aula tells it
(**Åbent til 16.00**); marked where it closes earlier than on the same weekday the other week, and
plain to see where it is closed (**Lukket · Planlægningsdag**). A tap shows its hours this week
and next and the days it is closed ahead.

![A vacation request awaiting an answer, on the overview](docs/overview-thu-1000-380-light-blue-da-2child-request.png)

Under the children, a vacation request awaiting an answer is a row, once for every child it is
asked of: two at most, and a way to Fravær for the rest. Tiles go to what is important, the
week, Fravær, its badge counting the requests awaiting an answer, the news, its badge counting
the posts unread to you, the pictures, counting those unseen, and the messages, counting the
unread threads, and **Notifikationer**, counting everything unread in Aula; **Det sker** lists
what is coming the next seven days once, with the faces of the children it is for, a vacation
registered and a day an institution is closed among it. Where a list of days - Det sker, the important notes' window, the news -
goes into another week, a thin line with the new week's number marks it.

The overview is a snapshot of the day that matters; the week card is for browsing. A tap on a
lesson or an event in a child's bar opens its window, as in the school day card. A tap on the presence opens the day's times, and reports
the child sick from there, where Aula Connect's options allow it; a tap on a request answers it.
On a screen wide enough, the tiles and **Det sker** stand in a column at the right, apart from the
children.

![What waits for the family, on the wall](docs/overview-thu-1000-1920-light-blue-da-2child-large-attention.png)

**Mangler jer** gathers what waits for the family: the vacation requests awaiting an answer and
the unread threads, the first three of each and a way to the page for the rest, and how many posts
are unread and pictures unseen ("2 ulæste opslag", "2 usete billeder"), a tap going to their area
of the [notifications card](#notifications-card) (`notifikationer?omraade=overblik`, `?omraade=galleri`).
The counts come from what Aula Connect says Aula's notifications leave unread, for the login each
is read through: the overview reads neither the posts nor the albums to count them. On a wide
screen it heads the column at the right; on a narrow one it is a row of small symbols at the top,
each with its count, a tap on one opening its list, or the page of what is only counted. A request
awaiting an answer is marked, as that is what must not be forgotten. A tap opens it, and once it
is answered or read it is gone. What is unread is shown only to a user whom Aula Connect lets see
it: a wall screen without that right shows the requests alone.

![What waits, on a wall screen a login shares the children's days, the news and the pictures with](docs/overview-thu-1000-1920-light-blue-da-2child-large-attention-shared.png)

| Mangler jer on a phone                                                                                             | Its list                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| ![The row of what waits, on a phone](docs/overview-thu-1000-358-light-blue-da-2child-phone-portrait-attention.png) | ![The unread threads, on a phone](docs/overview-thu-1000-358-light-blue-da-2child-phone-portrait-attention-list.png) |

Three looks, chosen in the children's bar or kept with `look`:

- **Rækker** (`rows`): a row per child: its hours and presence on one line over its bar, what
  to bring under it, and what is important under that. On a wide screen the face and the name
  stand at the left, as wide as the longest name up to a limit, a longer one ending in "…", and
  the children's bars lined up beside them, as wide as the row; on the wall the school hours
  stand in large under the name.
- **Kolonner** (`columns`): a column per child, with what is important under it.
- **Tavle** (`board`): large tiles for the children themselves, read from across the room: the
  school hours, from and to, in large under the name; today's subjects in the order of the day,
  a tap on one opening its lesson; and the things to pack, each in its subject's colour and with
  its icon, so that a child who cannot read sees what it is for. A tile's icon is large beside
  its word, which is the card's own large text and always whole: a tile is as wide as its word
  needs. With `clock: analog` a clock beside
  the name marks the school hours on its rim, a mark across it at each end reaching in toward the
  hours, and shows the time now; a tap shows it large, and any tap closes it. A child away or
  sick has its presence there instead.

What is important is headed by an orange flag and how much is due on its first day - **4 vigtige
ting til i dag** - and left out where nothing is. Each look is set apart, under `rows`, `columns`
and `board`: `important` is `list`, the default, the next `important_max` notes (3 unless set, up
to 99) under their day, **Mandag · 2. nov.**, a line each with its subject in its colour, and
**+ 2 mere** for the rest; or `button`, the heading alone. An orange line runs down from the flag
through the first day's notes; a later day has a grey dot on a grey line, so that the days stand
apart. On the board a note's line is whole; elsewhere it ends in "…" where it does not fit. A tap
opens all from today on, day by day on the same line, the flag starting it at the first day the
heading counts, where the window opens; its head, whose they are, stays in sight as it scrolls.

```yaml
type: custom:aula-connect-overview-card
look: board # rows, columns or board; the children's bar's when left out
paths: # the views the tiles go to; false leaves a tile out
  important: vigtigt
  weekplan: ugeplan # no tile unless given: the week shows the plan's notes
  week: uge
  absence: fravaer
  news: nyheder
  gallery: billeder
  messages: beskeder # shown only where Aula Connect's options allow reading messages
  notifications: notifikationer # shown only where they allow seeing what is unread
pack_icons: # over the built-in icons, by the thing
  - thing: Blokfløjte
    icon: mdi:music
board:
  important: list # list or button
  important_max: 3 # notes listed, 1 to 99
  clock: analog # digital or analog
rows:
  important: button
```

A thing to bring without an icon of its own gets one by a word in it - a bag for a taske, a bike
for a cykel, a cup for a drikkedunk, a toilet for tisse - and a bag where none is known.

## Important card

![The important card](docs/important-thu-1000-380-light-blue-da-2child.png)

`custom:aula-connect-important-card` shows what the week plan marks as important for a week -
homework, things to bring, things to decide - for the children the bar shows, by the day it is
for, with the faces naming whose it is. The days before today are folded; the
arrows browse a week at a time, and **I dag** comes back, as does the card after ten minutes
without a touch.

## News card

![The news feed](docs/news-thu-1000-380-light-blue-da-2child.png)

`custom:aula-connect-news-card` shows the newest posts of Aula's news feed ("Overblik") for the
login the news comes through: each post's day, title, first words and
author, **Ulæst** on a post Aula counts unread, and **Vigtigt** on one marked important - only while
it is, from its first day important to its last, as Aula shows it. Where the card shows more than one child, each post shows the faces and names
of the children Aula relates it to; a child hidden in the
children's bar hides the posts for it alone. A tap opens the post whole: its
text, its last day important in its **Vigtigt** mark, its files, which open in Aula's own storage, and the groups it
is shared with. Aula Connect keeps the posts for every screen alike: it reads them from Aula when
the first screen shows them, and again only when Aula tells of a new post while one does, never at
an interval, and sends each change to every card; **Opdater**, at the top, has them read from Aula
now. A post is unread while Aula counts it so; its window then has **Markér som læst**, which tells Aula you have
seen it, as opening it in Aula does, where Aula Connect's options allow marking news seen. Nothing is marked read by being shown. A post's text is shown as plain text, never as markup.

## Pictures card

![The pictures](docs/gallery-thu-1000-380-light-blue-da-2child.png)

`custom:aula-connect-gallery-card` shows the newest albums of Aula's gallery for the login the
pictures come through, as tiles: each album's first picture, title and day, and
**2 usete** on one with pictures Aula counts unseen.
A tap opens the album: its day, who made it, what it is about, and its pictures and videos as
tiles, the unseen marked with a dot, 60 at a time with **Vis flere** for the rest. A tap on one
shows it on the whole screen, as large as it fits - a video plays there - with the children
tagged in it, its tile standing in while the large picture comes and the pictures beside it read
ahead. A tap on the picture hides the buttons and the text over it, and the next shows them
again; a double tap shows it from its file at its own size, to be moved about with a finger, and
another as large as it fits. The picture follows the finger: a swipe to the side steps to the one
before or after, reading the album's next 60 at its end, a swipe up shows its information and a
swipe down closes that, or the picture. With a mouse, **‹** and **›** and the arrow keys step
too. **←** at the top left goes back to the album. **ⓘ**, or the **i** key, shows what Aula tells
of the picture, in a sheet under it on a phone and a panel beside it on a wide screen: the album,
its title and description, when it was added, by whom, and every child tagged, by name.
**Hent** saves the picture or
the video; where Aula's storage keeps the page from reading it, it opens on its own, to be saved
from there. **Fuld skærm** hides the browser too, where it lets a page do so. Where the album has unseen pictures its window has
**Markér som set**, which tells Aula you have seen them all, where Aula Connect's options allow
marking pictures seen. As Aula does, where they allow it, opening an album tells Aula it was
opened, which takes away its own notifications that it was shared or had pictures added, and
opening an unseen picture tells Aula it was seen; nothing else is marked seen by being shown. An
album an address names that is no longer among the newest is read by its id. The overview's **Billeder** tile counts the unseen pictures. Aula's
links to the pictures expire within the hour, so Aula Connect never sends albums older than 45
minutes while the card is shown, and reads them again when Aula tells of new pictures; **Opdater**,
at the top, has them read now.

![An album](docs/gallery-thu-1000-380-light-blue-da-2child-album.png)

## Messages card

![The messages](docs/messages-thu-1000-380-light-blue-da-2child.png)

`custom:aula-connect-messages-card` shows the newest threads of Aula's messages for the login the
messages come through, where Aula Connect lets you read them - else the dashboard has no
**Beskeder** page and the overview no tile. Each thread's day, subject,
the newest message's first words, the children it is about and who started it; **Ulæst** on a thread you have not read, and **Følsom** on one marked sensitive. A tap
opens the thread as a conversation, the oldest of its newest messages first: who wrote each and
when, by name, as Aula shows it - **Dig** for you - and what Aula notes,
such as recipients changed; it opens at the newest message. At its foot, staying there while the
conversation scrolls, **Skriv til alle i tråden…** takes a reply, and **Send svar til alle**
sends it, once, to everyone in the thread, where Aula Connect's options allow replying; where it fails, what was written stays to be sent again.
Once sent, the thread is read, as writing in it in Aula leaves it: Aula Connect marks it read to
the reply. An unread thread's window has **Markér som læst**, which tells Aula you have read it, as opening it
in Aula does; nothing is marked read by being shown. A thread marked
sensitive is never read: its window says to read it in Aula. A thread an address names that is no
longer among the newest is found further back by its id. The overview's **Beskeder** tile
counts the unread threads. A message's text is shown as plain text, never as markup.

![A thread](docs/messages-thu-1000-380-light-blue-da-2child-thread.png)

## Contacts card

![The contacts](docs/contacts-thu-1000-380-light-blue-da-2child.png)

`custom:aula-connect-contacts-card` shows the guardians of the groups the children the bar shows
are in - a child's class first, then its other groups, such as the after-school club - where Aula
Connect's options allow the contact lists; else the dashboard has no **Kontakter** page and the
overview no tile. The search finds a guardian by their name or a child's. Each guardian is a
line with whose guardian they are, and a tap opens what they let Aula show of how to reach them:
mobile, home and work phone, email and address. A tap on a number calls it, on the email writes
to it, and on the address asks whether to show it on a map, where it is pinned to navigate to. The household's own guardians are left out. Aula Connect keeps the lists in memory for a
week, never on disk, and the card only while it is shown: a group's guardians are asked when its
list is shown or chosen, and Aula Connect answers from what it keeps; **Opdater**, at the top, has
them read from Aula now.

![A contact](docs/contacts-thu-1000-380-light-blue-da-2child-contact.png)

## Notifications card

![What is unread, by Aula's areas](docs/notifications-thu-1000-380-light-blue-da-2child.png)

`custom:aula-connect-notifications-card` shows what Aula's notifications leave unread to the
guardian of the login what is unread comes through, by Aula's own areas, each with how many:
**Kalender**, **Skema**, **Komme/gå**, **Beskeder**, **Overblik** (the posts), **Galleri**,
**Dokumenter**, **Administration** and **Filscanning**. Where Aula Connect does not let you see
what is unread, the dashboard has no **Notifikationer** page and the overview no tile. A tap on an
area shows its items one by one, as Aula Connect reads each from its notification, so that a post
eighteen pages down the news stands first: an event, a vacation request, a thread, a post, or an
album's unseen pictures as one item ("2 usete billeder"). The area is in the page's address
(`?omraade=galleri`), written in place; **Alle områder** goes back, as does the page by itself
after ten minutes without a touch on a wall. A tap on an item opens its window on its own page by
its address, as a link would: an event on **Uge**, a request on **Fravær**, a thread on
**Beskeder**, a post on **Nyheder**, an album on **Billeder**; what has no window there, such as a
document, is a line that only shows.

![An area's items](docs/notifications-thu-1000-380-light-blue-da-2child-area.png)

At the foot of an area, quietly, **Ryd notifikationer for Galleri** clears the notifications of
the area's part of Aula, as Aula's own "Ryd notifikationer fra" does, and **Ryd alle
notifikationer** under the areas clears every part with something unread, where Aula Connect's
options allow clearing. Aula's parts are Kalender, Komme/gå, Beskeder, Overblik (the posts and file
scanning together), Galleri and Dokumenter; Aula clears nothing of Skema and Administration, which
have no such button. A tap opens a window with Aula's own warning, "Du er ved at rydde ALLE
notifikationer for de valgte områder", the parts and how many, and that it cannot be seen
afterwards what was unread; for the messages, that threads marked unread in Aula stay unread. Its
one button says what it does, "Ryd 2 notifikationer for Galleri", and sends it once; where it
fails, the window says Aula may or may not have done it.

![Clearing an area's notifications](docs/notifications-thu-1000-380-light-blue-da-2child-clear.png)

## Opening hours card

![The opening hours](docs/hours-thu-1000-380-light-blue-da-2child.png)

`custom:aula-connect-hours-card` shows the hours of the schools and institutions the children the
bar shows go to, as Aula tells them: today's at the top, then this week's and next week's, the days
alike told once ("Man–Tors 06.30–17.00"), a day closed with the reason Aula gives, and the days
closed from today on, such as holidays and planning days, the four soonest shown and the rest
folded. A weekend the institution is closed is left out. Children at the same institution share
it; where the card shows more than one child, each institution shows the faces and names of its
children. The hours are read once a
day, for Monday this week to Sunday next week.

## Absence card

![Fravær](docs/absence-thu-1000-380-light-blue-da-2child.png)

`custom:aula-connect-absence-card` is Fravær in one card, as Aula's Komme/gå has it:

- **Meld syg** opens the [sick window](#sick-card), and **Meld ferie/fri** the window that
  registers a vacation, as the [Ferie/fri card](#ferifri-card) does.
- **Mangler svar**: the vacation requests awaiting an answer, each opening its window.
- **I dag og frem**: the children reported sick today - with **Fortryd**, where the report can be
  taken back, in a window of its own - and the vacations registered and not over yet, each
  deletable where Aula allows it. Without either it says **Intet fravær forude**.
- **Besvarede**: the requests answered, folded.

It takes the sick card's settings - `sick_write`, `sick_message`, `sick_threads` and `sender` -
and a way in none of the children's entries allows is left out, with a note that it is turned
off. The sick card and the Ferie/fri card can still be used on their own.

## Sick card

![Reporting sick, with a message](docs/sick-thu-1000-380-light-blue-da-2child-form.png)

`custom:aula-connect-sick-card` has a row for each child, saying whether it is reported sick
today, and one button, **Meld syg**. It opens one window, which asks **Hvem er syg?**: no child is
chosen at first, so nothing is sent until a child is tapped in the window, and one child is
reported at a time. For the child chosen it says what is done - "Ida meldes syg i dag", the day, and whether it can be taken back - and
holds the message about it, so that the button, **Meld syg i dag og send besked**, sends both; the button names no child, as the window shows it. The
window names the institution only where the card shows children at more than one.

- Before the button can be tapped, the card checks that the child can be reported sick from here;
  it sends nothing doing so. Where the child can't be, the window says so and to report sick in
  Aula, and offers no button; where the child is reported sick today already, it says that
  instead.
- **Send også en besked** writes the message with the report: made from `sick_message`, as a
  reply to all in a thread - the one `sick_threads` sets for the child, else the one written in
  last, found however far back it is, shown alone with **Skift** to choose another. The editor offers each child's threads by
  their subject and staff. The message is left out at first where the child has been ill since
  before today, or you wrote from here the weekday before, and with `sick_write: false`; the
  button is then **Meld syg i dag**.
- The report is sent first, then the message. Where the message fails, the window says the child
  is reported sick and the message not sent, with **Send igen**. Where a report can be taken back,
  **Fortryd sygemeldingen** takes it back the same day; where it can't, the window says so before
  you tap. A child reported sick already is chosen the same way, and written about with
  **Send besked**; after a report without a message, **Skriv en besked** writes about that child
  alone.

A child two guardians each have in Aula Connect is reported as the guardian in `sender`, else as
the one used last for the child, else the first; the window lets you choose.

The report and the message show only where Aula Connect's options allow them: reporting sick, and writing in a
thread, are each turned on in an entry's options; what no entry of the child allows is not offered,
and a child whose entries allow neither is not in the window. A guardian is offered for a step only where their entry
allows it.

```yaml
type: custom:aula-connect-sick-card
sick_message: "{name} er syg og bliver derfor hjemme."
sick_threads: # the thread each child's illness is written about in, by Aula's thread id
  - child: 1001
    thread: 12345
sick_write: true # false ends at the report, the message a tap away
sender: Lise Testesen
```

## Ferie/fri card

![The Ferie/fri card](docs/vacation-thu-1000-380-light-blue-da-2child.png)

`custom:aula-connect-vacation-card` holds a family's vacations in one: first the institution's
requests **Mangler svar**, then the vacations registered and not over yet under **Meldt**, their
number beside the title, a vacation that has begun marked **I gang**; then **Holder fri i dag** and
**Meld ferie/fri**, and last the requests answered, folded. The days a request is answered **Kommer ikke** are under **Meldt** too, by the request's title, as they are the child's vacation as much as one registered; the overview shows them as it does one registered. A request asked of several children,
and a vacation registered for several, is one row with their faces.

![Answering a vacation request for two children](docs/vacation-thu-1000-380-light-blue-da-2child-answer.png)

A request is answered day by day, **Kommer** or **Kommer ikke**, with the times the child comes
and goes where the institution asks for them, and a comment, for every child it is asked of at
once: each day says whom its answer is for. Where the children's times differ, or one of them
does not come, **Ret hver for sig** splits that day into one answer for each child, and **Samme
svar til alle** joins it again. **Send svar** sends each child's answer once, saying first for whom;
where one fails, the window says why, and sends again only that one. Days gone by are not
answered, and after the deadline nothing is.

**Meld ferie/fri** registers a vacation for the children chosen, from a first day from today to
a last day within a year, with a comment of up to 250 characters; **Holder fri i dag** opens it
for today. A vacation is deleted once confirmed, for the children chosen of those it is for.
Answering, registering and deleting show only where Aula Connect's options allow them, for the
children whose entry does; otherwise they are not offered.

## Configuration

| Option                 | Cards                    | Default                                                                                                     | What it does                                                                                                                                                                                                        |
| ---------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `children`             | all                      | every child                                                                                                 | The children to show, by Aula's child id, in this order.                                                                                                                                                            |
| `group_by`             | school day, week plan    | `child`                                                                                                     | `child`: each child's own in a [column of its own](#several-children). `block` (school day) or `day` (week plan): the children lined up, block by block or day by day.                                              |
| `switch_time`          | all                      | `"12:00"`                                                                                                   | When the next school day takes over from today. `"00:00"` keeps today all day.                                                                                                                                      |
| `size`                 | all                      | `normal`                                                                                                    | `large` for a wall screen: text 1.5 times as large, and the wall's sizes from a 480 px card.                                                                                                                        |
| `subject_names`        | all                      | none                                                                                                        | [Names, colours and merging](#subject-names) for lesson titles, over the built-in ones.                                                                                                                             |
| `expand_abbreviations` | all                      | `true`                                                                                                      | `false` shows the subjects' abbreviations as Aula has them, in place of the [built-in names](#subject-names).                                                                                                       |
| `info_lines`           | all                      | `6`                                                                                                         | The lines of a note shown before "Vis mere", 0 to 50; `0` shows every note whole.                                                                                                                                   |
| `notes`                | week plan                | `all`                                                                                                       | `all`, `tasks` (what is marked important) or `comments` (the notes): what the card shows of the week plan.                                                                                                          |
| `order`                | school day, week         | none; week: `[timetable]`                                                                                   | The blocks to put first, in this order: `task`, `timetable`, `comment`. The rest follow the standard order: Vigtigt with Husk in it, Skema, Noter.                                                                  |
| `show`                 | school day, week         | everything shown                                                                                            | Hide a block with `false`: `task`, `timetable`, `comment`; `pack: false` leaves Husk out of Vigtigt, `events: false` the events, `birthdays: false` the birthdays.                                                  |
| `timetable`            | school day, week         | `compact`                                                                                                   | `compact` shows the timetable as a bar; `full` opens it whole, still to be folded.                                                                                                                                  |
| `packing`              | school day, week         | none                                                                                                        | [Things to bring](#things-to-bring) when a subject is on the timetable.                                                                                                                                             |
| `weeks`                | week                     | `2`                                                                                                         | `1` shows the week of the day that matters now, `2` this week and next.                                                                                                                                             |
| `people`               | children's bar           | none                                                                                                        | A `person` whose name and picture stand in for a child's, on every card of the page.                                                                                                                                |
| `look_switch`          | children's bar           | `true`                                                                                                      | `false` leaves out the switch between the overview's looks.                                                                                                                                                         |
| `look`                 | overview                 | the bar's                                                                                                   | `rows`, `columns` or `board`, kept whatever the children's bar chooses.                                                                                                                                             |
| `paths`                | overview                 | `vigtigt`, no week plan, `uge`, `fravaer`, `nyheder`, `billeder`, `beskeder`, `kontakter`, `notifikationer` | The views the tiles go to: `important`, `weekplan`, `week`, `absence`, `news`, `gallery`, `messages`, `contacts`, `notifications`; relative to the dashboard unless they begin with `/`; `false` leaves a tile out. |
| `pack_icons`           | overview                 | none                                                                                                        | An mdi icon for a thing to bring, as a list of `thing` and `icon`, over the built-in ones.                                                                                                                          |
| `rows`, `columns`      | overview                 | `important: list`, `important_max: 3`                                                                       | How the look shows what is important: `list`, the next `important_max` notes (1 to 99), or `button`, how much for when.                                                                                             |
| `board`                | overview                 | `important: list`, `important_max: 3`, `clock: digital`                                                     | As `rows`, and `clock`: `analog` adds a clock of the school hours beside the name.                                                                                                                                  |
| `sick_message`         | overview, sick           | a sentence                                                                                                  | The message about the illness; `{name}` is the child's first name.                                                                                                                                                  |
| `sick_threads`         | overview, sick           | the one written in last                                                                                     | The thread each child's illness is written about in: `child` and `thread`, Aula's ids.                                                                                                                              |
| `sick_write`           | overview, sick           | `true`                                                                                                      | `false` ends a report at the report, the message a tap away.                                                                                                                                                        |
| `sender`               | overview, sick, vacation | the one used last                                                                                           | The guardian to act as, by the name Aula Connect gives the entry.                                                                                                                                                   |

A school day card in YAML, every option at its default but the children:

```yaml
type: custom:aula-connect-day-card
children: [1001]
switch_time: "12:00"
group_by: child
size: normal
order: [] # task, timetable, comment; those named come first
show:
  task: true
  pack: true
  timetable: true
  comment: true
  events: true
  birthdays: true
timetable: compact
info_lines: 6
packing: []
expand_abbreviations: true
subject_names: []
```

A week plan card, showing the notes too:

```yaml
type: custom:aula-connect-weekplan-card
children: [1001]
notes: all
```

The child ids are the integration's; the card's editor lists the children by name.

### Things to bring

**Husk**, at the end of Vigtigt, shows your own **packing rules**: what to bring when a subject is on the day's
timetable. Nothing is read from the week plan's text. A rule matches the subject by any of its
names, so `Idræt` matches lessons Aula calls `IDR` or `3.B IDR`:

```yaml
packing:
  - subject: Idræt
    items: [Idrætstøj, Indendørssko, Håndklæde]
  - subject: Svømning
    items: Badetøj
```

While the timetable is hidden, Husk also names the day's subjects: "Fag: Dansk, Matematik,
Engelsk, Musik".

### Subject names

Aula's timetable often has abbreviations where the week plan has names. The cards write the
common ones out - `DAN` Dansk, `MAT` Matematik, `IDR` Idræt, `N/T` Natur/teknologi, `UUV`
Understøttende undervisning, `BHK` Børnehaveklasse, `2Lær` 2 lærere, and more - and compare subjects by them.
Correct or add names, or keep an abbreviation as it is by naming it itself; at a dance school,
`DAN` is Dans:

Prefer the abbreviations? `expand_abbreviations: false` shows every subject as Aula writes it

- "IDR", "DAN" - and keeps the names you give. The cards still know that `IDR` is Idræt, so a
  packing rule for `Idræt` still matches.

```yaml
subject_names:
  - aula: DAN
    name: Dans
  - aula: UUV
    name: Bevægelse
  - aula: KRI
    name: KRI
```

A subject's `color` paints its part of the bar and its line in the whole timetable. Every
built-in subject has one, but "2 lærere", which goes into another lesson; any other subject is
grey. The text on it is black or white, whichever reads better.

| Subject             | Colour    | Subject                     | Colour    |
| ------------------- | --------- | --------------------------- | --------- |
| Dansk               | `#e57373` | Fysik/kemi                  | `#9575cd` |
| Matematik           | `#64b5f6` | Musik                       | `#ba68c8` |
| Engelsk             | `#81c784` | Billedkunst                 | `#f06292` |
| Tysk                | `#ffd54f` | Madkundskab                 | `#dce775` |
| Fransk              | `#9fa8da` | Håndværk og design          | `#bcaaa4` |
| Spansk              | `#ff8a65` | Klassens tid                | `#ce93d8` |
| Idræt               | `#4db6ac` | Understøttende undervisning | `#b0bec5` |
| Svømning            | `#4dd0e1` | Valgfag                     | `#80cbc4` |
| Natur/teknologi     | `#aed581` | Børnehaveklasse             | `#ffcc80` |
| Historie            | `#ffb74d` | Lektiecafé                  | `#fff176` |
| Kristendomskundskab | `#a1887f` | Teknologiforståelse         | `#5c6bc0` |
| Samfundsfag         | `#90a4ae` | Geografi                    | `#4fc3f7` |
| Biologi             | `#66bb6a` |                             |           |

A row in `subject_names` changes only what it gives; the rest stays as built in. Write a colour
as `"#e57373"` or `[229, 115, 115]`, or write `color:` empty for none. A colour, and how a
subject merges, goes with every name of the subject: a colour for `Dansk` also paints the lessons
Aula calls `DAN`, and a subject named anew keeps its colour, as `DAN` named Dans stays red. Rows
for one subject add up, a later one giving only what it says. The editor's colour picker writes
the numbers; a card with a colour written `"#e57373"` is edited in YAML.

`merge` says how a lesson goes into another at its time on the bar, as one part naming both:

- `equal`, the default: into a lesson at the very same time.
- `overlap`: into every lesson it overlaps, as "2 lærere" does unless you say otherwise.
- `never`: it keeps a lane of its own.

Only lessons alike go together: a substitute or a cancelled lesson never goes into one as
planned. Here Dansk is dark blue, Matematik grey, Skak has a colour of its own, and "2 lærere"
goes only into a lesson at the very same time:

```yaml
subject_names:
  - aula: Dansk
    color: "#1565c0"
  - aula: Matematik
    color:
  - aula: Skak
    color: "#8d6e63"
  - aula: 2Lær
    merge: equal
```

## Several children

**One card with several children** gives each child a column of its own: one header when they
have the same day, then each child's name, hours and things of its own, and under them its own
blocks on the school day card, or its own days on the week plan card - the focus day and those
with notes for it. Each column is as long as it needs, so a child with little leaves no gap
beside one with much. With one child, no name is shown. From about 600 px (700 px on a wall) two
children stand side by side, from about 900 px (1100 px) three; more fill two rows, and a phone
shows one child after the other. On the week card each child has a column
of its own, at least 340 px wide (460 px on a wall), alike for every child: as many stand side by
side as the card has room for, and the rest below, in the same columns. With one child, an open
day spreads its blocks over the width. In a sections view a card is as wide as its section: let the section span the view's
columns (`column_span`) for the children to stand side by side.

**Lined up**: `group_by: block` on the school day card, or `group_by: day` on the week plan
card, gives every block or day a part for each child, in the same order and the same column all
the way down, the children named once over the columns, to compare them line by line. Children
at schools with different days have a header each either way.

![The school day card lined up](docs/day-thu-1930-800-light-blue-da-2child-lined-up.png)

**One card per child** shows them one after another: put a card for each child, each with its
own `children`.

## The wall screen

For a tablet on the wall, a sections view with three columns and the school day card spanning two
of them, `size: large`; the week plan card beside it:

```yaml
type: sections
max_columns: 3
sections:
  - type: grid
    column_span: 2
    cards:
      - type: custom:aula-connect-day-card
        size: large
  - type: grid
    cards:
      - type: custom:aula-connect-weekplan-card
```

With `size: large` the header's title is 56 px, each child's hours 36 px and the rest of the text
21 px, read from across a kitchen, and Vigtigt, with Husk, comes first. The first screen of a 1280 × 800 tablet
holds the day, each child's hours and what each child is to bring.

## The API it uses

- `aula_connect/children`, to list the children, with what Aula Connect's options let the user
  read through each entry (`reads`) and the changes in Aula they let the user make (`allowed`). A
  command for what they do not allow is refused with `not_allowed`. Where no entry lets the user
  do anything, the cards say that Aula Connect has no children set up, or shares none with them.
- `aula_connect/week/subscribe`, with a child's `entry_id` and `child_id` and the days from the
  Monday of this week to the Sunday of the next; browsed to other weeks, the week card subscribes
  for those days too, for as long as it shows them and a minute after. The integration sends the range again whenever
  it can have changed; the cards move to a new day and week by their own clock.
- `aula_connect/event`, with an `entry_id`, an event's `event_id` and, where the card knows it,
  a `child_id`, when an event's window is opened; without a child, as from an address, its answer
  says which of the entry's children Aula lists among the invited. An Aula Connect without it
  gives the window what the week has, and the window says that an update shows more.
- `aula_connect/today/subscribe`, with a child's `entry_id` and `child_id`, for the presence, the
  sickness and the vacation requests awaiting an answer, by the cards that show them.
- `aula_connect/sick/check`, with a child's `entry_id` and `child_id`, when the sick window
  opens at its report step, and again for another sender; it sends nothing to Aula.
- `aula_connect/sick/report` and `aula_connect/sick/undo`, with a child's `entry_id` and
  `child_id`, on a tap.
- `aula_connect/threads`, with a child's `entry_id` and `child_id`, when the message about the
  illness is written; `aula_connect/message/reply` with a `thread_id` and the `text`, on a tap.
- `aula_connect/vacations` with a child's `entry_id` and `child_id`;
  `aula_connect/vacation/add` with an `entry_id`, `child_ids`, `start`, `end` and a `comment`, and
  `aula_connect/vacation/delete` with an `entry_id` and a `vacation_id`, on a tap.
- `config_entries/subscribe`, Home Assistant's own, which every user may use: the cards subscribe
  again, and list the children again, once an Aula Connect entry is loaded anew, as after a reload
  or at a start. After a lost connection they subscribe again once it is ready.
- `aula_connect/posts/subscribe`, `aula_connect/albums/subscribe`,
  `aula_connect/messages/subscribe`, `aula_connect/contact_groups/subscribe` and
  `aula_connect/unread/subscribe`, each with an `entry_id`, by the cards that show them: one
  subscription for each entry and kind, shared by every card on the screen. Aula Connect sends the
  data at once and again at each change, and `{"ended": true}` when the entry is unloaded.
  `aula_connect/refresh` with an `entry_id` and a `kind`, on a tap of **Opdater**. The counts of
  what is unread come from `aula_connect/unread/subscribe` alone.
- `aula_connect/post/seen` with an `entry_id` and a `post_id`, on a tap;
  `aula_connect/album` with an `entry_id`, an `album_id` and an `index` when an album is opened
  and for its next pictures; `aula_connect/album/opened` with an `entry_id` and an `album_id` when
  an album is opened, and `aula_connect/media/shown` with an `entry_id` and a `media_id` when an
  unseen picture is opened, where the options allow marking pictures seen;
  `aula_connect/album/seen` with an `entry_id` and an `album_id`, on a tap.
- `aula_connect/thread` with an `entry_id` and a `thread_id` when a thread is opened, and again
  after a reply; `aula_connect/thread/reply` with an `entry_id`, a `thread_id` and the `text`, and
  `aula_connect/thread/read` with an `entry_id` and a `thread_id`, each on a tap.
- `aula_connect/contacts` with an `entry_id` and a `group_id`, by the contacts card, when a group
  is shown or chosen, and on a tap of **Opdater**.
- `aula_connect/notifications/items` with an `entry_id` and a `kind`, by the notifications card,
  when an area is shown and again when what is unread of it changes;
  `aula_connect/notifications/clear` with an `entry_id` and, for one area, its `kind`, on a tap.
- `aula_connect/opening_hours` with a child's `entry_id`, `child_id`, and the `start` and `end` of
  the days asked, both included, by the opening hours, overview and week cards once a day.
- `aula_connect/vacation_requests` with a child's `entry_id` and `child_id` - by the overview only
  while some await an answer - and
  `aula_connect/vacation_request/answer` with a `request_id`, the `days` and a `comment`, on a tap.

## Privacy

The school day, week plan, week, overview, important and opening hours cards only show: they
change nothing in Aula and mark nothing as read. The news, pictures and messages cards mark a
post, an album's pictures or a thread read only on a tap of its button, but for the pictures,
which are marked seen as Aula marks them, an album opened and an unseen picture opened; the
messages card sends a reply only on a tap of **Send svar til alle**, and the notifications card
clears notifications only on a tap of the button in its window. The sick and Ferie/fri cards, and the overview's presence and
request windows, act in Aula only on a tap of a button that names what it does, in a window that
says first what is sent for whom: a report and its message, an answer, a vacation or its deletion. Everything goes through Home Assistant's own
connection to Aula Connect, and nothing anywhere else. The children's bar keeps the children it
hides, the look and the guardian last acted as in the browser's storage on
that device: ids and words, never a child's data. The contact lists are kept in the card only
while it is shown, never in the browser's storage.

## Development

Node 22: `npm ci`, then `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`,
which writes `dist/aula-connect-card.js` and fails above the bundle's budget. `CARD_VERSION` sets
the version the build embeds. The screenshots come from `node scripts/screenshot.ts` after a
build (Playwright with Chromium, installed outside the repository); `--set docs` writes these.

## License

MIT.
