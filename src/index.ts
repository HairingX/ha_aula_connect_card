/**
 * The Aula Connect dashboard: its strategy, `custom:aula-connect`, defined first, and the card
 * elements its views are built from - the children's bar, the overview, and the pages Vigtigt,
 * Uge, Fravær, Nyheder, Billeder, Beskeder, Kontakter and Notifikationer. No card is offered in
 * Home Assistant's card picker. A card acts in Aula only on a tap of the one button that names
 * what is done, with no dialog to confirm it; a picture or an album opened is marked seen as Aula
 * marks it.
 *
 * @packageDocumentation
 */

import { AulaConnectAbsenceCard } from "./cards/absence-card.ts";
import { AulaConnectChildrenCard } from "./cards/children-card.ts";
import { AulaConnectDayCard } from "./cards/day-card.ts";
import { AulaConnectGalleryCard } from "./cards/gallery-card.ts";
import { AulaConnectContactsCard } from "./cards/contacts-card.ts";
import { AulaConnectMessagesCard } from "./cards/messages-card.ts";
import { AulaConnectImportantCard } from "./cards/important-card.ts";
import { AulaConnectNewsCard } from "./cards/news-card.ts";
import { AulaConnectNotificationsCard } from "./cards/notifications-card.ts";
import { AulaConnectHoursCard } from "./cards/hours-card.ts";
import { AulaConnectOverviewCard } from "./cards/overview-card.ts";
import { defineCard } from "./cards/register.ts";
import { AulaConnectSickCard } from "./cards/sick-card.ts";
import { AulaConnectVacationCard } from "./cards/vacation-card.ts";
import { AulaConnectWeekCard } from "./cards/week-card.ts";
import { AulaConnectWeekplanCard } from "./cards/weekplan-card.ts";
import { DAY_CARD } from "./config/day.ts";
import {
  ABSENCE_CARD,
  CHILDREN_CARD,
  GALLERY_CARD,
  IMPORTANT_CARD,
  MESSAGES_CARD,
  CONTACTS_CARD,
  NEWS_CARD,
  NOTIFICATIONS_CARD,
  HOURS_CARD,
  OVERVIEW_CARD,
  SICK_CARD,
  VACATION_CARD,
} from "./config/family.ts";
import { WEEK_CARD } from "./config/week.ts";
import { WEEKPLAN_CARD } from "./config/weekplan.ts";
import { registerStrategy } from "./strategy.ts";

/** The cards' version, set when they are built. */
export const CARD_VERSION = __CARD_VERSION__;

// The strategy first: Home Assistant waits a few seconds for its element before it gives up.
const strategy = registerStrategy();

const defined = [
  defineCard(DAY_CARD, AulaConnectDayCard),
  defineCard(WEEKPLAN_CARD, AulaConnectWeekplanCard),
  defineCard(WEEK_CARD, AulaConnectWeekCard),
  defineCard(CHILDREN_CARD, AulaConnectChildrenCard),
  defineCard(OVERVIEW_CARD, AulaConnectOverviewCard),
  defineCard(IMPORTANT_CARD, AulaConnectImportantCard),
  defineCard(NEWS_CARD, AulaConnectNewsCard),
  defineCard(GALLERY_CARD, AulaConnectGalleryCard),
  defineCard(MESSAGES_CARD, AulaConnectMessagesCard),
  defineCard(CONTACTS_CARD, AulaConnectContactsCard),
  defineCard(NOTIFICATIONS_CARD, AulaConnectNotificationsCard),
  defineCard(HOURS_CARD, AulaConnectHoursCard),
  defineCard(SICK_CARD, AulaConnectSickCard),
  defineCard(VACATION_CARD, AulaConnectVacationCard),
  defineCard(ABSENCE_CARD, AulaConnectAbsenceCard),
];

if (strategy || defined.some(Boolean)) console.info(`AULA-CONNECT-CARD ${CARD_VERSION}`);
