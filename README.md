# Aula Connect Cards

A Home Assistant dashboard for the Danish school platform Aula, from the
[Aula Connect](https://github.com/HairingX/ha_aula_connect) integration: on its first page the
children's bar and an overview of every child's day that matters now, and pages for what is
important, the week day by day, Coming and going - planning when a child comes and who collects it,
reporting a child sick, answering vacation requests and registering vacations - the news, the pictures, the messages, the contact lists and what is
unread in Aula. It is made to be read on a phone in the evening and on a wall screen in the
morning, in Danish or English. Its pages only show, but for what acts in Aula on a tap, and only
once what is sent has been seen.

![The overview on a wide screen, with what waits for the family on the right](docs/overview-thu-1000-1216-light-blue-en-US-2child-tour.png)

| On a phone                                                                              | On a wall screen, in the dark                                                                           |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| ![The overview on a phone](docs/overview-thu-1000-380-light-blue-en-US-2child-tour.png) | ![The overview as a board for the children](docs/overview-thu-1000-800-dark-blue-en-US-2child-tour.png) |

### A tour of the pages

| Week                                                                             | Important                                                                                           | Coming and going                                                                                          |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| ![The week, day by day](docs/week-thu-1010-380-light-blue-en-US-1child-tour.png) | ![What the week plan marks important](docs/important-thu-1000-380-light-blue-en-US-2child-tour.png) | ![When each child comes and who collects it](docs/presence-thu-1000-380-light-blue-en-US-2child-tour.png) |
| The timetable with the calendar's events in it, homework and notes.              | What the week plan marks important, day by day.                                                     | Times, absence and the people who may collect.                                                            |

| News                                                                 | Pictures                                                                | Messages                                                                 |
| -------------------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| ![The news](docs/news-thu-1000-380-light-blue-en-US-2child-tour.png) | ![An album](docs/gallery-thu-1000-380-light-blue-en-US-2child-tour.png) | ![A thread](docs/messages-thu-1000-380-light-blue-en-US-2child-tour.png) |
| The posts, with what is unread marked.                               | The albums, opened in a window.                                         | The threads, read and answered in Home Assistant.                        |

| Contacts                                                                          | Notifications                                                                               |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| ![The contact lists](docs/contacts-thu-1000-380-light-blue-en-US-2child-tour.png) | ![What is unread in Aula](docs/notifications-thu-1000-380-light-blue-en-US-2child-tour.png) |
| The class's contact lists, never stored.                                          | What is unread in Aula, by area.                                                            |

The screenshots show made-up data, in Danish as Aula is; no real child, school or teacher.

## Installation

You need [Aula Connect](https://github.com/HairingX/ha_aula_connect) set up, speaking the websocket
API [listed below](#the-api-it-uses); with an Aula Connect that speaks another, the dashboard says
which to update. The dashboard needs Home Assistant 2026.11 or later.

Through HACS:

1. In HACS, open the menu, choose **Custom repositories**, and add
   `https://github.com/HairingX/ha_aula_connect_card` with the type **Dashboard**.
2. Find **Aula Connect Card** in HACS and download it. HACS adds the dashboard resource.
3. Reload the browser, and make a new dashboard from the [Aula Connect dashboard](#dashboard).

## Dashboard

In **Settings > Dashboards**, add a dashboard and choose **Aula Connect**. Its first page shows only
what matters now: the children's bar and the overview, the whole width. What needs you comes to
the overview by itself - a vacation request awaiting an answer, a child sick yesterday who may
still be - and goes again once it is done. The overview's pages are Home Assistant's own tabs at
the top, each by its icon, and each under the children's bar: [Important](#important), [Week](#week),
[Coming and going](#coming-and-going), [News](#news), [Pictures](#pictures), [Messages](#messages),
[Contacts](#contacts) and [Notifications](#notifications). With `tabs: false` they are
subviews instead, reached from the overview's tiles, with a back arrow. A page of what Aula Connect
lets you read nothing of - the news, the pictures, the messages, the contact lists or what is
unread - is left out, with its tab or tile.
Where the children cannot be listed when the dashboard is made, or none are, as while Home
Assistant starts and Aula Connect logs in, every page is there.

**Rediger betjeningspanel** in the dashboard's menu opens its settings in Home Assistant's own
form. They are set once for the whole dashboard, and every page that has them follows them. In
YAML, every option:

```yaml
strategy:
  type: custom:aula-connect
  children: [1001, 1002] # every child when left out
  sick: true # false leaves reporting sick out of Coming and going
  vacation: true # false leaves the vacations out of Coming and going; both false leave its Absence out
  tabs: true # false: the pages as subviews, reached from the overview's tiles
  subject_names:
    - aula: UUV
      name: Bevægelse
  people:
    - child: 1001
      person: person.ida
  board:
    clock: analog
  sick_message: "{name} is ill and is staying at home."
  sick_threads:
    - child: 1001
      thread: 12345
  sick_write: true
  sender: Lise Testesen
```

| Option                 | Default       | What it does                                                                                                                         |
| ---------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `children`             | every child   | The children to show, by Aula's child id, in this order; the editor lists them by name.                                              |
| `sick`                 | `true`        | `false` leaves reporting sick out of Coming and going.                                                                               |
| `vacation`             | `true`        | `false` leaves the vacations and vacation requests out of Coming and going; with `sick: false` too, Coming and going has no Absence. |
| `tabs`                 | `true`        | `false` shows the pages as subviews, reached from tiles on the overview, in place of Home Assistant's tabs.                          |
| `subject_names`        | none          | [Names, colours and merging](#subject-names) for lesson titles, over the built-in ones.                                              |
| `expand_abbreviations` | `true`        | `false` shows the subjects' abbreviations as Aula has them, in place of the [built-in names](#subject-names).                        |
| `people`               | none          | A `person` whose name and picture stand in for a child's, on every page.                                                             |
| `board`                | `digital`     | `clock`: the board shows the school hours `digital`, the default, or on an `analog` clock.                                           |
| `sick_message`         | built in      | The message about an illness, `{name}` standing for the child's first name: "{name} is ill and is staying at home."                  |
| `sick_threads`         | the last used | The thread each child's illness is written about in, as `child` and `thread`, Aula's thread id.                                      |
| `sick_write`           | `true`        | `false` ends a report at the report, the message a tap away.                                                                         |
| `sender`               | the last used | The guardian to act as, by the name Aula Connect gives the entry.                                                                    |

The dashboard is made anew each time it is opened, so it follows the later versions. To change it
beyond its settings, take control of it in the dashboard's menu: Home Assistant writes out what it
made, to be edited as any dashboard.

### Things to bring

**Remember**, at the end of Important, shows what each child brings on the day, as Aula Connect sends
it: the family's standard of what to bring for each subject - its things, and what each thing
holds for which child - kept by Aula Connect and changed from the dashboard with **Always**, with
the dated changes made to it applied. The dashboard has no setting for it, and works out nothing
of it: a dashboard set up with `things`, `packing` or `pack_icons` before shows them no more, and
ignores them. Nothing is read from the week plan's text.

Each thing has the icon Aula Connect gives it, else one by the word its name ends in, as Danish
names what a thing is last - a bag for an idrætstaske (PE bag), a shoe for gummistøvler (wellies), a cup for a
drikkedunk, a forest for a skovtur, but no shoe for a skovtur nor a bag for bagning - and a bag
where none is known. A thing that holds something for the child, or was touched by a change, has a
chevron, and a tap opens a window of it for that child: what it holds for the child, each with
its icon - as the board's tiles where the board opened it - and the changes that touched it. A thing ends in that one chevron, a change made to it shown in its window.
A child that brings nothing on a school day has a quiet **Remember: Nothing** with **Add**, on the
overview and in the week alike, where the login allows changes, so that something can be added to an empty day too; without the right, an
empty day says nothing of it.

**Edit** changes what is brought, where the login the child's day is read through allows it (the
right "Change what is to be packed" in Aula Connect's options): at the end of Remember, for the
whole day, and in a thing's window, where the window opens at that thing. Its window, **Change
what to bring**, is the child's list for the day, changed in place, as many changes as wanted
before one save:

![Change what to bring, Ida's wax taken out and a costume added, for Oskar too](docs/overview-thu-1000-358-light-blue-en-US-2child-phone-portrait-pack-change.png)

- **The whole day** first, then each subject that brings something, each thing with what it holds
  under it. **✕** takes a thing out: it stays in the list struck through, with **Swap**, to bring
  another in its place, and **Undo**. A thing added is marked **New**, its **✕** taking it out
  again. A thing added or swapped in shows what it holds for the child under it as soon as Aula
  Connect has said, so that it is added to and taken from before saving; while Aula Connect is
  asked, the list stays as it was. Where it cannot be asked, the window says so, with **Try
  again**, and the changes can still be saved. A thing that holds nothing yet - one of the
  standard's, one added or one written - has **+** on its line, to put something in it; what it
  holds is one level deep.

  ![A swim bag added, with what it holds, its towel taken out and soap added](docs/overview-thu-1000-358-light-blue-en-US-2child-phone-portrait-pack-added-contents.png)

- **Add for the day**, **Add for** a subject and **Add to** a thing open a list in the same
  window: the standard's things and those written in the child's changes before, but those already
  there, as many as wanted, or a name written; **Swap** takes one. **Add to another lesson** offers
  the day's other lessons, to bring something for one that brings nothing yet.
- **Icon (optional)**, for a thing written, that the standard does not have: five icons likely
  wanted - the one its name tells first, then those used before, then the common ones - and
  every icon behind the last button. The one its name tells, or the one it had before, is chosen
  until another is tapped, and a tap on the one chosen leaves the thing without one. A thing of
  the standard keeps the standard's icon. The same choice opens from the icon of every line of
  the list whose thing has none of the standard's, whether added in the window or brought by a
  change kept before: the icon of a thing kept is set on the thing, wherever it is brought, with
  the save, as one change of it, for no period, as it is the thing's on every day.

  ![A thing written, with the icon its name tells](docs/overview-thu-1000-358-light-blue-en-US-2child-phone-portrait-pack-icon.png)

- **Who**: the child opened, and any other child shown whose login allows it, who gets the same
  changes. Where Aula Connect finds that a change would change nothing for one of them that day,
  the list of changes says so: "Changes nothing for Oskar: No Voks in Idrætstaske".
- **For how long**: only the day shown, **Always**, or **To a date**, for every change of the
  save. **Always** changes the family's standard for the children chosen, and what Aula Connect
  previews of the day is then the standard so changed; the others are changes of those days,
  which win over the standard.

  ![The changes listed above Save, always](docs/overview-thu-1000-358-light-blue-en-US-2child-phone-portrait-pack-change-save.png)

**Save 2 changes** sends them once, on the tap, all in one for each login: Aula Connect keeps all
of them, or applies all of them to the standard, or none. Where it fails, the window says why and offers it again, and changes saved
through some logins before it failed are not sent through them again: the window says whom they
were saved for, and, where the connection went before the rest was sent,
"Not saved for Oskar: the connection to Home Assistant is down, so it was not sent." Where
the connection was lost before Aula Connect answered, the window says "The answer did not come
back. You can safely save again here: the changes are kept only once.", and the button sends them
again on a tap. Each tap makes a key of its own for each login, and a save sent again after its
answer was lost carries the same keys, so that Aula Connect keeps the changes only once however
many times they are sent; a tap after a refusal, which kept nothing, and a window opened anew are
new saves. Once changes are saved for
some children, or their answer did not come, the list is locked, so that the button sends those
same changes again, to the rest alone; the window still closes, by
**Close**, which it says in place of **Cancel** from then on. A
**Delete** whose answer was lost the same way says so, and deletes it again on a tap, as deleting a
change already deleted does nothing more; one that failed says it could not be deleted. Where
Aula Connect does not know the login or the child, as before a reload, the window says so and to
reload the page. Without a connection, both wait for it, and "Nothing was sent" goes once it is
back.

A list shows only what is brought, with every change applied. A thing's window, and under each
week on the Week page **Changes in the week**, list the changes, each with its days - "Only Friday, Dec 11", "From Nov 1", or "From Nov 1 to Apr 14", ended where a later change takes over -
what it does ("Slippers instead of Shoes in PE bag"), and who made it, **Automatic** for an
automation. **Delete** deletes one at a tap, where it may be changed.

### Subject names

Aula's timetable often has abbreviations where the week plan has names. The dashboard writes
the common ones out - `DAN` Dansk, `MAT` Matematik, `IDR` Idræt, `N/T` Natur/teknologi, `UUV`
Understøttende undervisning, `BHK` Børnehaveklasse, `2Lær` 2 lærere, and more - and compare subjects by them.
Correct or add names, or keep an abbreviation as it is by naming it itself; at a dance school,
`DAN` is Dans:

Prefer the abbreviations? `expand_abbreviations: false` shows every subject as Aula writes it

- "IDR", "DAN" - and keeps the names you give. It still knows that `IDR` is Idræt.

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
the numbers; a dashboard with a colour written `"#e57373"` is edited in YAML. A name given here
changes only what is shown: what is brought to a lesson goes with its subject as Aula Connect knows
it, so a subject named as another keeps what is brought to it apart.

`merge` says how a lesson goes into another at its time on the bar, as one part naming both:

- `equal`, the default: into a lesson at the very same time.
- `overlap`: into every lesson it overlaps, as "2 lærere" does unless you say otherwise.
- `never`: it keeps a lane of its own.

Only lessons alike go together: a lesson with a substitute never goes into one as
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

## The day that matters

The dashboard looks at **the school day that matters now**, for each child:

- **While the children's day goes on** it is today, when today is a school day.
- **Once every child's day is over** it is the next school day, as what matters then is what is
  important for tomorrow, and the bag. On a Friday afternoon, a Saturday and a Sunday that is
  Monday; before a holiday, the first day after it. At midnight the new day is today.
- A child's day is over at the first of these: it is checked out; it does not come - sick,
  absent, on vacation, or its institution closed; where its institution registers no coming and
  going, its last lesson ends; and at the latest when its institution closes, as Aula tells its
  hours.
- A school day is a day with lessons. A weekday without lessons counts when the week plan has a
  note for it or the school an event, as a camp or a trip has; a holiday or a weekend without
  lessons never does. Where a school keeps no timetable in Aula, every weekday is a school day.
- A day the child's institution is closed, or the child is on vacation, as Coming and going or the
  institution's hours tell it, is never the child's next school day, lessons or not. It shows no
  planned times and no one to collect the child, only that it is closed or a vacation.

While someone touches a page, the day it shows stays put for a minute. What was opened closes
again when the day moves on, and after ten minutes without a touch, so that a shared screen is
always as it should be.

## The pages

### The overview

![The children's bar](docs/children-thu-1000-380-light-blue-en-US-2child.png)

Every page has the children's bar at the top, with a face for each child: the picture Aula Connect has of
the child, or its initial. A tap hides the child on the page, and a second
shows it again; the last child shown stays. The switch at its end, on the first page, chooses the
overview's look: **Rows**, **Columns** or **Board**. The choice is kept in the browser, per
device.

Where two guardians each have Aula Connect set up for the same children, each child is still
shown once. What is shown, and as whom anything is done, is Aula Connect's to say, by whose each
login is: your phone, signed in as you, reads your own login and acts as you; a wall screen,
signed in as its own user, reads and does only what each login shares with everyone else - the
children's days always, and the news, the pictures or more where it shares them - with nothing
unread on it unless that is shared too.
Each thing is read through one login: your own first, else the first that shares it. There is
nothing to choose.

`people` puts a `person` in a child's place, with that person's name and picture, on every page.

![The overview as a board of large tiles](docs/overview-thu-1000-800-light-blue-en-US-2child-board.png)

The overview shows each child's day that matters now at a glance: what comes next for it, its
day as a bar on one axis for all the children, what to bring with an icon for each thing, ticked
as it is packed, and the next school days' homework and notes, homework ticked as it is done.

Each child is headed the same way in every look. Under the name, its presence as the institution
registers it, always shown: **✓ Arrived 7:32 AM** in green once it is checked in, **! Not checked in** in amber only once the time it was planned to come has passed, and **⌂ Gone 3:47 PM** once it
has gone home; **Sick**, **On vacation until Fri, Oct 30** on a vacation registered, and **Sick yesterday – still sick?** for a child sick the school day before, until it is checked in or the
children's day is over, as Aula takes a report back by itself the next day. Under it, in large,
what comes next: **Comes 7:30 AM** before it comes, **Mum collects 3:45 PM** (or **Collected 3:45 PM**
where no one is named, **Goes alone 2:00–3:00 PM**, **Sent home 2:30 PM**, **Goes home 3:30 PM**)
while it is there, and **At school 7 h 15 min** once it has gone. The day's plan in Coming and going
alone says it. A small line under it says the rest: how
it goes home where the large line does not say it, such as whom it goes home with, the school
hours, and until when its institution is open that day as Aula tells it (**open until 4:00 PM**),
marked **Changed opening hours** where Aula marks the day's hours as changed, and plain to
see where it is closed (**Closed: Planning day**); on a narrow screen it ends in "…", and a
tap opens the child's window, which has it all, or a pointer resting on it shows it whole. A
child away or sick has no times. Beside the next school day it says that it is today's.

![The day before, browsed to](docs/overview-thu-1000-380-light-blue-en-US-2child-yesterday.png)

**‹ ›** beside the day's title go to the days beside it that hold something - lessons, notes,
events, birthdays, or a child's coming and going - from Monday this week to the first school day
after Sunday, or to the latest child's day that matters where it is later, a weekend with
something on it among them, and show every child on the day browsed to. The day's word is
underlined while another day than the one that matters is shown, and **Today** (or the name of
the day that matters) beside the arrows goes back to it, as the overview does by itself after ten
minutes without a touch. Where the children's days that matter differ, each child names its own
and the heading names none: **›** goes to the earliest of them, **‹** to the day before it, and
**Back** returns each child to its own. A day gone by says when each child came and went as Aula
Connect kept it (**⌂ Gone 3:20 PM**, **At school 8 h 10 min**); a day ahead says nothing of today's
presence. Nothing more is read from Aula for it.

![The Christmas holiday on the overview, the children back on different days](docs/overview-christmas-380-light-blue-en-US-2child-break.png)

During a break - days off holding a weekday, as Aula Connect tells them: a holiday, a planning
day, a long weekend - a tile in each child's day names it (**Juleferie**, or **Days off** where Aula
names none) with **Day 2 of 17**, a bar of the days gone, and **Back Tuesday, Jan 5**, the day that
child is back; before it has started it says **From tomorrow**. Where its first day is not
known it leaves out the day and the bar, and where its end is not, it says **Back not known yet**.
While Aula is asked when the break ends, what is known stands in the tile's place, and nothing moves
as the answer comes. A plain weekend has no tile, nor has the day
before the end, which shows the end as **Tomorrow**. The homework the week plan has for the
days of the break still to come is shown under each child, until its day has passed. The plan's other
notes, such as "Christmas holiday" written on every day, are left out where no one has school, and
are on the page **Week**; for a child on a vacation while its class has school, they are shown as on
any day. With **‹ ›** a break is one step: back from
the day the children are back goes to it, and forward from it to the first child's return.

With `clock: analog`, the clock beside it marks the school hours on its rim and the time now, and
a dot on the rim marks what comes next: the time it is due, amber once it is late, and the time
it goes home.

![A vacation request awaiting an answer, on the overview](docs/overview-thu-1000-380-light-blue-en-US-2child-request.png)

Under the children, a vacation request awaiting an answer is a row, once for every child it is
asked of: two at most, and a way to Coming and going for the rest. Tiles go to what is important, the
week, Coming and going, its badge counting the requests awaiting an answer, the news, its badge counting
the posts unread to you, the pictures, counting those unseen and each album shared without them
once, and the messages, counting the
unread threads, and **Notifications**, counting everything unread in Aula; **Coming up** lists
what is coming the next seven days once, with the faces of the children it is for, a vacation
registered and a day an institution is closed among it; where those could not be read, it says so
rather than that nothing is coming, and they are read again a few minutes after where Home
Assistant or the connection failed, and once the connection is back. Where a list of days - Det sker, the important notes' window, the news -
goes into another week, a thin line with the new week's number marks it.

The overview is a snapshot of the day that matters; **Week** is for browsing. Everything on it
that has a window of its own opens it in one tap, as [What each tap opens](#what-each-tap-opens)
lists. On a screen wide enough, **Waiting for you**, the tiles where `tabs` is off, and **Coming up**
stand in a column at the right, apart from the children.

![What waits for the family, on a wide screen](docs/overview-thu-1000-1920-light-blue-en-US-2child-attention.png)

**Waiting for you** gathers what waits for the family: the vacation requests awaiting an answer, the
invitations awaiting the guardian's answer and the meetings with a time still to book for a child
shown (**Invitations**, each with its deadline, "Answer by Oct 29", the first due first), and
the unread threads, the unread posts and the albums with pictures unseen, as Aula counts its gallery,
the first three of each and a way to its list for the rest. Each kind has its colour and its icon, the same on every
page: messages blue, news purple, pictures teal, and what the calendar and the vacations ask orange. The
list opens in one window over the overview, and what is tapped in it - a thread, a post, an album, a
request, an invitation - opens in the same window: the arrow at the top left, and the phone's back
button, go one step back to the list, and **X**, a tap outside and Escape close it all. On a phone
the window slides up from the bottom, larger for what is opened than for the list, and is dragged
down by its head to close; with reduced motion set on the device, nothing slides.
The counts come from what Aula Connect says Aula's notifications leave unread, for the login each
is read through, and the titles from the same notifications: the overview reads the posts and the albums only once
their list, or one of them, is opened. On a wide
screen it heads the column at the right; on a narrow one it is a row of small symbols at the top,
each with a word under it - **Vacation**, **Invitations**, **Messages**, **News**, **Pictures** -
and its count, in one row that scrolls sideways where they do not fit, a tap on one opening its
list, or the only one waiting at once. A tap opens it - an invitation or a
meeting the same window as from the week - and once it is answered, booked or read it is gone. The
invitations and meetings are told by the calendar's unread notifications, read as
[Notifications](#notifications) reads them, and only where something in the calendar is unread. What is unread is shown only to a user whom Aula Connect lets see
it: a wall screen without that right shows the requests alone.

![An invitation awaiting an answer and a meeting to book, on a wide screen](docs/overview-thu-1000-1920-light-blue-en-US-2child-attention-invitations.png)

![What waits, on a wall screen a login shares the children's days, the news and the pictures with](docs/overview-thu-1000-1920-light-blue-en-US-2child-attention-shared.png)

| Waiting for you on a phone                                                                                            | Its list                                                                                                              |
| --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| ![The row of what waits, on a phone](docs/overview-thu-1000-358-light-blue-en-US-2child-phone-portrait-attention.png) | ![The unread posts, on a phone](docs/overview-thu-1000-358-light-blue-en-US-2child-phone-portrait-attention-list.png) |

Three looks, chosen in the children's bar. A look changes only how each child's day is shown:
**Waiting for you**, the requests, the tiles and **Coming up** are on every one. What a wall screen
the children use must not show, such as the unread messages, is left out by signing the screen in
as a user of its own, whom Aula Connect does not share it with:

![The overview in Rows](docs/overview-thu-1000-380-light-blue-en-US-2child-ticked.png)
![The overview in Columns](docs/overview-thu-1000-1216-light-blue-en-US-2child-columns-ticked.png)
![The overview on Board](docs/overview-thu-1000-800-light-blue-en-US-2child-board-ticked.png)

- **Rows** (`rows`) and **Columns** (`columns`): a row or a column per child. Each child has
  its head - its presence, and at the end of its row what the day waits for, such as "Mum collects 3:30 PM" - its day's bar, **Remember** with what it brings, by subject, each thing with its icon, so
  that a child who cannot read sees what to pack, and **The next school days**: the next days the
  week plan has notes for, each day's homework as a card and the rest of its notes folded. On a
  wide screen in rows, the face and the name stand at the left, as wide as the longest name up
  to a limit, a longer one ending in "…", and the children's bars lined up beside them.
- **Board** (`board`): made for the children to read and tap on a wall: each
  child's day, its subjects as tiles in the order of the day, a tap on one opening its lesson,
  what to pack as large tiles, each in its subject's colour and with its icon, ticked by a tap
  anywhere on them and folded into "All packed" once all is, and its homework and notes,
  homework done on one green line. A child on a vacation is "Off today". With
  `clock: analog` a clock beside the name marks the school hours on its rim, a mark across it at
  each end reaching in toward the hours, and shows the time now; a tap shows it large, and any
  tap closes it.

A tap on a thing's circle ticks it packed, and on a homework's circle ticks it done, which makes
it one line telling what it was; a tap on the line takes it back. The circle comes after what it
ticks, at the right, everywhere: after a thing's icon and name, before its **›**, and on a line
done where the homework's circle was. Homework is ticked the same way
in the window of a child's important notes, on **Important** and on **Week**, and things to bring
the same way on **Week**. The day that matters has its
count flagged while homework is left for it. A child on a vacation shows its vacation alone,
without its lessons or anything to bring.

**Rows** keeps each child short, so that the next is near: only the first of the next days is
open, its notes folded after one line, and every later day is one line telling how many notes
and how much homework it has, which a tap opens or closes. **Columns** shows every one of the
next days open, its notes folded after two lines. A note is folded, with **Show more**, only where
that hides more than two lines; one that would hide two or fewer is shown whole.

Everyone may tick, on a wall screen too, and a tick is kept by Aula Connect, never told to Aula:
it is the same on every screen. A thing is ticked for the day it is brought alone.

#### What each tap opens

Each tap below opens its window and sends nothing: what is sent to Aula is sent only from a
window's own button. Every one is a button named for what it opens; the window's title
takes the focus, and closing it gives the focus back to what was tapped.

| On the overview                                                              | Opens                                                                                                                                                                       |
| ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The child's face or name                                                     | The child's window, **Ida today**: its presence now, the times of the day that matters, and the windows of what can be done about it.                                       |
| The presence (**Arrived 7:05 AM**, **Sick**, a vacation)                     | The child's window for today, whichever day the overview shows: when it came and went, how long it was there, counted on minute by minute while it is, and who collects it. |
| What comes next (**Mum collects 3:30 PM**, **Comes 8:00 AM**)                | [Times](#times)'s sheet for the child and that day, where it can be planned; else the child's window, which says why in Times's words ("Closed. Cannot be planned.").       |
| The small line under it (**school 8:00 AM–12:55 PM · open until 4:00 PM**)   | The child's window, whose **Opening hours** shows the institution's hours this week and next, that day marked.                                                              |
| A change of the times not saved                                              | Times's sheet for the child and that day. **Edit** beside it opens the same sheet, and **Check again** reads back a change whose answer was lost.                           |
| The clock on the board                                                       | The clock, large.                                                                                                                                                           |
| A lesson or an event in a child's bar, a subject on the board                | [Its window](#a-lesson-or-an-event-in-full).                                                                                                                                |
| An event of the whole day under the bar (**Skolefoto**)                      | Its window.                                                                                                                                                                 |
| A thing to bring                                                             | [Its window](#things-to-bring), with what it holds for the child.                                                                                                           |
| A vacation request                                                           | Its answer.                                                                                                                                                                 |
| A row of **Waiting for you**                                                 | The window of the request, the invitation, the meeting, the thread, the post or the album.                                                                                  |
| A count of **Waiting for you**, **+ 2 more** under a kind                    | The list of the kind, each of it opening in the same window.                                                                                                                |
| A tile, where `tabs` is off                                                  | Its page.                                                                                                                                                                   |
| An event in **Coming up**                                                    | Its window.                                                                                                                                                                 |
| A day an institution is closed in **Coming up**                              | The institution's hours, that day marked.                                                                                                                                   |
| A vacation or a birthday in **Coming up**, the day's title, the shared title | Nothing: they have no window of their own. The vacations are in [Absence](#absence).                                                                                        |

The child's window is named by the day the overview shows - **Ida today**, or **Ida tomorrow** once
the day is over - and tells its presence now and that day's times; opened from the presence, it is
today's, as the presence is: **Today came 7:05 AM, left 3:10 PM** and **At school 8 h 5 min**. What changes the day stands by
it, each in one tap where the child's logins allow it: **Change times** at the end of the times,
Times's sheet for that day, and **Opening hours** under them. At its foot, with their icons, only
what keeps the child away: **Register vacation**, and **Report sick**, or **Write a message** once the
child is reported. A name who may collect is added in Times's sheet and on Coming and going. From Times's sheet: **Report sick** for today, and
**Add** at the end of who collects' label: once the name is added, it is offered among the
names, and chosen only by a tap. Once a child is reported sick, the sick window offers **Change times for the coming days**, the sheet of the next school day. A change not allowed is not offered.

A window opened from another stands over it, with **Back** at the top left: it, **Close**,
**Done** and Escape go back to the window under it as it was left, the focus on the button that
opened the one going, and **X** closes them all. The sheet asks first where something written
would be lost, as it does when it closes. A window over another keeps the address of the one
under it, but for what is opened from a list of **Waiting for you**, which has its own. Opening one never sends anything and never lets go of a change held for its answer;
without a connection the windows open all the same, and their buttons that send wait for it.

### Going back

What leads to another page leads back again. Where a tap opens a window on another page, as an
item from [Notifications](#notifications) does, closing it, whichever way,
goes back to where it was tapped. Where a tap leads to a page alone, as **Week** and **All that is
important** do, the page has **← Overview**, or **← Notifications**, at the top. A page chosen in Home
Assistant's tabs starts anew: closing a window there stays on the page. With `tabs: false` the arrow is
Home Assistant's own.

### Important

![What is important](docs/important-thu-1000-380-light-blue-en-US-2child.png)

**Important** shows what the week plan marks as important for a week -
homework, things to bring, things to decide - for the children the bar shows, by the day it is
for, with the faces naming whose it is. Homework is ticked done here as on the overview, by its
circle, and is then one line telling what it was, which a tap takes back; the overview's count of
what is important leaves out what is ticked done. The days before today are folded; the
arrows browse a week at a time, and **Today** comes back, as does the page after ten minutes
without a touch.

### Week

![The week on a wide screen](docs/week-thu-1930-800-light-blue-en-US-1child.png)

This week and next, a row a day: the day that matters now opened, with its timetable first - the
day as a bar in the subjects' [colours](#subject-names), the teachers' initials in it - then
**Important**, what the week plan marks as important, with **Remember**, the
[things to bring](#things-to-bring), and the plan's other notes, each with its paragraphs, bold, italic, lists and links, as a post's, and folded after six lines where that hides more than two, shown whole where it would hide two lines or fewer; the days before it folded into one
row; the rest closed, each summed up in a line: the hours, a flag with how many things the
plan marks as important ("08.00–13.40 · ⚑ 2"), and an event and a birthday, or "2 begivenheder"
and "3 birthdays" when there are more. The opened day names itself on one line, with how far
away it is on the other side ("Monday", "in 3 days") and its hours under it, and shows its
timetable first, between thin lines, opened whole at a tap on it. Husk follows the bar
it comes from, above the line; what the plan marks follows in rows beside a flag. A day the week plan
marks nothing for says nothing of it. Where the week's plan is not in Aula yet, the opened day
says so first, with a mark, and each closed row has "⚑ ?" in place of its count, so that a day
with nothing important is never taken for one whose plan is still to come. A weekend with something on is one
row, and a holiday's days are one row with its dates. From Friday afternoon this week collapses
and next week opens at Monday:

![The week on a Sunday evening](docs/week-sun-1800-380-light-blue-en-US-1child.png)

A day the child's institution is closed says so on its row (**Closed: Planning day**), and
after the weeks come the institutions' hours this week and next and the days they are closed
ahead, each institution once.

**‹ and ›** step a week back or ahead, as far as you like: to see what last week's plan said, or
what is on in three weeks. The week browsed is in the page's address (`?week=2026-W46`), written in
place, so that the back button does not step through the weeks. A week back shows every day as a row of its own. **Today** brings the
page back, and it comes back by itself after ten minutes without a touch, so a shared screen is
always on this week. With one child the steps sit beside the first week's name; with several,
above the children.

![The week a week back](docs/week-thu-1010-380-light-blue-en-US-1child-browsed-back.png)

### A lesson or an event in full

A tap on a lesson or an event - in a child's bar on the overview, or in the timetable of a day
on **Week** - opens a window with everything known of it; the week plan is not in it.

![The window of a parent–teacher meeting](docs/week-thu-1930-meeting-380-light-blue-en-US-1child-event.png)

Its time stands first, as a ticket with the day's tile beside it, and the rest follows in quiet
sections. It has no colour of its own, as colours on the dashboard mean subjects; only a warning,
such as a deadline passed, is marked.

- **A lesson**: its subject, in its colour, and as Aula names it too where the dashboard writes it out;
  its time; then the room, the teachers by their full names, and a substitute or other news Aula
  has for it.
- **An event**: its title and type, and at once when and where it is, as the week has it. The rest
  is asked of Aula Connect and follows. For a parents' meeting the ticket shows the time booked
  for your child ("Your time") and its room, with the whole meeting's time under it. Then
  **About the meeting**: another place, and the description with its paragraphs, bold, italic, lists and links, as a post's; **People**: who made it
  and with whom, the groups invited and how many have answered; and last **Reply**: your own
  answer, with a tick when you said yes, and when you gave it, the deadline for answering, marked
  as passed only where you have not answered by it, and how many files are attached (they are seen in Aula). A private or
  deleted event is marked under its title. What Aula has nothing for is left out. Where the rest
  cannot be had, the window says so and shows what it has.

Where Aula Connect's options let the user answer invitations and book meetings through the login
the event is read through, the window answers and books too; otherwise it only shows, and offers
nothing. It names no parent and no other child.

- **An invitation** awaiting the guardian's answer has **Your answer** under its answer: **Attending**
  or **Not attending**, nothing chosen; where Aula asks how many come, the adults and the children,
  from the guardian's earlier answer, with how many can come with the answer as Aula Connect tells
  it ("Up to 19 can come with your answer"), too few or too many said as Aula Connect refuses
  them; and where it is one time of a series Aula lets the guardian answer as a whole,
  **This time only** or **The whole series**, nothing chosen. Where it may be answered for this time
  alone, the answer is for this time alone. The one button names what it sends - "Send answer: Attending, 2 adults and 1 child" - and once Aula has it, the window says the answer was sent and
  offers **Change answer**, as it does for an invitation answered before, while Aula still takes an
  answer.

| An invitation                                                                                     | One time of a series                                                                                            |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| ![Answering an invitation](docs/week-thu-1930-meeting-380-light-blue-en-US-1child-invitation.png) | ![Answering one time of a series](docs/week-thu-1930-meeting-380-light-blue-en-US-1child-invitation-series.png) |

- **A meeting** with times to book has **Times**: the free times for the child, by day where it
  spans several, each with its room where it is not the meeting's; one chosen, the button books
  it - "Book 2:45 PM for Ida". With a time booked, the ticket shows it, and **Change time**
  shows the free times again, the button moving it - "Move to 2:45 PM". **Decline the meeting** is a
  step of its own: the window says, in Aula's words, that it declines the meeting for all the
  child's guardians and that no other time can be chosen after it, with **Back** and "Decline the meeting for Ida". A time taken meanwhile: the window says so, and shows the free times as Aula
  has them now.

| Its free times                                                                                  | A time booked                                                                                              | Declining it                                                                                       |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| ![Booking a meeting's time](docs/week-thu-1930-meeting-380-light-blue-en-US-1child-meeting.png) | ![A meeting with a time booked](docs/week-thu-1930-meeting-380-light-blue-en-US-1child-meeting-booked.png) | ![Declining a meeting](docs/week-thu-1930-meeting-380-light-blue-en-US-1child-meeting-decline.png) |

Each is sent once, on a tap, and never again by itself; where Aula answers with an error, the window
says what Aula Connect found reading it back, as every window that changes something in Aula does
(see [When Aula answers with an error](#when-aula-answers-with-an-error)). After it, the window asks
Aula Connect for the event again and shows the answer or the time as Aula has it.

The window closes with its button, with Escape and at a tap outside it, and by itself after ten
minutes without a touch, as everything opened does; the focus goes back to the lesson or event it
was opened from.

### Coming and going

**Coming and going** is one card with three tabs, in Aula's order: **Times**, when each child comes and
goes and who collects it; **Absence**, sickness, vacations and vacation requests; and
**Pickup people**, who may collect the children. The tabs are moved between by a tap or the arrow
keys. Its address stays `presence`. Its colours are the Home Assistant theme's.

The overview's head of each child says when it comes and how it goes home on the day it shows,
as the plan says, and a tap on it opens Times's sheet for that day with the child chosen, where
the day may be planned. A change of the times not saved, or whose answer was lost, has a line of
its own under the child, with **Edit** and **Check again**.

#### Times

![Tider](docs/presence-thu-1000-380-light-blue-en-US-2child.png)

**Times** shows the day that matters - today until the last child shown has left, each at the
time its plan says it goes or else when its institution closes, then the next school day, past the days every child shown is off - with a switch between **Today** and **Tomorrow** (or the next school day's name), the
institution's hours, and a row for each child the children's bar shows: "Comes 8:00 AM · Collected 3:30 PM by Mum · every week until Dec 17", or **No times**. A day that cannot be planned says why:
**Passed**, **Weekend**, **Vacation**, **Closed**, **More than a year ahead**, or **No custody**. Under it, **Coming days** lists the days after it week by week, **Show week 45** unfolding the next, up to a year ahead; it folds back after ten minutes without a touch, and
the switch goes back to the day that matters. A day is planned only where Aula Connect's options
allow planning coming and going, and only for a child Aula lets the guardian plan for; where it
does not, the days only show.

![Times's sheet for a day](docs/presence-thu-1000-380-light-blue-en-US-2child-sheet.png)

A tap on a child's row opens the sheet **Change times** for that day with the child chosen; **Change for all today** opens it with every child whose day may be planned. **For** chooses the children; a
child that cannot be chosen says why, and one the children's bar hides is offered but not chosen.

The sheet asks what Aula asks, as far as each child's institution lets the family set it, one field
for all the children chosen, all on one page. Where their values differ, a field says what each had,
a row says **Each their own**, and left empty, each keeps its own. A field shows the value saved as it
is, as "Lise Testesen (Mor)"; only what is changed is saved:

- **Times**, unnamed: **Comes at** and the time the day ends side by side - **Collected at**, **Sent home at** or **Leaves at**, or for **Decides** its from and to - with the institutions' hours
  under them, "Open 6:30 AM – 5:00 PM." Until the way home is chosen, it says to choose it to set the
  time it ends, where the family sets that time.
- **How … gets home**, one field that opens the device's own list of **Collected by**,
  **Decides**, **Send home** and **Goes home with**, those the institutions offer, each saying
  for which children it is not offered, and what follows from it right under it: for **Collected by**, who collects - the parents and the others who may collect
  them, filtered as you type by name or by what they are to the child - "Far" is the father -
  and, from two letters, the classes' contact lists where the login
  reads them; a name not saved before is added for the children who have it not before the times
  are saved, once, only where it was chosen; a name typed and left unchosen stays in the field,
  which says to choose or clear it, and nothing is saved meanwhile - and for
  **Goes home with**, the children each child may go home with, asked of Aula only once it is chosen.
- A row for each rarer choice, saying what it is now, which opens it as a step of its own, with
  **Back** and **Done** back to the day: **Repeat**, "Only this day", where the day may
  repeat - **Never**, **Every week** or **Every other week**, "Gentages i lige uger fra uge 44.", with
  a **End date of the repeat**, written or picked, or **No end date** - **Spare-time activity**,
  **Goes to a spare-time activity** with its times and a comment, where the institution has it,
  and **Remarks**, up to 250 characters, the row saying the remark or "Ingen".

![The times used most behind the pick-up time's ✦](docs/presence-thu-1000-380-light-blue-en-US-2child-sheet-suggest.png)

Every time in Coming and going, in its lines, its sheet and the answers to vacation requests, is written
as Home Assistant's profile writes times: "14.30" in Danish, "2:30 PM" where the profile has 12
hours. A time is typed in that way, or as "1430", "14", "14:30" or "2.30pm"; without AM or PM it
is of 24 hours, and once the field is left it is written as Home Assistant writes it, or the field
says how to write it: "Write the time as 2:30 PM." The ✦ in the field of the time a child comes
or goes lists, on a tap, the other times it came or went most in the last 60 days, within the
hours, each set on a tap; the ✦ in who collects lists the names who collected it most. The list
closes on Escape or once the focus leaves the field. A time before the institutions open or after
they close is set to their opening or closing time once the field is left, and the field says so:
"Closes at 5:00 PM, so the time is set to 5:00 PM." Where children of several institutions are chosen, it
is held to the hours they all keep open. Above its button, the sheet's foot says what each part
changes, only what changed of it: "Home: 3:30 PM → 4:00 PM". Where Save finds something missing or
wrong, the field says what, as Aula checks it, and the focus goes to the first; a field in a step
opens its step, and its row says **Needs a look** once back.

![What was saved, said in the sheet](docs/presence-thu-1000-380-light-blue-en-US-2child-sheet-saved.png)

Once every child's change is done, the sheet says so, **Saved in Aula**, with a line for each child

- "Ida today" or "Ida from today", and the day as Aula has it now - until **Close** closes it, or **Change more times** offers the day again as Aula has it now.

**Report sick** in the sheet's head opens the [sick window](#reporting-sick) over it, and a child
reported sick today is listed with **Take back**.

![A repeat that overwrites times saved before](docs/presence-thu-1000-380-light-blue-en-US-2child-overlap.png)

A day of a series is changed for that day alone, as most often: the head says "Today, Thursday, October 29" with **Today ✎** beside it. A tap on it changes the whole series from that day instead, of
every child chosen whose day is one, **Serien ✎**, and the head says "From Thursday, Oct 29, every Thursday until Dec 17"; a tap again goes back to the day. The step **Repeat** then offers **Delete Ida's repeat from Thursday, Oct 29**, which deletes the series from that day on, in a step of
its own, while nothing is written. A plan on its own day is never deleted, only changed, as in Aula. Where a
repeat or its end is changed, the sheet asks Aula whether it overlaps times saved before, and says
so before the tap: "The repeat overlaps times already saved for Ida, from Thursday, Nov 12 to Thursday, Dec 17. If you save, they are overwritten." Its one button says what it does: **Save today**, **Save for Ida and Oskar today**, **Save Ida's series from Thursday, Oct 29**, or **Save for Ida and overwrite from Thursday, Nov 12** The sheet sends what is written, checking nothing
first but that a time can be read as one: where Aula Connect refuses it, the field it names says
why ("Nothing was sent: give the time the child goes."), and **Save** waits for a change.

![The children saved one after the other](docs/presence-thu-1000-380-light-blue-en-US-2child-sheet-saving.png)

The children are saved one after the other, each with a `request` key of its own; a new name who
collects goes with the times, as Aula Connect adds it with them. Meanwhile the sheet keeps one view, **Saving in Aula**: the same lines, each child
**Waiting**, **Saving** or **✓ Gemt**, which become **Saved in Aula** once all are, and **Close**, as
the saves go on with the sheet closed. The note says what was saved and from when: "Saved for Ida and Oskar every Thursday from today." What was surely not saved is kept for that day, in Home
Assistant's connection, whether the sheet is closed or not, until a save of it succeeds, it is
discarded or its day is over: its row says what Aula has now and what was not saved ("In Aula now: Collected 3:30 PM by Mum. Not saved: Sent home 3:00 PM"), and opens the sheet with what was written.
The sheet says why it was not saved: Aula could not be reached, Aula did not do it, another change
held them until it was settled, Aula refused it, or the institution's hours changed. A series not saved is kept on the first day
from today it covers, as long as a day of it is left: at midnight it moves on to the next, and
what was said of the day it was on - a lock, the institution's hours, Aula refusing it - is not
said of the day it moves to: there its times are said not sent, and **Save** sends them. It is kept
in memory alone, never in the browser's storage, and is gone at a reload.

A save whose answer was lost is kept on its day too, with what was written, whether the sheet is
closed or not: its row says it is not confirmed ("In Aula now: Collected 3:30 PM by Mum. Not confirmed: Sent home 3:00 PM"), and the day is not offered to be changed meanwhile. Wherever Coming and going's days
are shown, its tap is asked of Aula Connect by its `request_key`, with how long ago it was made,
once connected, until it answers: done, the day is said saved and is gone; never had (`not_sent`),
nothing was sent, and the times are kept as not saved, offered again; too old for Aula Connect to
tell (`forgotten`), the times are kept as not confirmed ("Not confirmed for Ida: it was too long ago to see whether Ida's times today were saved. Look in Aula before you save them again."), offered
again; listed (`unsettled`), that listed change is followed. A save or a
series' delete that cannot be seen to have gone through is listed by Aula Connect,
and followed by its id, the sheet saying it in the listing's own words with its **Check again**,
which reads it back by that id alone and sends nothing. Found done, it is said done ("Saved for Ida today.", or "Aula answered with an error, but the times are saved." where Aula answered with an error);
found not done, the times are kept as not saved and **Save** sends them again. Times shows every change of the times Aula Connect lists on
each day Aula Connect lists it on, for each child of it, in the weeks browsed to too, and the row
says it, with its mark; a day it does not cover is
neither marked nor kept from being changed: a tap opens the sheet where the day can be planned, which says it with its
**Check again**, and else reads it back, a day that cannot be planned included; while it reads, the
row says so. The card holds nothing back itself: a save, an add or a delete that clashes with a
change Aula Connect lists is refused by it (`unsettled`), and the sheet follows that change
instead, as its own, offering the save again once that change is settled. One series' delete is
followed at a time: while one cannot be seen to have gone, the sheet offers no other. Closing the
sheet asks before discarding what no save has tried, and **Discard what you wrote for …** discards
what was kept.

A snackbar, on every tab and on the overview, says what is not saved: a child's own times by child
and day, one or two by name, else how many; where every one of them is not confirmed, it says so
("Not confirmed for Ida today"). With **Show**, the snackbar brings the first such day
into sight on Times, and **Close** closes the snackbar alone. What it said stays where it is shown:
the row of its day, a day that cannot be planned included. Once the snackbar is closed, the
overview says "1 day not saved in Coming and going", a tap opening Times at it; the changes Aula Connect
lists are on the overview under **Waiting for Aula**, and the week's head counts them with the days
not saved ("1 day not confirmed").

The names who collect are those the plans list, with a name the sheet added that they do not list
yet, which the sheet offers. A save naming a name Aula does not have adds it first, once in that
sheet, for the children who need it; where the add is not done, none of the times is sent, and the
sheet says why. Where it cannot be seen whether the add went, the sheet and Pickup people say it
in the listing's own words, with its **Check again**. What is saved is said for a moment, and every
outcome is read by a screen reader. Without a connection to Home Assistant, Times says since when
the times are, the sheet keeps what is written, and nothing is sent or checked until the connection
is back.

#### Absence

![Absence](docs/presence-thu-1000-380-light-blue-en-US-2child-absence.png)

**Absence** holds sickness, vacations and vacation requests, as Aula's Coming and going has them:

- **Report sick** opens the [sick window](#reporting-sick), and **Register vacation** the window that
  [registers a vacation](#vacations-and-vacation-requests).
- **Awaits an answer**: the vacation requests awaiting an answer, each opening its window.
- **Today and ahead**: the children reported sick today - with **Take back**, where the report can be
  taken back, in a window of its own - and the vacations registered and not over yet, each
  deletable where Aula allows it. Without either it says **No absence ahead**.
- **Besvarede**: the requests answered, folded.

A way in none of the children's entries allows is left out, with a note that it is turned off.
With `sick: false` Absence holds the vacations alone, with `vacation: false` reporting sick alone -
a row for each child saying whether it is reported sick today, once its day has come from Aula,
and why it could not be had where it could not - and with both Coming and going has no Absence.

##### Reporting sick

![Reporting sick, with a message](docs/presence-thu-1000-380-light-blue-en-US-2child-sick-form.png)

**Report sick** opens one window, which asks **Who is ill?**: no child is
chosen at first, so nothing is sent until a child is tapped in the window, and one child is
reported at a time. For the child chosen it says what is done - "Ida is reported sick today", the day, and whether it can be taken back - and
holds the message about it, so that the button, **Report sick today and send message**, sends both; the button names no child, as the window shows it. The
window names the institution only where the children are at more than one.

- Before the button can be tapped, Aula Connect checks that the child can be reported sick from here;
  it sends nothing doing so. Meanwhile the window already says "Ida is reported sick today", with
  "Loading from Aula…" where the day goes until the check answers, so that the window keeps its
  height. Where the child can't be, the window says so and to report sick in
  Aula, and offers no button; where the child is reported sick today already, it says that
  instead. A child chosen before its day has come from Aula waits for it, as the day tells how
  the child is reported sick.
- **Send a message too** writes the message with the report: made from `sick_message`, as a
  reply to all in a thread - the one `sick_threads` sets for the child, else the one written in
  last, found however far back it is, shown alone with **Change** to choose another. The dashboard's editor offers each child's threads by
  their subject and staff. The message is left out at first where the child has been ill since
  before today, or you wrote from here the weekday before, and with `sick_write: false`; the
  button is then **Report sick today**.
- The report is sent first, then the message. Where the message fails, the window says the child
  is reported sick and the message not sent, with **Send again**, or, where it cannot be seen
  whether it went, **Check again**. Where a report can be taken back,
  **Take the report back** takes it back the same day; where it can't, the window says so before
  you tap. A child reported sick already is chosen the same way, and written about with
  **Send message**; after a report without a message, **Write a message** writes about that child
  alone.
- Once the child is reported sick, the window opened from the overview or from Coming and going
  offers **Change times for the coming days**, the sheet of the next school day, where those times
  may be changed now.

A child two guardians each have in Aula Connect is reported as the guardian in `sender`, else as
the one used last for the child, else the first; the window lets you choose.

The report and the message show only where Aula Connect's options allow them: reporting sick, and writing in a
thread, are each turned on in an entry's options; what no entry of the child allows is not offered,
and a child whose entries allow neither is not in the window. A guardian is offered for a step only where their entry
allows it.

##### Vacations and vacation requests

Absence holds a family's vacations in one: first the institution's
requests **Awaits an answer**, then the vacations registered and not over yet under **Registered**, their
number beside the title, a vacation that has begun marked **Ongoing**; then **Day off today** and
**Register vacation**, and last the requests answered, folded. The days a request is answered **Not coming** are under **Registered** too, by the request's title, as they are the child's vacation as much as one registered; the overview shows them as it does one registered. A request asked of several children,
and a vacation registered for several, is one row with their faces.

![Answering a vacation request for two children](docs/presence-thu-1000-380-light-blue-en-US-2child-vacation-answer.png)

A request is answered day by day, **Comes** or **Not coming**, with the times the child comes
and goes where the institution asks for them, and a comment, for every child it is asked of at
once: each day says whom its answer is for. Where the children's times differ, or one of them
does not come, **Set for each child** splits that day into one answer for each child, and **One answer for all** joins it again. **Send answer** sends each child's answer once, in turn, saying first for whom;
where one fails, the answers after it wait, the window says why, and sends again only those not sent. Every child's days stay
shown, with whom each is for, while they are sent. The answer is sent as it is written, a day
left unanswered left out: where Aula Connect refuses it - a time missing, the child leaving before
it comes - the day it names says why ("Nothing was sent: give the times of this day."). Only a
time that cannot be read is said first: "Write the time as 2:30 PM.", as every time field says. A
day Aula Connect locks is not answered, and says why ("Today or gone by: Aula takes an answer from
tomorrow", "The institution is closed"); after the deadline nothing is.

**Register vacation** registers a vacation for the children chosen, from its first day to its last,
with a comment of up to 250 characters; where Aula Connect refuses the days - a first day gone by,
a last day before it, or more than a year ahead - the window says why. Once registered, it says for
whom and which days; **Day off today** opens it
for today; where it is for one child alone, its head names the child. A vacation is deleted once
confirmed, for the children chosen of those it is for.
Each is sent once for each guardian's login; where one fails, the window says for whom it was
registered or deleted, and sends again only the rest.
Answering, registering and deleting show only where Aula Connect's options allow them, for the
children whose entry does; otherwise they are not offered.

#### Pickup people

![Pickup people](docs/presence-thu-1000-380-light-blue-en-US-2child-pickup.png)

**Pickup people** lists who may collect the children: the parents first, by their relation, then
the others the family added, each once with the faces of the children it may collect. **Add pickup person** adds a name as it is written - where Aula Connect refuses its length, the window says it: "Nothing was sent: a name has 2 to 100 characters." - for the children chosen, all of them at first;
the trash can by one of the others deletes it, for the children chosen of those it may collect.
Each is sent once, through each guardian's login once, with a `request` key of its own, and where
one fails, the window says what Aula Connect found reading it back and offers again only what is
left. Where it cannot be seen whether one went, the window follows the change Aula Connect lists,
in its own words, with its **Check again**, which reads it back by its id alone; Pickup people
lists every change of a name Aula Connect lists, of a child the children's bar hides as well, each
with its **Check again**, until it is settled. A plan saved as fetched by a name clashes with that
name added or deleted while either is not settled, as Aula Connect groups them: the windows that
add and delete a name show a change of the children's times Aula Connect lists, which Times shows
on its days, and a save or a name's change refused for the other is held until it is settled. Without a connection, **Add pickup person** and
**Delete pickup person** are turned off, as every button that changes something in Aula is, and the
window says that the change waits for the connection, or, where reading back is all it offers, that
it can be checked then; its **Check again** is turned off. A refusal because the connection was down
goes once the connection is back. What the delete window says follows the names the plans list now,
for each child chosen: a name is deleted by every id Aula has for it now, even where Aula gave it
another since the window opened or while its delete was on its way. Once a delete went, or may
have, the children chosen stay chosen. The window says "Granny Grethe is deleted" only where every
child it was chosen for no longer has the name; where some have it and others no longer do, it
says "Slettet for Ida.", names only those left, and does not offer the others again. When it is
done, by **Delete** or by the plans, the focus goes to **Done**. A name the plans do not list has
no id to delete it by, and is not offered. A parent is never deleted here.
Adding and deleting show only where Aula Connect's options allow planning coming and going, and for
a child Aula lets the guardian plan for.

### News

![The news feed](docs/news-thu-1000-380-light-blue-en-US-2child.png)

![A post with pictures and a letter attached](docs/news-thu-1000-380-light-blue-en-US-2child-attached.png)

**News** shows the newest posts of Aula's news feed ("Overview") for the
login the news comes through, in Aula's order - two logins' posts woven together by their time,
each list kept in its order: each post's day, title, first words and
author with their picture or initials, a picture of it where it has one, a bold title and a purple dot on a post Aula counts unread, and **Important** on one marked important - only while
it is, from its first day important to its last, as Aula shows it. Where the page shows more than one child, each post shows the faces and names
of the children Aula relates it to; a child hidden in the
children's bar hides the posts for it alone. A tap opens the post whole: its
text, its last day important in its **Important** mark, what is attached to it, and the groups it
is shared with. Its pictures and videos are shown small under the text, and a tap opens one over
the post as an album's does, stepping between the post's. A PDF opens over the post too, its pages
under each other, and two fingers or the buttons at the top make it larger. A sound is played where
it stands. **Download** beside a file, and at the top of what is opened, saves it to the device; a
file of another kind, such as a Word document, can only be saved. The phone's back button goes back
to the post. Nothing leaves the dashboard: Aula Connect reads a file from Aula when it is opened. Aula Connect keeps the posts for every screen alike: it reads them from Aula when
the first screen shows them, and again only when Aula tells of a new post while one does, never at
an interval, and sends each change to every screen; **Refresh**, at the top, has them read from Aula
now. A post is unread while Aula counts it so, and is [marked read once you close it](#marked-read-once-you-close-it), where Aula Connect's options allow marking news seen. A post's text keeps its paragraphs, bold, italic, underline, lists and links to the web, an email address or a phone number, as Aula shows them; nothing else of its markup is shown, and a link opens in the browser.

### Pictures

![The pictures](docs/gallery-thu-1000-380-light-blue-en-US-2child.png)

**Pictures** shows the albums of Aula's gallery for the login the pictures come through in Aula's
order, those with the newest pictures first, the first login's order where two are shown, as
tiles: each album's first picture, title and day, and
**2 unseen** on one with pictures Aula counts unseen. While the albums come, grey tiles stand where
they will be, and every tile whose picture is coming shimmers until it has come - still, for one
whose device asks for less motion.
A tap opens the album: its day, who made it with their picture or initials, what it is about, and its pictures and videos as tiles,
the unseen marked with a dot, 12 at a time as Aula's web app reads them, the next read as the last near the screen; an address naming a picture further back reads on to it. Over the
pictures, where the album has unseen ones, the window says how many, marked with the same dot, beside
**Mark as seen**, which tells Aula you have seen them all, where Aula Connect's options allow
marking pictures seen. The window opens at
once at its full height, so that it keeps its size as the pictures come: grey tiles stand where
they will be, a screenful of them, and the pictures fill them in as Aula answers. Where they cannot
be read, it says why, with **Refresh** to read them again. Opened again within 45
minutes of being read, and listed as it was, as when Home Assistant makes the dashboard anew after
its connection was lost, an album shows the pictures already read at once, without asking Aula. A
tap on one shows it on the whole screen, as large as it fits - a video plays there, a touch on it
left to its own controls - with the children tagged in it, its tile standing in while the large
picture comes, with a turning wheel over it where it is slow to, and the pictures beside it read
ahead. It shows Aula's picture made for a screen. The picture stands over the album, which keeps
where it was scrolled to: back in the album, the tile of the last picture shown is in sight and has
the focus. A tap on the picture hides the buttons and the text over it, and the next
shows them again. Two fingers zoom it, as a phone's photos do, up to four times its size, and a
double tap zooms in around the place tapped, or out again; zoomed, it is shown as the picture as it
was taken, the wheel turning while it comes, and once it has it stays - where it cannot be loaded,
the picture made for a screen stays - a finger moves it as
far as its edges, and a swipe neither steps nor closes. As large as it fits, the picture follows the finger: a
swipe to the side steps to the one before or after, reading the album's next 60 at its end, a swipe
up shows its information and a swipe down closes that, or the picture. With a mouse, a double click
zooms and a drag moves the picture zoomed, the wheel with Ctrl or a trackpad's pinch zooms, and
**‹** and **›** and the arrow keys step too. **←** at the top left goes back to the album. **ⓘ**, or
the **i** key, shows what Aula tells of the picture, in a sheet under it on a phone and a panel
beside it on a wide screen: the album, its title and description, when it was added, by whom, and
every child tagged, by name.
**Download** saves the picture or
the video, as it was added to Aula. A tap plays a video, and a tap while it plays shows or hides
what is over it: at its foot it is played and paused, moved in by a slider, and its sound turned
off. A swipe steps from it as from a picture. A video the browser cannot play says so, and can still be
saved. **Full screen** hides the browser too, where it lets a page do so. As Aula does, where they allow it, opening an album tells Aula it was
opened, which takes away its own notifications that it was shared or had pictures added, and
opening an unseen picture tells Aula it was seen; nothing else is marked seen by being shown. An
album an address names that is no longer among the newest is read by its id. **Waiting for you** counts the albums with pictures unseen, as Aula counts its gallery, as the overview's **Pictures** tile does where `tabs` is off. Aula's
links to the pictures expire within the hour, so Aula Connect never sends albums older than 45
minutes while the page is shown, and reads them again when Aula tells of new pictures; **Refresh**,
at the top, has them read now.

![An album](docs/gallery-thu-1000-380-light-blue-en-US-2child-album.png)

### Messages

![The messages](docs/messages-thu-1000-380-light-blue-en-US-2child.png)

**Messages** shows the newest threads of Aula's messages for the login the
messages come through, in Aula's order - two logins' threads woven together by their newest
message, each list kept in its order - where Aula Connect lets you read them - else the dashboard has no
**Messages** page and the overview no tile. Each thread's day, subject,
the newest message's first words, the children it is about and who started it, whose initials lead it; a bold title and a blue dot on a thread you have not read, and **Sensitive** on one marked sensitive. A tap
opens the thread as a conversation, the oldest of its newest messages first: who wrote each, with their picture or initials, and
when, by name, as Aula shows it - **You** for you - and what Aula notes,
such as recipients changed. Under a message is what is attached to it: its
pictures, videos, sounds, PDFs and other files, shown, opened and saved as a post's are, stepping
between those of the same message. A link opens in the browser, where it is an address of the web,
an email address or a phone number; a document of Aula's own says it opens in Aula. An unread thread has a line saying **Unread** above the first message
you have not read, as Aula marks it, and opens there; any other opens at the newest message. At its foot, staying there while the
conversation scrolls, **Write to everyone in the thread…** takes a reply, and the round button beside it, **Send reply to all**,
sends it, once, to everyone in the thread, where Aula Connect's options allow replying; where it fails, what was written stays to be sent again.
Once sent, the thread is read, as writing in it in Aula leaves it: Aula Connect marks it read to
the reply. An unread thread is [marked read once you close it](#marked-read-once-you-close-it). At the top of a read thread's window, an envelope, **Mark as unread**, tells Aula you have not read it, as the same button in Aula does; the thread is then left unread as you close it. A thread marked
sensitive is never read: its window says to read it in Aula. A thread an address names that is no
longer among the newest is found further back by its id. Scrolled towards the end of the list,
**Messages** reads the threads further back from Aula, a page at a time, saying **Loading more threads…** while they come and **No more threads** once there are none; where a page could not be
read, **Try again** reads it again, and nothing is read again by itself. They are kept only while
**Messages** is shown: opened again, it starts from the newest. **Waiting for you** counts the
unread threads, as the overview's **Messages** tile does where `tabs` is off. A message's text keeps its paragraphs, bold, italic, underline, lists and links, as a post's does.

![A thread](docs/messages-thu-1000-380-light-blue-en-US-2child-thread.png)

### Marked read once you close it

A post or a thread opened by mistake is not lost among the read ones: it is marked read only when you
leave it yourself - by **X**, the arrow back, dragging it down, a tap outside it, Escape or the phone's back
button - and only a moment later. As it closes, a note at the foot of the page says "Post marked as read" with
**Undo**, for six seconds; Aula is told once they have passed. **Undo** leaves it unread, and
nothing is sent.

It stays unread where you did not leave it: the app closed or the phone locked while it was open, the
connection to Home Assistant lost, or the window closed by itself after ten minutes without a
touch. Where Aula could not be told, the note says so, and it is unread again. A thread whose messages could not be
read, or one marked sensitive, is never marked read.

Pictures are marked as Aula marks them: one opened large is seen, and **Mark as seen** in an album marks
them all.

### Contacts

![The contacts](docs/contacts-thu-1000-380-light-blue-en-US-2child.png)

**Contacts** shows the children of the groups the children the bar shows are in, each with the
picture Aula has of it, else its initials, and its guardians under it - as Aula's portal shows them - where Aula Connect's options allow the contact
lists; else the dashboard has no **Contacts** page and the overview no tile. The groups are one
list to choose from, a child's class first, then its other groups, such as the after-school club,
under the name of the child they are for where the children are not in the same ones. The search
finds a child by its name or a guardian's. Each child is a line with its guardians and what they
are to it, and a tap opens what each guardian lets Aula show of how to reach them: mobile, home
and work phone, email and address. A tap on a number calls it, on the email writes to it, and on
the address asks whether to show it on a map, where it is pinned to navigate to. The child's picture
stands large at the top of its window and each guardian's beside their name; a tap shows it on the
whole screen, where it is saved, or held to be copied, as for the child's watch or a phone's
contacts. Every child of
the group is listed, so that the whole class is seen, the household's own marked **Your child**.
Aula Connect keeps the lists in memory for a week, never on disk, and
the page only while it is shown, forgetting them, what was searched and what was opened once it is
left: a group's children are asked when its list is shown or chosen,
and Aula Connect answers from what it keeps; **Refresh**, at the top, has them read from Aula now.

![A contact](docs/contacts-thu-1000-380-light-blue-en-US-2child-contact.png)

### Notifications

![What is unread, by Aula's areas](docs/notifications-thu-1000-380-light-blue-en-US-2child.png)

**Notifications** shows what Aula's notifications leave unread to the
guardian of the login what is unread comes through, by Aula's own areas, each with how many:
**Calendar**, **Timetable**, **Coming and going**, **Messages**, **Overview** (the posts), **Gallery**,
**Documents**, **Administration** and **File scanning**. Where Aula Connect does not let you see
what is unread, the dashboard has no **Notifications** page and the overview no tile. A tap on an
area shows its items one by one, as Aula Connect reads each from its notification, so that a post
eighteen pages down the news stands first: an event, a vacation request, a thread, a post, or an
album's unseen pictures as one item ("2 unseen pictures"). The area is in the page's address
(`?area=pictures`), written in place; **All areas** goes back, as does the page by itself
after ten minutes without a touch on a wall. A tap on an item opens its window on its own page by
its address, as a link would: an event on **Week**, a request on **Coming and going**, a thread on
**Messages**, a post on **News**, an album on **Pictures**; what has no window there, such as a
document, is a line that only shows.

![An area's items](docs/notifications-thu-1000-380-light-blue-en-US-2child-area.png)

At the foot of an area, quietly, **Clear notifications for Gallery** clears the notifications of
the area's part of Aula, as Aula's own "clear notifications from" does, and **Clear all notifications** under the areas clears every part with something unread, where Aula Connect's
options allow clearing. Aula's parts are Kalender, Coming and going, Messages, Overblik (the posts and file
scanning together), Galleri and Dokumenter; Aula clears nothing of Skema and Administration, which
have no such button. Clearing takes away what marks the notifications new, in Aula and on the
dashboard; the posts, pictures and messages stay. A tap opens a window that says so, with no count:
which parts it clears, that nothing is deleted, and, as a warning, that it cannot be seen afterwards
what was unread; for the messages, that threads marked unread in Aula stay unread. Where how many
notifications of messages it would clear cannot be read, it says why, and offers no clearing. Its
one button says what it does, "Clear notifications for Gallery", and sends it once; where it fails,
the window says what Aula Connect found reading it back. Once cleared, it says which parts are
cleared; while the clearing is on its way, it keeps the parts it was sent for.

![Clearing an area's notifications](docs/notifications-thu-1000-380-light-blue-en-US-2child-clear.png)

### When Aula answers with an error

Every window that changes something in Aula sends it once, on a tap, and never again by itself.
The button beside the one that sends says **Cancel** until something of it has gone to Aula,
and **Close** once anything is on its way, done, done for some of the children, or cannot be seen
to have gone, as closing a window takes back nothing it sent; refused before it was sent, or read
back as not done, nothing was done, and it says **Cancel** again. It closes the window, or the
part of it, alike either way.
Where the change could not be sent, or Aula refused it, nothing was done: the window says "It could not be done in Aula just now. Try again later.", and its button sends it again on a tap. Only
a change that went to Aula without a good answer is read back, and the window says what Aula
Connect found:

- Done all the same: the window says so, naming what, such as "Aula answered with an error, but your answer 'Attending' is registered.", or only that it was done where the connection was lost before
  Aula answered, however many times it was read back first.
- Not done: "Aula answered with an error, and it was not done.", or, where Aula never answered, as
  when the connection was lost before it did, "It was not done in Aula."; the window's button
  sends it again on a tap.
- Not to be read just now: "Aula is not answering just now, so we cannot see whether it went through.",
  with **Check again**, which reads it back again, once a tap, and never sends the change itself;
  until it finds out, the change is not offered again. For a message, the window then does not say
  that it was not sent. A change whose answer the lost connection kept away says so ("The connection to Home Assistant was lost, so we cannot see whether it went through.") until it is read back,
  and then what reading it back found.

Aula Connect refuses two more, before sending anything to Aula, and every window says them in the
same words, Times's sheet and Pickup people included:

- The same change sent before, from any device, and not yet seen to go through: "The same change was sent before, and it cannot be seen yet whether it went through.", as a note, not an error,
  with that change's **Check again**. The window holds it as that change, and never offers it again
  meanwhile.
- A change Aula Connect could not note before sending it: "Aula Connect could not note the change, so nothing was sent. Try again." Nothing was sent, and the window offers it again.

Every change sent to Aula is held, not only while its window is open. Aula Connect keeps every
change it cannot yet see went through, whoever sent it and from where, and lists them to the
dashboard once per connection (`aula_connect/unsettled/subscribe`): after a reload, on another
device, or sent by the other guardian, a change not yet seen to go through is held the same way.
Aula Connect alone tells which changes are the same and which clash; the dashboard asks it, and
tells nothing apart itself. Each tap sends its change with a key of its own, and where its answer
was lost, the window asks Aula Connect what became of that tap (`aula_connect/request/get`) once the
connection is back, telling it how many seconds ago the tap was, by the device's own clock: never
made ready, it is offered again; done, the window says so; listed, the window follows that listed
change. A tap older than Aula Connect keeps what became of one, 24 hours, and of which it keeps
nothing, cannot be told: the window does not say that nothing was sent, but "It was too long ago, so we can no longer see whether it went through. Look in Aula before you send it again.",
and offers it again, for the user to send once they have looked. A window shows every listed change that concerns it - of a
change group Aula Connect puts one of the window's own changes in, as it tells the groups of each
change (`aula_connect/info`) and of each listed change, then of one of its children, or of its login
for a change of a login's own, then about the same thing - in that change's own words, made from
what Aula Connect tells of it.

- **Its own change:** on its way, or that it cannot be seen whether it went, with its **Check again**;
  found done, the window says what it did, and found not done, it offers it again.
- **Another change it clashes with:** the window says which change it waits for, in that change's
  own words ("It cannot be seen whether this went through: Sick report of Ida today, sent as Lise
  Testesen."), with that change's **Check again**. Once that change is settled or listed no more,
  or each of the window's children it has is found done or not done - Aula Connect holds a change
  back per child - the window offers its own again; it never says its own change was done because
  the other one was.

Two different replies in a thread do not clash. Nothing typed or chosen in a window lets go of what
is held, and what is filled in stays editable meanwhile. A window whose own change is on its way,
cannot be seen to have gone, or is being read back stays open after ten minutes without a touch.

The overview shows, under **Waiting for Aula**, every change Aula Connect lists that cannot be seen
to have gone, but one being sent, in its own words, each with its **Check again**, which reads it
back by its id and sends nothing. What it found is said for a moment, and to a screen reader:
"The change went through.", "The change did not go through, and can be made again." or "It still cannot be seen whether the change went through."; a change Aula Connect found done or not done is said so in its
row for as long as it lists it, without **Check again**. A change whose state the dashboard does
not know is said as one that cannot be seen to have gone, with its **Check again**. Where a read found something of only some
of the children, the row says what was found of each ("Found done for Ida. Found not done for Oskar."). A field Aula Connect does not tell, such as a message's text to a user
who may not read the messages, is never said; a change it tells too little of is said in general
words ("Answer to an invitation"). A sick report, and taking it back, is said for its day: "today",
"yesterday", or the date.

A tap on one opens its window on its page, by the change groups Aula Connect tells of it and what it
is about. A message opens its thread in **Messages**, whether it was written there or with a sick
report, as Aula Connect lists a reply alike wherever it was written. A change of a child's day - a
sick report or taking it back, a vacation, the times, a name who fetches - opens Coming and going,
where the child's day is. A change whose page the dashboard leaves out, or of a group the dashboard
does not know, is listed without opening. Coming and going - Times, Absence's plans and Pickup people - says the changes of times
and of names on its own pages too: Times on their days, Pickup people in its list.

A change of what is brought is not held: it goes to Aula Connect, not to Aula, and is safe to send
again, as a save carries the `request_key` of its tap, which a save sent again after its answer was
lost keeps, and Aula Connect keeps it once; deleting a change no longer kept is done. One whose answer was lost is offered again in its window. An album opened and a
picture shown say nothing of how they went, and are not held either.

Without a connection, every button in a window that sends a change to Aula, or to Aula Connect, and
every **Check again** is turned off, the sheet's **Change times** included, and the window says that the
change waits for the connection, or, where reading back is all it offers, that it can be checked
then.

Where Aula Connect refuses a change, as one its options do not allow, the window says why instead,
in the dashboard's own words for the reason Aula Connect gives (its translation key), in Danish or
English, and never in Aula Connect's English message: such as the right the login does not give,
named by what it lets do ("This login does not let you register vacations. …"), a login to Aula
that has expired, or
what was not found - Aula Connect's login not loaded yet, the child, the event, the thread, the
vacation, the vacation request, the name who fetches, the thing to bring, or the listed change. A
reason the dashboard has no words for is said by its kind, such as "Aula Connect refused it, so
nothing was sent."
What could not be read as the connection to Home Assistant was down says so ("Could not load from Aula: the connection to Home Assistant is down."), and is read again once it is back; the
children are listed again then, with no error shown meanwhile.

### Several children

Where the dashboard shows several children, the overview has a row, a column or a tile for each,
and **Week** a column for each child, at least 340 px wide, alike for every child: as many stand
side by side as the screen has room for, and the rest below, in the same columns. With one child,
an open day spreads its blocks over the width. The other pages name the children a thing is for
by their faces.

## Addresses

Every page of the dashboard is its own view, and each window below has an address of its own on
its page, `?aula=<kind>-<ids>`, so that a notification can open exactly that, for example
`/aula/week?aula=event-4711`. The address names no login: the window reads it through the
login it reads that kind through, your own first.

| Window                            | Page                           | Address                                                                          |
| --------------------------------- | ------------------------------ | -------------------------------------------------------------------------------- |
| A post, a file attached to it     | News, the overview             | `?aula=post-<post>`, `?aula=postfile-<post>-<file>`                              |
| An album, a picture in it         | Pictures, the overview         | `?aula=album-<album>`, `?aula=picture-<album>-<id>`                              |
| A thread, a file attached in it   | Messages, the overview         | `?aula=thread-<thread>`, `?aula=threadfile-<thread>-<file>`                      |
| An event or a lesson              | Week                           | `?aula=event-<id>`, with `?week=` its week; one time of a series `-<day>` too    |
| A vacation request                | Coming and going, the overview | `?aula=request-<id>`, the guardian's answer's id                                 |
| Reporting sick, Ferie/fri         | Coming and going               | `?aula=sick`, `?aula=vacation`                                                   |
| What is important, hours, a child | the overview                   | `?aula=important-<child>`, `?aula=hours-<child>`, `?aula=presence-<child>`       |
| A child of a contact list         | Contacts                       | `?aula=contact-<group>-<child>`                                                  |
| A picture of its people           | Contacts                       | `?aula=contactpicture-<group>-<child>-<file>`                                    |
| A list of what waits              | the overview                   | `?aula=waiting-<kind>`: `requests`, `invitations`, `messages`, `news`, `gallery` |
| An area of what is unread         | Notifications                  | `?area=<area>`, such as `?area=pictures`, written in place                       |

- A window opened by a tap adds one step to the browser's history, marked as the cards', so that
  the phone's back button closes it and stays on the page. Its **X** closes it and takes that step
  away again: whenever the step it stands on carries the mark, also after a reload of the page
  or the back and forward buttons.
- A window opened over another adds no step of its own: the back button closes them all, as
  their **X** does.
- A picture opened by a tap in an album's window adds a step of its own: the back button closes the
  picture first, then the album.
- A window opened from an address, as from a notification, adds no step: **X** closes it and stays
  on the page, and the back button goes back to where you came from.
- An event's window reads the event by its id, also one outside the weeks shown, and finds the
  child itself among those Aula lists as invited; where several of your children are, you choose,
  and where none is, a meeting, whose times are booked for a child, says so, while an invitation,
  which you answer yourself, says nothing of it. A lesson is found in the weeks shown, and where it is several
  children's, you choose.
- A window that acts, such as reporting sick, opens at its first step with nothing chosen: an
  address never sends anything by itself.
- Where what an address names is gone, is not shared with you, is of a child turned off, or is a
  thread marked sensitive, the window opens and says so. A week that does not exist is this week.
- The week browsed on **Week** and **Important** is `?week=YYYY-Www`, written in place, so
  that the back button does not go week by week. After ten minutes without a touch the window
  closes and the week comes back, as with **X**.
- Home Assistant keeps the address's parameters when another view of the dashboard is chosen; as
  its page goes, it takes away only its own window and week, where the new address still names
  them, and leaves what a new page names.
- The children's bar's choice and the overview's look are the device's own, never in the address.

## The API it uses

The dashboard speaks Aula Connect's websocket API 1, as Aula Connect's
[`docs/websocket-api.md`](https://github.com/HairingX/ha_aula_connect/blob/main/docs/websocket-api.md)
describes it. Every period's `end` is the day after its last, and the dashboard shows the last.
A value Aula Connect sends that the dashboard does not know is read as `unknown`, as the API's
client rule says, and shown as unknown: **Presence unknown**, **Day unknown** on the week's day,
**Status unknown** on a lesson, **Way home unknown**, **Locked, reason unknown**, **Answer
unknown**; a way home or a repeat that is unknown is not saved as another until one is chosen.
Who collects a child and the child it goes home with are read from the `person` Aula Connect
sends: a guardian by their relation, anyone else by the name, else as Aula wrote it. A guardian
chosen to collect a child is sent by the `text` Aula Connect gives of them.

- `aula_connect/info`, first on every connection and again after every reconnect: where Aula
  Connect speaks another API, or is older than the dashboard needs, the dashboard says which to
  update, Aula Connect or the dashboard, in place of what it shows.
- `aula_connect/child/subscribe`, for the children and what Aula Connect's options let the user
  read and change through each entry (`rights`). A command for what they do not allow is refused
  with `not_allowed`. Where no entry lets the user do anything, the dashboard says that Aula
  Connect has no children set up, or shares none with them.
- `aula_connect/week/subscribe`, with a child's `entry_id` and `child_id` and the days from the
  Monday of this week to the end of the next; browsed to other weeks, **Week** subscribes
  for those days too, for as long as it shows them and a minute after. The integration sends the range again whenever
  it can have changed; the cards move to a new day and week by their own clock. A repeating event
  comes once for each of its times, all with its id and each with its own day as `occurrence`:
  each time is shown, and opens a window of its own time.
- `aula_connect/task/tick` and `aula_connect/pack/tick`, on a tap of the new overview's circles,
  to tick a homework done or a thing packed, or take it back; the week's subscription sends the
  ticks, as `done` on its tasks and `packed` on what is brought.
- `aula_connect/event/get`, with an `entry_id`, an event's `event_id` and, where the card knows it,
  a `child_id`, when an event's window is opened, and again after an answer or a time booked,
  moved or declined; without a child, as from an address or the overview, its answer says which
  of the entry's children Aula lists among the invited, and for a meeting the window asks again
  with the first of them shown, for its times. For one time of a series it also sends that
  time's `occurrence`: the one the week's event names, or the notification, or the window's
  address (`?aula=event-<id>-<day>`), and asked again, the one first read.
- `aula_connect/event/answer` with an `entry_id`, an `event_id`, the `answer` (`accepted` or
  `declined`), the `occurrence` (the date of the time answered alone, or null) and the
  `adult_count` and `child_count` who come (null where Aula does not ask); `aula_connect/meeting/book`,
  `aula_connect/meeting/move` and `aula_connect/meeting/decline` with an `entry_id`, an
  `event_id`, a `child_id` and the time's `slot_id` and `index` (for a decline, the time booked);
  each on a tap, where the options allow answering events.
- `aula_connect/day/subscribe`, with a child's `entry_id`, `child_id`, `start` and `end`, for each
  date's facts as Aula Connect tells them - its kind and whether the child attends, the
  institution's hours and closure, the plan, the presence - from this week's Monday for 14 days;
  where none of them after today is attended, for the 21 days after them too, and, while the sick
  window says whether the child was written about or where none of them before today is attended,
  for the 21 days before today until they have come.
  The sick report and the vacation requests awaiting an answer are the child's own, as
  `aula_connect/child/subscribe` lists it.
- `aula_connect/sick/check`, with a child's `entry_id` and `child_id`, when the sick window
  opens at its report step, and again for another sender; it sends nothing to Aula.
- `aula_connect/sick/report` and `aula_connect/sick/undo`, with a child's `entry_id` and
  `child_id`, on a tap.
- `aula_connect/child/thread/list`, with a child's `entry_id` and `child_id`, when the message
  about the illness is written; `aula_connect/thread/reply` with a `thread_id`, the `text` and the
  `child_id`, on a tap.
- `aula_connect/vacation/list` with a child's `entry_id` and `child_id`;
  `aula_connect/vacation/create` with an `entry_id`, `child_ids`, `start`, `end` and a `comment`, and
  `aula_connect/vacation/delete` with an `entry_id` and a `vacation_id`, on a tap.
- `aula_connect/vacation_request/list` with a child's `entry_id` and `child_id` - by the overview
  only while some await an answer - and `aula_connect/vacation_request/answer` with a
  `vacation_request_id`, the `days` and a `comment`, on a tap.
- `config_entries/subscribe`, Home Assistant's own, which every user may use: the cards subscribe
  again once an Aula Connect entry is loaded anew, as after a reload or at a start. After a lost
  connection they subscribe again once it is ready.
- `aula_connect/post/subscribe`, `aula_connect/album/subscribe`,
  `aula_connect/thread/subscribe`, `aula_connect/contact_group/subscribe` and
  `aula_connect/unread/subscribe`, each with an `entry_id`, by the cards that show them: one
  subscription for each entry and kind, shared by every card on the screen. Aula Connect sends the
  data at once and again at each change, and `{"ended": true}` when the entry is unloaded.
  `aula_connect/refresh` with an `entry_id` and a `kind`, on a tap of **Refresh**;
  `aula_connect/thread/list` with an `entry_id` and a `page`, as the end of the messages is
  scrolled near, or on a tap of **Try again**. The counts of
  what is unread come from `aula_connect/unread/subscribe` alone.
- `aula_connect/post/mark_seen` with an `entry_id` and a `post_id`, six seconds after the user closed it;
  `aula_connect/album/get` with an `entry_id`, an `album_id` and a `page`, 0 the first, when an
  album is opened and for its next pictures; `aula_connect/album/mark_opened` with an `entry_id`
  and an `album_id` when an album is opened, and `aula_connect/media/mark_seen` with an
  `entry_id` and a `media_id` when an unseen picture is opened, where the options allow marking
  pictures seen; `aula_connect/album/mark_seen` with an `entry_id` and an `album_id`, on a tap.
- `aula_connect/thread/get` with an `entry_id` and a `thread_id` when a thread is opened, and
  again after a reply; `aula_connect/thread/reply` with an `entry_id`, a `thread_id` and the
  `text`, and `aula_connect/thread/mark_read` and `aula_connect/thread/mark_unread` with an
  `entry_id` and a `thread_id`, the first six seconds after the user closed it and the other on a tap; for a thread read further back than the newest,
  each also with the `page` it was read on, where Aula Connect looks for it first.
- `aula_connect/contact_group/get` with an `entry_id` and a `contact_group_id`, by **Contacts**,
  when a group is shown or chosen, and on a tap of **Refresh**.
- `aula_connect/notification/list` with an `entry_id` and a `kind`, by **Notifications**,
  when an area is shown and again when what is unread of it changes; an item naming a time of a
  repeating event has its day as `occurrence`, which its window opens;
  `aula_connect/notification/clear` with an `entry_id` and, for one area, its `kind`, on a tap.
- `aula_connect/unsettled/check` with `unsettled_id`, the id of a change Aula Connect lists, on a
  tap of **Check again**: it reads back whether the change was done, and sends nothing to Aula; it
  answers `result` and `found`, what was found of each child. A change answers
  `after_error: true` where Aula answered with an error and it was found done, and fails with
  `not_done`, `outcome_unknown` with the listed change's `unsettled_id`, `unsettled` with the
  `unsettled_id` and `same` of the listed change that holds it, or `not_sent` where nothing was
  sent; `not_found`, as where its login was unloaded while it was made ready, sent nothing, and
  the change is offered again.
- `aula_connect/request/get` with `request_key`, the key a window sent its change with,
  where the change's answer was lost, or its listed change is listed no more: `preparing`,
  `not_sent`, `forgotten`, `done` with its `result`, `failed` with its `error`, or `unsettled` with
  the listed change's `unsettled_id`, `same` and status. It sends nothing to Aula.
- `aula_connect/unsettled/subscribe`, with no `entry_id`, once per connection, by every card: the
  changes of the user's logins Aula Connect cannot yet see went through, or is sending, or has
  just settled, each with its `id`, `command`, `entry_id`, `status`, `sent`, `about` (its days,
  and what it is about), `same`, `child_ids`, `found`, `title`, `comment`, `text`, and `untold`,
  the fields it does not tell, such as a message's `text` to a user who may not read the
  messages; and `groups`, what the change alters in Aula; two changes clash where their groups meet.
- `aula_connect/opening_hours/get` with a child's `entry_id`, `child_id`, and the `start` and `end`
  of the days asked, by the overview and **Week** once a day, and by **Times** and its sheet 62
  days at a time from today, once a day and again after Aula refused a save for the institution's
  hours or a closed day.
- `aula_connect/plan/subscribe`, with a child's `entry_id` and `child_id` and the days from the
  Monday of this week to the end of the next, for the overview and **Times**; each week further on
  that **Coming days** unfolds, or that holds a day not saved, **Times** subscribes for apart,
  for as long as it shows it and a minute after.
- `aula_connect/plan/overlap/get` with a child's `entry_id` and `child_id`, the `date`, the
  `repeat` and its `repeat_end`, for each child a day's window would save with a repeat or an end
  other than the day's own, the save button waiting for it; it only reads.
- `aula_connect/plan/save` with a child's `entry_id` and `child_id`, the `date`, `exit_type`,
  `entry`, `exit`, `exit_with`, `self_decider_start`, `self_decider_end`, `comment`,
  `spare_time`, `repeat` and `repeat_end`, and `aula_connect/plan/repeat/delete` with a `plan_id`
  and the `date`, on a tap.
- `aula_connect/pickup/create` with an `entry_id`, `child_ids` and the `name`, and
  `aula_connect/pickup/delete` with an `entry_id` and a `pickup_id`, on a tap;
  `aula_connect/go_home_with/list` with a child's `entry_id` and `child_id`, when **Goes home
  with** is chosen.
- `aula_connect/pack/change/create` with an `entry_id`, `child_ids`, `start`, `end` (the day after
  the last, or null) and `changes`, each with its `kind`, `where`, `thing`, `replaces` and `icon`,
  for the day shown or to a date; `aula_connect/pack/standard/update` with an `entry_id`,
  `child_ids` and the same `changes`, for **Always**; `aula_connect/pack/thing/update` with an
  `entry_id`, a `thing` by its name and the `icon`; and `aula_connect/pack/change/delete` with an
  `entry_id` and a `change_id`, on a tap. Nothing of them goes to Aula: Aula Connect keeps the
  changes, all of a save or none. A save carries `request_key`, a random key the tap makes for
  each entry: a save sent again with the key of changes kept is answered as before and adds
  nothing. A delete of a change Aula Connect does not keep is done, and an icon set again sets
  nothing more. So one whose answer was lost is sent again safely.
- `aula_connect/pack/preview` with an `entry_id`, `child_ids`, the `date`, the `changes` and
  `standard`, true for **Always**, after each change made in the window that changes what is
  brought; it only reads.

## Privacy

The dashboard's pages show, and act in Aula only on what you do. **Important**, **Week**
and **Contacts** change nothing in Aula and mark nothing as read. A post or a thread is marked read
only once you have closed it yourself, with **Undo** first, and an album's pictures as Aula marks them, an album opened and an unseen picture
opened, or on a tap of **Mark as seen**; a thread's window sends a reply only on a tap of **Send reply to all**, and
**Notifications** clears notifications only on a tap of the button in its window. **Coming and going**,
and the overview's presence, request and plan windows, act in Aula only on a tap of a button that
names what it does, in a window that says first what is sent for whom: a report and its message,
an answer, a vacation or its deletion, a day's times, or a name who may collect the children; an
event's window answers an invitation, and books, moves or declines a meeting's time, the same way. Everything goes through Home Assistant's own connection to
Aula Connect, and nothing anywhere else. The children's bar keeps the children it hides, the look
and the guardian last acted as in the browser's storage on that device: ids and words, never a
child's data. The contact lists are kept only while they are shown, never in the browser's
storage.

## Development

Node 22: `npm ci`, then `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`,
which writes `dist/aula-connect-card.js` and fails above the bundle's budget. `CARD_VERSION` sets
the version the build embeds. The screenshots come from `node scripts/screenshot.ts --set docs`
after a build (Playwright with Chromium, installed outside the repository); the other sets, such as
`--set review`, are written outside the repository, where `--out DIR` says.

## License

MIT.
