/**
 * The cards' texts in Danish and English. Each sentence is one template with `{name}`
 * placeholders; a text with plural forms picks one by `{n}` with `Intl.PluralRules`.
 *
 * @packageDocumentation
 */

import { glue } from "./text.ts";

/** A text, or its singular and plural forms. */
type Text = string | { readonly one: string; readonly other: string };

/** Each text in English, then in Danish. */
const TEXTS = {
  // Status
  loading: ["Loading from Aula…", "Henter fra Aula…"],
  updating: ["Updating from Aula…", "Opdaterer fra Aula…"],
  refresh: ["Refresh", "Opdater"],
  refreshingNow: ["Refreshing…", "Opdaterer…"],
  notLoaded: [
    "Aula Connect is not loaded, or is too old for this card. Install or update the Aula Connect integration.",
    "Aula Connect er ikke indlæst, eller for gammel til dette kort. Installér eller opdatér integrationen Aula Connect.",
  ],
  noChildren: [
    "Aula Connect has no children set up, or shares none with you.",
    "Aula Connect har ingen børn sat op, eller deler ingen med dig.",
  ],
  childNotFound: [
    "Aula Connect has no child with id {id}.",
    "Aula Connect har intet barn med id {id}.",
  ],
  errorNotFound: [
    "Aula Connect no longer knows this child. Reload the integration.",
    "Aula Connect kender ikke længere dette barn. Genindlæs integrationen.",
  ],
  errorInvalidFormat: [
    "Aula Connect could not read the request: {message}",
    "Aula Connect kunne ikke læse forespørgslen: {message}",
  ],
  errorGeneric: ["Could not load from Aula: {message}", "Kunne ikke hente fra Aula: {message}"],
  // The week card's region
  regionWeek: ["Week – {names}", "Uge – {names}"],
  // Days
  today: ["Today", "I dag"],
  tomorrow: ["Tomorrow", "I morgen"],
  // The days' rows
  more: ["+{n}", "+{n}"],
  weekend: ["Weekend", "Weekend"],
  noTimetableInAula: ["No timetable in Aula", "Intet skema i Aula"],
  allCancelled: ["All lessons cancelled", "Alle timer aflyst"],
  noSchoolDays: ["No school days", "Ingen skoledage"],
  // Blocks
  blockTask: ["Important", "Vigtigt"],
  remember: ["Remember:", "Husk:"],
  blockTimetable: ["Timetable", "Skema"],
  blockComment: ["Notes", "Noter"],
  noImportant: ["Nothing marked important.", "Intet markeret som vigtigt."],
  noWeekPlanImportant: ["No week plan in Aula.", "Ingen ugeplan i Aula."],
  noLessons: ["No timetable in Aula.", "Intet skema i Aula."],
  noTimetable: ["No timetable", "Intet skema"],
  nothingThisDay: ["Nothing in Aula for this day.", "Intet i Aula for denne dag."],
  now: ["Now", "Nu"],
  substitute: ["Substitute", "Vikar"],
  breakMinutes: ["Break · {n} min", "Frikvarter · {n} min"],
  teachers: ["Teachers", "Lærere"],
  room: ["Room", "Lokale"],
  showMore: ["Show more", "Vis mere"],
  showLess: ["Show less", "Vis mindre"],
  packFor: ["for {subject}", "til {subject}"],
  thingFor: ["For {name}", "Til {name}"],
  thingContents: ["Holds", "Indeholder"],
  showTimetable: ["Show full timetable", "Vis hele skemaet"],
  allDay: ["All day", "Hele dagen"],
  birthdayOf: [
    { one: "{names}'s birthday", other: "{names}'s birthdays" },
    "{names} har fødselsdag",
  ],
  eventCount: [
    { one: "{n} event", other: "{n} events" },
    { one: "{n} begivenhed", other: "{n} begivenheder" },
  ],
  birthdayCount: [
    { one: "{n} birthday", other: "{n} birthdays" },
    { one: "{n} fødselsdag", other: "{n} fødselsdage" },
  ],
  // A lesson's or an event's window
  close: ["Close", "Luk"],
  aboutTalk: ["About the meeting", "Om samtalen"],
  aboutMeeting: ["About the meeting", "Om mødet"],
  aboutEvent: ["About the event", "Om begivenheden"],
  aboutLesson: ["About the lesson", "Om lektionen"],
  people: ["People", "Deltagere"],
  reply: ["Reply", "Svar"],
  change: ["Change", "Ændring"],
  detailWhole: ["The whole event", "Hele begivenheden"],
  detailPlace: ["Place", "Sted"],
  bookedTime: ["Your time", "Jeres tid"],
  createdBy: ["Created by", "Oprettet af"],
  coOrganizers: ["Co-organisers", "Medarrangører"],
  invited: ["Invited", "Inviterede"],
  answeredOf: [
    { one: "{n} of {of} has answered", other: "{n} of {of} have answered" },
    "{n} af {of} har svaret",
  ],
  yourAnswer: ["Your answer", "Dit svar"],
  answerAccepted: ["Attending", "Deltager"],
  answerDeclined: ["Not attending", "Deltager ikke"],
  answerWaiting: ["Not answered yet", "Ikke besvaret endnu"],
  answerTentative: ["Maybe", "Måske"],
  deadline: ["Reply by", "Svarfrist"],
  deadlinePassed: ["Passed", "Overskredet"],
  attachments: ["Attachments", "Vedhæftede filer"],
  attachmentsInAula: [
    { one: "{n} file – see it in Aula", other: "{n} files – see them in Aula" },
    { one: "{n} fil – se den i Aula", other: "{n} filer – se dem i Aula" },
  ],
  private: ["Private", "Privat"],
  deleted: ["Deleted in Aula", "Slettet i Aula"],
  roleTeacher: ["teacher", "lærer"],
  roleEducator: ["educator", "pædagog"],
  roleLeader: ["head", "leder"],
  typeEvent: ["Event", "Begivenhed"],
  typeSchoolHome: ["Parent–teacher meeting", "Skole-hjem-samtale"],
  typeParents: ["Parents' meeting", "Forældremøde"],
  typeLesson: ["Lesson", "Lektion"],
  typeExcursion: ["Trip", "Tur"],
  eventNotFound: ["Aula no longer has this event.", "Begivenheden findes ikke længere i Aula."],
  eventUnavailable: [
    "The rest could not be fetched from Aula just now. Try again later.",
    "Resten kunne ikke hentes fra Aula lige nu. Prøv igen senere.",
  ],
  eventNotSupported: [
    "Update Aula Connect to see more about events.",
    "Opdatér Aula Connect for at se mere om begivenheder.",
  ],
  // The children's bar
  childrenBar: ["Children shown", "Børn der vises"],
  look: ["Look", "Visning"],
  // The overview
  regionOverview: ["Overview – {names}", "Overblik – {names}"],
  presenceSick: ["Sick", "Syg"],
  presenceSickYesterday: ["Sick yesterday – still sick?", "Syg i går – stadig syg?"],
  presenceGone: ["Gone home {time}", "Gået hjem {time}"],
  presenceComing: ["Comes {time}", "Kommer {time}"],
  presenceNotArrived: ["Not arrived", "Ikke kommet"],
  presenceAbsent: ["Reported absent", "Meldt fraværende"],
  presenceSchool: ["At school", "I skole"],
  presenceUntil: ["Here · leaves {time}", "Til stede · går {time}"],
  presenceSince: ["Here since {time}", "Til stede siden {time}"],
  presenceHere: ["Here", "Til stede"],
  presenceTrip: ["On a trip", "På tur"],
  presenceSleeping: ["Sleeping", "Sover"],
  presenceActivity: ["At an activity", "Til aktivitet"],
  presenceToday: ["Today: {state}", "I dag: {state}"],
  presenceTitle: ["{name} today", "{name} i dag"],
  presenceMeta: ["Check-in · {day}", "Komme/gå · {day}"],
  presenceNow: ["Now", "Nu"],
  presenceTimes: ["Times", "Tider"],
  presencePlanned: ["Planned", "Planlagt"],
  presenceActual: ["Today", "I dag"],
  presenceCollects: ["Collected by", "Hentes af"],
  presenceSchoolHours: ["Timetable", "Skema"],
  presenceCame: ["came {time}", "kom {time}"],
  presenceLeft: ["left {time}", "gik {time}"],
  presenceNote: ["From the check-in in Aula.", "Fra komme/gå i Aula."],
  notesFor: [
    { one: "{n} note for {when}", other: "{n} notes for {when}" },
    { one: "{n} note til {when}", other: "{n} noter til {when}" },
  ],
  importantFor: [
    { one: "{n} important thing for {when}", other: "{n} important things for {when}" },
    { one: "{n} vigtig ting til {when}", other: "{n} vigtige ting til {when}" },
  ],
  whenToday: ["today", "i dag"],
  whenTomorrow: ["tomorrow", "i morgen"],
  inDays: [
    { one: "in {n} day", other: "in {n} days" },
    { one: "om {n} dag", other: "om {n} dage" },
  ],
  importantTitle: ["Important for {name}", "Vigtigt for {name}"],
  importantFrom: ["From {day} on", "Fra {day} og frem"],
  importantAll: ["All that is important", "Alt vigtigt"],
  moreCount: ["+ {n} more", "+ {n} mere"],
  boardToday: ["Today you have", "I dag har du"],
  boardTomorrow: ["{day} you have", "{day} har du"],
  boardPack: ["Pack", "Husk at pakke"],
  coming: ["Coming up", "Det sker"],
  comingRange: ["the next 7 days", "de næste 7 dage"],
  comingNone: ["Nothing in the calendar", "Intet i kalenderen"],
  pages: ["Pages", "Sider"],
  navImportant: ["Important", "Vigtigt"],
  navWeek: ["Week", "Uge"],
  navAbsence: ["Absence", "Fravær"],
  navNews: ["News", "Nyheder"],
  navGallery: ["Pictures", "Billeder"],
  navMessages: ["Messages", "Beskeder"],
  navContacts: ["Contacts", "Kontakter"],
  contactsSearch: ["Search by name or child", "Søg efter navn eller barn"],
  contactsNone: ["No contacts", "Ingen kontakter"],
  contactsNoMatch: ["No one matches “{query}”", "Ingen matcher “{query}”"],
  contactsNoGroups: ["The children are in no group", "Børnene er ikke i nogen gruppe"],
  contactsGroup: ["Group", "Gruppe"],
  contactsOf: ["{relation} of {names}", "{relation} til {names}"],
  contactsGuardianOf: ["Guardian of {names}", "Forælder til {names}"],
  contactsMobile: ["Mobile", "Mobil"],
  contactsHome: ["Home", "Hjem"],
  contactsWork: ["Work", "Arbejde"],
  contactsEmail: ["Email", "E-mail"],
  contactsAddress: ["Address", "Adresse"],
  contactsCall: ["Call", "Ring op"],
  contactsText: ["Text", "Send SMS"],
  contactsWrite: ["Write", "Skriv"],
  contactsMap: ["Show on a map", "Vis på kort"],
  contactsMapAsk: ["Show the address on a map?", "Vis adressen på et kort?"],
  contactsHidden: [
    "Has not let Aula show how to reach them.",
    "Har ikke delt sine kontaktoplysninger i Aula.",
  ],
  messagesNone: ["No messages", "Ingen beskeder"],
  threadsLoadingMore: ["Loading more threads…", "Henter flere tråde…"],
  threadsNoMore: ["No more threads", "Ikke flere tråde"],
  threadsMoreFailed: ["Could not load more threads", "Kunne ikke hente flere tråde"],
  threadsTryAgain: ["Try again", "Prøv igen"],
  messageUnread: ["Unread", "Ulæst"],
  messageAttachmentInAula: ["Opens in Aula", "Åbnes i Aula"],
  messageSensitive: ["Sensitive", "Følsom"],
  messageSensitiveNote: [
    "The message is marked sensitive. Read it in Aula.",
    "Beskeden er markeret følsom. Læs den i Aula.",
  ],
  messageDeleted: ["A message was deleted", "En besked blev slettet"],
  messageRecipients: ["The recipients changed", "Modtagerne blev ændret"],
  senderYou: ["You", "Dig"],
  senderEmployee: ["An employee", "En medarbejder"],
  senderGuardian: ["A guardian", "En forælder"],
  senderChild: ["A pupil", "En elev"],
  senderSomeone: ["Someone", "Nogen"],
  galleryNone: ["No albums", "Ingen albummer"],
  galleryEmpty: ["The album has no pictures", "Albummet har ingen billeder"],
  galleryUnread: ["{n} unseen", "{n} usete"],
  galleryOne: ["1 picture", "1 billede"],
  galleryCount: ["{n} pictures", "{n} billeder"],
  galleryMore: ["Show more ({n})", "Vis flere ({n})"],
  galleryPicture: ["Picture {n} of {total}", "Billede {n} af {total}"],
  galleryVideo: ["Video {n} of {total}", "Video {n} af {total}"],
  galleryNoPicture: ["Aula shows no picture of it", "Aula viser intet billede af det"],
  galleryPrevious: ["Previous", "Forrige"],
  galleryNext: ["Next", "Næste"],
  galleryBack: ["All pictures", "Alle billeder"],
  galleryDownload: ["Download", "Hent"],
  galleryOriginal: ["Load original", "Hent original"],
  galleryOriginalLoading: ["Loading original …", "Henter original …"],
  galleryOriginalShown: ["Original", "Original"],
  galleryOriginalFailed: [
    "Could not load the original – try again",
    "Kunne ikke hente originalen – prøv igen",
  ],
  galleryFullscreen: ["Full screen", "Fuld skærm"],
  galleryInfo: ["Information", "Information"],
  galleryInfoAlbum: ["Album", "Album"],
  galleryInfoTitle: ["Title", "Titel"],
  galleryInfoDescription: ["Description", "Beskrivelse"],
  galleryInfoAdded: ["Added", "Tilføjet"],
  galleryInfoBy: ["By", "Af"],
  galleryInfoTagged: ["Tagged", "Tagget"],
  galleryMarkSeen: ["Mark as seen", "Markér som set"],
  galleryMarkedSeen: ["Marked as seen", "Markeret som set"],
  yesterday: ["Yesterday", "I går"],
  newsUnread: ["Unread", "Ulæst"],
  newsImportant: ["Important", "Vigtigt"],
  newsImportantUntil: ["Important until {day}", "Vigtigt til {day}"],
  newsAttachments: ["Attached", "Vedhæftet"],
  newsGroups: ["Shared with", "Delt med"],
  newsNone: ["No posts", "Ingen opslag"],
  // The opening hours
  hoursTitle: ["Opening hours", "Åbningstider"],
  hoursClosed: ["Closed", "Lukket"],
  hoursOpen: ["Open", "Åbent"],
  hoursUnknown: ["Aula tells no hours", "Aula oplyser ingen tider"],
  closedDays: ["Closed days", "Lukkedage"],
  noClosedDays: ["No closed days ahead", "Ingen lukkedage forude"],
  closedDaysMore: ["Later ({n})", "Senere ({n})"],
  // The Important page
  regionImportantPage: ["Important – {names}", "Vigtigt – {names}"],
  earlierInWeek: ["Earlier this week ({n})", "Tidligere i ugen ({n})"],
  noImportantWeek: [
    "{name} has nothing important in week {n}",
    "{name} har intet vigtigt i uge {n}",
  ],
  noMoreImportantWeek: [
    "{name} has nothing more important in week {n}",
    "{name} har ikke mere vigtigt i uge {n}",
  ],
  // Reporting sick and writing a message
  sickTitle: ["Illness", "Sygdom"],
  reportSickTitle: ["Report sick", "Meld syg"],
  whoIsSick: ["Who is ill?", "Hvem er syg?"],
  reportSick: ["Report sick today", "Meld syg i dag"],
  sickToday: ["Reported sick today", "Meldt syg i dag"],
  notSick: ["Not reported sick", "Ikke meldt syg"],
  sickSince: ["Ill since {day}", "Syg siden {day}"],
  sickRoute: ["Reported sick at {institution}", "Meldes syg hos {institution}"],
  sickFinal: [
    "The sick report can't be taken back from here.",
    "Sygemeldingen kan ikke fortrydes herfra.",
  ],
  sickRouteNone: [
    "{name} can't be reported sick from here. Report sick in Aula.",
    "{name} kan ikke meldes syg herfra. Meld syg i Aula.",
  ],
  sendAs: ["Send as", "Send som"],
  sickDone: ["{name} is reported sick today", "{name} er meldt syg i dag"],
  undone: ["The report is taken back", "Sygemeldingen er taget tilbage"],
  sickSummary: ["{name} is reported sick today", "{name} meldes syg i dag"],
  sickUndoable: ["Can be taken back today", "Kan fortrydes i dag"],
  reportAndSend: ["Report sick today and send message", "Meld syg i dag og send besked"],
  sendMessage: ["Send message", "Send besked"],
  sendAlso: ["Send a message too", "Send også en besked"],
  changeThread: ["Change", "Skift"],
  sentIn: ["The message is sent in {thread}", "Beskeden er sendt i {thread}"],
  messageFailed: ["The message was not sent.", "Beskeden blev ikke sendt."],
  sendAgain: ["Send again", "Send igen"],
  undoReport: ["Take the report back", "Fortryd sygemeldingen"],
  undoShort: ["Take back", "Fortryd"],
  openUntil: ["Open until {time}", "Åbent til {time}"],
  closedUntilDay: ["Closed until {day}", "Lukket til {day}"],
  awayAhead: ["Today and ahead", "I dag og frem"],
  noAbsence: ["No absence ahead", "Intet fravær forude"],
  writeMessage: ["Write a message", "Skriv en besked"],
  messageLabel: ["Message", "Besked"],
  replyAllLabel: ["Reply to everyone in the thread", "Svar til alle i tråden"],
  replyAllPlaceholder: ["Write to everyone in the thread…", "Skriv til alle i tråden…"],
  replyAllSend: ["Send reply to all", "Send svar til alle"],
  replyAllSent: [
    "The reply was sent to everyone in the thread",
    "Svaret er sendt til alle i tråden",
  ],
  replyAgain: ["Write another reply", "Skriv et svar mere"],
  threadLabel: ["Thread", "Tråd"],
  threadStale: [
    "The thread used last is from an earlier year, or closed. Choose one.",
    "Tråden, I brugte sidst, er fra et tidligere år eller lukket. Vælg en.",
  ],
  threadConfiguredGone: [
    "The thread chosen in the settings can no longer be replied in. Choose one.",
    "Tråden, der er valgt i indstillingerne, kan ikke længere svares i. Vælg en.",
  ],
  noThreads: [
    "No thread about {name} to write in. Write the first message in Aula.",
    "Ingen tråd om {name} at skrive i. Skriv den første besked i Aula.",
  ],
  sickSinceDay: ["{name} has been ill since {day}", "{name} har været syg siden {day}"],
  wroteYesterday: [
    "You wrote a message from here on the weekday before",
    "I skrev en besked herfra på hverdagen før",
  ],
  sickMessageDefault: [
    "{name} is ill and is staying at home.",
    "{name} er syg og bliver derfor hjemme.",
  ],
  sickReportsOff: [
    "Aula Connect's options do not let you report sick.",
    "Aula Connects indstillinger giver dig ikke lov at sygemelde.",
  ],
  messagesOff: [
    "Aula Connect's options do not let you reply in threads.",
    "Aula Connects indstillinger giver dig ikke lov at svare i tråde.",
  ],
  contactsOff: [
    "Aula Connect's options do not let you read the contact lists.",
    "Aula Connects indstillinger giver dig ikke lov at læse kontaktlisterne.",
  ],
  readMessagesOff: [
    "Aula Connect's options do not let you read the messages.",
    "Aula Connects indstillinger giver dig ikke lov at læse beskederne.",
  ],
  markSeen: ["Mark as read", "Markér som læst"],
  markedSeen: ["Marked as read", "Markeret som læst"],
  markUnread: ["Mark as unread", "Markér som ulæst"],
  markedUnread: ["Marked as unread", "Markeret som ulæst"],
  cancel: ["Cancel", "Annullér"],
  close2: ["Done", "Færdig"],
  sending: ["Sending to Aula…", "Sender til Aula…"],
  // Vacation requests and vacations
  vacationRequests: ["Vacation requests", "Ferieanmodninger"],
  missingAnswer: ["Awaits an answer", "Mangler svar"],
  answered: ["Answered", "Besvaret"],
  answerAction: ["Answer", "Svar"],
  answerByTitle: ["Answer by", "Svar senest"],
  requestDeadlinePassed: ["The deadline has passed", "Fristen er overskredet"],
  holidayOf: ["The holiday: {days}", "Ferien: {days}"],
  dayComing: ["Coming", "Kommer"],
  dayNotComing: ["Not coming", "Kommer ikke"],
  dayArrives: ["Comes", "Kommer kl."],
  dayLeaves: ["Leaves", "Går kl."],
  commentLabel: ["Comment (optional)", "Kommentar (valgfri)"],
  sendAnswer: ["Send answer", "Send svar"],
  answerSentFor: ["The answer is sent for {names}", "Svaret er sendt for {names}"],
  answerFailedFor: ["{name}: {error}", "{name}: {error}"],
  answerGoesTo: ["The answer is sent for {names}", "Svaret sendes for {names}"],
  answerSplit: ["Set for each child", "Ret hver for sig"],
  answerJoin: ["One answer for all", "Samme svar til alle"],
  answerFor: ["For {names}", "Gælder {names}"],
  answerHowTo: [
    "Each day's answer is for {names}. Where their times differ, or one of them does not come, set that day for each child.",
    "Svaret for hver dag gælder {names}. Har de forskellige tider, eller kommer kun den ene, så ret dagen hver for sig.",
  ],
  requestsUnread: [
    "The vacation requests could not be read",
    "Ferieanmodningerne kunne ikke hentes",
  ],
  vacationToday: ["On vacation today", "Ferie/fri i dag"],
  vacationUntil: ["On vacation until {day}", "Ferie/fri til {day}"],
  vacationDay: ["Vacation", "Ferie/fri"],
  vacationUntilDay: ["Vacation until {day}", "Ferie/fri til {day}"],
  answerEveryDay: ["Answer for every day", "Svar for hver dag"],
  vacations: ["Vacation", "Ferie/fri"],
  noVacations: ["No vacation registered", "Ingen ferie/fri meldt"],
  vacationsRegistered: ["Registered", "Meldt"],
  vacationsCount: ["{n} registered", "{n} meldt"],
  vacationOngoing: ["Ongoing", "I gang"],
  requestsAnswered: ["Answered ({n})", "Besvarede ({n})"],
  dayOffToday: ["Day off today", "Holder fri i dag"],
  addVacation: ["Register vacation", "Meld ferie/fri"],
  deleteVacation: ["Delete", "Slet"],
  deleteVacationTitle: ["Delete the vacation of {name}?", "Slet ferie/fri for {name}?"],
  vacationFor: ["For", "For"],
  vacationFrom: ["First day", "Første dag"],
  vacationTo: ["Last day", "Sidste dag"],
  vacationSummary: ["Vacation for {names}: {days}", "Ferie/fri for {names}: {days}"],
  vacationAdded: ["The vacation is registered", "Ferien er meldt"],
  vacationDeleted: ["The vacation is deleted", "Ferien er slettet"],
  vacationPast: [
    "The first day can be today at the earliest.",
    "Første dag kan tidligst være i dag.",
  ],
  vacationOrder: [
    "The last day cannot be before the first day.",
    "Sidste dag kan ikke være før første dag.",
  ],
  vacationAhead: [
    "A vacation can be reported a year ahead at most.",
    "Ferie kan højst meldes et år frem.",
  ],
  commentCount: ["{n} of 250 characters", "{n} af 250 tegn"],
  // What the cards ask Aula to do
  allHidden: [
    "Every child of this card is hidden in the children's bar.",
    "Alle kortets børn er slået fra i børnebjælken.",
  ],
  actionNeedsUpdate: [
    "Update Aula Connect to do this from here.",
    "Opdatér Aula Connect for at gøre det herfra.",
  ],
  actionNotSupported: [
    "Aula Connect can't do this for this child yet.",
    "Aula Connect kan ikke gøre det for dette barn endnu.",
  ],
  actionNotAllowed: [
    "Aula Connect's options don't allow this. Turn it on there, and try again.",
    "Aula Connects indstillinger tillader ikke dette. Slå det til der, og prøv igen.",
  ],
  actionNotFound: [
    "Aula no longer knows it. Reload, and try again.",
    "Aula kender det ikke længere. Genindlæs, og prøv igen.",
  ],
  actionInvalid: [
    "Aula Connect could not read it: {message}",
    "Aula Connect kunne ikke læse det: {message}",
  ],
  actionFailed: [
    "It could not be done in Aula just now. Try again later.",
    "Det kunne ikke gøres i Aula lige nu. Prøv igen senere.",
  ],
  // The week plan
  weekPlanNotYet: [
    "Week {n}'s plan isn't in Aula yet.",
    "Ugeplanen for uge {n} er ikke i Aula endnu.",
  ],
  noWeekPlan: [
    "There is no week plan in Aula, so there is nothing to show.",
    "Der er ingen ugeplan i Aula, så der er intet at vise.",
  ],
  // The week card
  weekNumber: ["Week {n}", "Uge {n}"],
  thisWeek: ["This week", "Denne uge"],
  nextWeek: ["Next week", "Næste uge"],
  lastWeek: ["Last week", "Sidste uge"],
  weeksAhead: ["In {n} weeks", "Om {n} uger"],
  weeksAgo: ["{n} weeks ago", "For {n} uger siden"],
  previousWeek: ["Previous week", "Forrige uge"],
  weekNav: ["Weeks", "Uger"],
  weeksShown: ["Weeks {from} and {to}", "Uge {from} og {to}"],
  earlierDays: ["Earlier days ({n})", "Tidligere dage ({n})"],
  weekdaysFolded: ["Monday–Friday ({n})", "Mandag–fredag ({n})"],
  toSaturdayFolded: ["Monday–Saturday ({n})", "Mandag–lørdag ({n})"],
  weekFolded: ["The whole week ({n})", "Hele ugen ({n})"],
  wholeWeek: ["the whole week", "hele ugen"],
  endsAt: ["ends {time}", "fri kl. {time}"],
  // The editor
  editorChildren: ["Children", "Børn"],
  editorChildrenHelper: ["None selected shows every child.", "Ingen valgt viser alle børn."],
  editorSwitch: ["Show the next school day from", "Vis næste skoledag fra kl."],
  editorSwitchHelper: [
    "Empty = 12:00 PM (noon). Before this time the card shows today; 12:00 AM shows today all day.",
    "Tomt felt = 12.00. Før dette klokkeslæt vises i dag; 00.00 viser i dag hele dagen.",
  ],
  editorPacking: ["Things to bring", "Husk-liste"],
  editorPackingHelper: [
    "Things to bring when the subject is on the timetable.",
    "Ting der skal med, når faget er på skemaet.",
  ],
  editorPackingList: ["Subjects and things", "Fag og ting"],
  editorPackIcons: ["Icons for things", "Ikoner til ting"],
  editorPackIconsHelper: [
    "A thing without one gets an icon by its name, such as a bike for Cykel, else a bag.",
    "En ting uden ikon får et efter navnet, fx en cykel til Cykel, ellers en taske.",
  ],
  editorPackIconThing: ["Thing", "Ting"],
  editorPackIcon: ["Icon", "Ikon"],
  editorPackingSubject: ["Subject", "Fag"],
  editorPackingItems: ["Things", "Ting"],
  editorThings: ["Things", "Ting"],
  editorThingsHelper: [
    "Each thing once, with its icon, a text and what it holds. A thing that holds something for a child, or has a text, opens a window with it at a tap.",
    "Hver ting én gang, med ikon, tekst og hvad den indeholder. En ting, der indeholder noget for et barn eller har en tekst, åbner et vindue med det ved et tryk.",
  ],
  editorThingName: ["Name", "Navn"],
  editorThingText: ["Text", "Tekst"],
  editorThingContents: ["Holds", "Indeholder"],
  editorThingPart: ["Thing", "Ting"],
  editorReach: ["Applies to", "Gælder for"],
  editorReachChildren: ["Children", "Børn"],
  reachAll: ["All children", "Alle børn"],
  reachOnly: ["Only the ticked children", "Kun de afkrydsede børn"],
  reachExcept: ["All except the ticked children", "Alle undtagen de afkrydsede børn"],
  editorSubjectNames: ["Subject names", "Fagnavne"],
  editorSubjectNamesHelper: [
    "The card writes the common abbreviations out (DAN as Dansk, IDR as Idræt …); turn it off to show them as Aula has them, and correct or add names here.",
    "Kortet skriver de almindelige forkortelser ud (DAN som Dansk, IDR som Idræt …); slå det fra for at vise dem, som Aula skriver dem, og ret eller tilføj navne her.",
  ],
  editorExpand: ["Write abbreviations out", "Skriv forkortelser ud"],
  editorSubjectNamesList: ["Your names", "Egne navne"],
  editorSubjectAula: ["Name in Aula", "Navn i Aula"],
  editorSubjectName: ["Show as", "Vis som"],
  editorSubjectColor: ["Colour", "Farve"],
  editorSubjectMerge: ["Join a lesson at its time", "Læg ind i en lektion på samme tid"],
  mergeOverlap: ["Where they overlap", "Hvor de overlapper"],
  mergeEqual: ["At the very same time", "Kun ved præcis samme tid"],
  mergeNever: ["Never – a row of its own", "Aldrig – egen række"],
  editorPeople: ["People for children", "Personer for børn"],
  editorPeopleHelper: [
    "A person's name and picture stand in for the child's on every Aula card.",
    "En persons navn og billede bruges i stedet for barnets på alle Aula-kort.",
  ],
  addressTitle: ["Not found", "Ikke fundet"],
  addressGone: [
    "It is no longer among what Aula Connect has of Aula.",
    "Det er ikke længere blandt det, Aula Connect har fra Aula.",
  ],
  addressNotShared: [
    "It is not shared with you in Aula Connect.",
    "Det er ikke delt med dig i Aula Connect.",
  ],
  addressUnavailable: [
    "It could not be read from Aula just now. Try again later.",
    "Det kunne ikke hentes fra Aula lige nu. Prøv igen senere.",
  ],
  addressNoPresence: [
    "The institution registers no presence for the child today.",
    "Institutionen registrerer ikke fremmøde for barnet i dag.",
  ],
  addressChild: [
    "The child is not in Aula Connect, or its device is turned off.",
    "Barnet er ikke i Aula Connect, eller dets enhed er slået fra.",
  ],
  eventWhose: ["Whose is it?", "Hvem gælder det?"],
  eventFor: ["For {name}", "For {name}"],
  eventNoneInvited: [
    "Aula lists none of your children among those invited.",
    "Aula viser ingen af jeres børn blandt de inviterede.",
  ],
  navNotifications: ["Notifications", "Notifikationer"],
  notificationsOff: [
    "Aula Connect's options do not let you see what is unread.",
    "Aula Connects indstillinger giver dig ikke lov at se det ulæste.",
  ],
  notificationsNone: ["Nothing is unread", "Intet er ulæst"],
  notificationsAll: ["All areas", "Alle områder"],
  areaCalendar: ["Calendar", "Kalender"],
  areaSchedule: ["Schedule", "Skema"],
  areaPresence: ["Comings and goings", "Komme/gå"],
  areaMessages: ["Messages", "Beskeder"],
  areaOverview: ["Overview", "Overblik"],
  areaGallery: ["Gallery", "Galleri"],
  areaDocuments: ["Documents", "Dokumenter"],
  areaAdministration: ["Administration", "Administration"],
  areaFileScanning: ["File scanning", "Filscanning"],
  itemEvent: ["Event", "Begivenhed"],
  itemSchedule: ["A change of the timetable", "En ændring i skemaet"],
  itemPresence: ["Comings and goings", "Komme/gå"],
  itemThread: ["Thread", "Tråd"],
  itemPost: ["Post", "Opslag"],
  itemPictures: ["Pictures", "Billeder"],
  itemDocument: ["Document", "Dokument"],
  itemAdministration: ["Administration", "Administration"],
  itemFileScanning: ["File scanning", "Filscanning"],
  clearArea: ["Clear notifications for {area}", "Ryd notifikationer for {area}"],
  clearAll: ["Clear all notifications", "Ryd alle notifikationer"],
  clearTitle: ["Clear notifications", "Ryd notifikationer"],
  clearWarning: [
    "You are about to clear ALL notifications for the chosen areas.",
    "Du er ved at rydde ALLE notifikationer for de valgte områder.",
  ],
  clearAreas: ["Areas: {areas}", "Områder: {areas}"],
  clearCount: [
    { one: "{n} unread notification", other: "{n} unread notifications" },
    { one: "{n} ulæst notifikation", other: "{n} ulæste notifikationer" },
  ],
  clearAfter: [
    "Afterwards it cannot be seen what was unread.",
    "Bagefter kan det ikke ses, hvad der var ulæst.",
  ],
  clearThreads: [
    "Threads marked unread in Aula stay unread.",
    "Tråde, der er markeret som ulæste i Aula, forbliver ulæste.",
  ],
  clearSendArea: [
    { one: "Clear {n} notification for {area}", other: "Clear {n} notifications for {area}" },
    { one: "Ryd {n} notifikation for {area}", other: "Ryd {n} notifikationer for {area}" },
  ],
  clearSendAll: [
    { one: "Clear {n} notification", other: "Clear all {n} notifications" },
    { one: "Ryd {n} notifikation", other: "Ryd alle {n} notifikationer" },
  ],
  clearDone: [
    { one: "{n} notification cleared", other: "{n} notifications cleared" },
    { one: "{n} notifikation ryddet", other: "{n} notifikationer ryddet" },
  ],
  clearThreadsLeft: [
    {
      one: "{n} thread stays unread, as it is marked unread in Aula.",
      other: "{n} threads stay unread, as they are marked unread in Aula.",
    },
    {
      one: "{n} tråd er stadig ulæst, da den er markeret som ulæst i Aula.",
      other: "{n} tråde er stadig ulæste, da de er markeret som ulæste i Aula.",
    },
  ],
  clearFailed: [
    "Aula did not answer as expected: the notifications may or may not have been cleared.",
    "Aula svarede ikke som ventet: notifikationerne er måske ryddet, måske ikke.",
  ],
  attnTitle: ["Waiting for you", "Mangler jer"],
  attnNone: ["Nothing is waiting", "Intet mangler"],
  attnMessages: ["Unread messages", "Ulæste beskeder"],
  attnNews: ["Unread posts", "Ulæste opslag"],
  attnGallery: ["Unseen pictures", "Usete billeder"],
  attnRequests: [
    { one: "{n} request awaiting an answer", other: "{n} requests awaiting an answer" },
    { one: "{n} anmodning mangler svar", other: "{n} anmodninger mangler svar" },
  ],
  attnThreads: [
    { one: "{n} unread thread", other: "{n} unread threads" },
    { one: "{n} ulæst tråd", other: "{n} ulæste tråde" },
  ],
  attnPosts: [
    { one: "{n} unread post", other: "{n} unread posts" },
    { one: "{n} ulæst opslag", other: "{n} ulæste opslag" },
  ],
  attnPictures: [
    { one: "{n} unseen picture", other: "{n} unseen pictures" },
    { one: "{n} uset billede", other: "{n} usete billeder" },
  ],
  editorPeopleChild: ["Child", "Barn"],
  editorPeoplePerson: ["Person", "Person"],
  editorSickMessage: ["Message about the illness", "Besked om sygdommen"],
  editorSickMessageHelper: [
    "{name} is the child's first name. Empty: the standard message.",
    "{name} er barnets fornavn. Tomt felt: standardbeskeden.",
  ],
  editorSickWrite: [
    "Write to the school after a sick report",
    "Skriv til skolen efter en sygemelding",
  ],
  editorSickThreads: ["Thread for each child", "Tråd for hvert barn"],
  editorSickThreadsHelper: [
    "The thread the message is a reply in, to all in it, chosen ahead. Without one: the thread written in last.",
    "Tråden beskeden svarer i, til alle i den, valgt på forhånd. Uden: tråden, der sidst blev skrevet i.",
  ],
  editorSickThread: ["Thread", "Tråd"],
  editorSender: ["Send as", "Send som"],
  editorImportant: ["What is important", "Det vigtige"],
  editorImportantHelper: [
    "List: the next ones, a line each. Button: only how many for when. Either opens them all.",
    "Liste: de næste, én linje hver. Knap: kun hvor mange til hvornår. Begge åbner det hele.",
  ],
  editorImportantMax: ["Notes listed", "Antal i listen"],
  editorImportantMaxHelper: [
    "How many the list shows at most, 1 to 99.",
    "Hvor mange listen højst viser, 1 til 99.",
  ],
  editorClock: ["School hours", "Skoletid"],
  editorClockHelper: [
    "Digital: the times under the name. Analog: a clock beside them too, marking the school hours.",
    "Digital: tiderne under navnet. Analog: også et ur, der viser skoletiden.",
  ],
  clockDigital: ["Digital", "Digital"],
  clockAnalog: ["Analog", "Analog"],
  clockLabel: ["School {span}; it is {now}", "Skole {span}; klokken er {now}"],
  importantList: ["List", "Liste"],
  importantButton: ["Button", "Knap"],
  editorDashboardSick: ["Reporting sick", "Sygemelding"],
  editorDashboardVacation: ["Vacations and vacation requests", "Ferie og ferieanmodninger"],
  editorSenderHelper: [
    "The guardian Aula is told it is from, where both have Aula Connect. Empty: the one used last.",
    "Den forælder, Aula får besked fra, hvor I begge har Aula Connect. Tomt felt: den sidst brugte.",
  ],
  lookRows: ["Rows", "Rækker"],
  lookColumns: ["Columns", "Kolonner"],
  lookBoard: ["Board", "Tavle"],
} satisfies Record<string, readonly [english: Text, danish: Text]>;

/** The keys of the cards' texts. */
export type TextKey = keyof typeof TEXTS;

/** A function giving a text in one language, with `{name}` placeholders filled in. */
export type Translate = (
  key: TextKey,
  values?: Readonly<Record<string, string | number>>,
) => string;

/** Returns the cards' language for a Home Assistant language: Danish for `da*`, else English. */
export function cardLanguage(language: string | undefined): "da" | "en" {
  return language?.toLowerCase().startsWith("da") ? "da" : "en";
}

const translators = new Map<string, Translate>();

/**
 * Returns the texts for a Home Assistant language; `glued` joins their dashes and dots to the
 * words beside them, for a card, where no line may begin or end with one.
 */
export function translator(language: string | undefined, glued = false): Translate {
  const lang = cardLanguage(language);
  const key = `${lang}${String(glued)}`;
  let result = translators.get(key);
  if (!result) {
    const plurals = new Intl.PluralRules(lang);
    result = (name, values = {}) => {
      const text: Text = TEXTS[name][lang === "da" ? 1 : 0];
      const template =
        typeof text === "string"
          ? text
          : plurals.select(Number(values.n ?? 0)) === "one"
            ? text.one
            : text.other;
      const filled = template.replace(/\{(\w+)\}/g, (match, value: string) =>
        value in values ? String(values[value]) : match,
      );
      return glued ? glue(filled) : filled;
    };
    translators.set(key, result);
  }
  return result;
}
