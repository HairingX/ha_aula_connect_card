import { describe, expect, it } from "vitest";

import {
  actionErrorText,
  ChangeFailed,
  ERROR_WORDS,
  errorText,
  eventErrorText,
  packErrorText,
  tickErrorText,
} from "../../src/core/api.ts";
import { translator } from "../../src/core/i18n.ts";
import { RIGHTS } from "../../src/core/types.ts";
import { CONTRACT } from "../contract.ts";
import { wsError } from "../fake-hass.ts";

const da = translator("da");
const en = translator("en");

/** An English message no text of the cards may carry: Aula Connect's words are the key's. */
const ENGLISH = "Aula Connect's own English sentence";

const refused = (code: string, key?: string, placeholders?: Record<string, string>) =>
  wsError(code, ENGLISH, key, placeholders);

/** Every code and key the contract lists for a command, each once. */
const PAIRS = [
  ...new Map(
    Object.values(CONTRACT.commands)
      .flatMap((command) => command.errors)
      .map(([code, key]) => [`${code}/${key}`, [code, key] as const]),
  ).values(),
];

describe("an error's words", () => {
  it.each(PAIRS)("never carry the message of %s %s, in Danish or English", (code, key) => {
    for (const t of [da, en]) {
      const error = refused(code, key, { right: "sick_reports", open: "07:00", close: "17:00" });
      for (const text of [
        errorText(error, t),
        actionErrorText(error, t),
        packErrorText(error, t),
        tickErrorText(error, t),
        eventErrorText(error, t),
      ]) {
        expect(text).not.toContain(ENGLISH);
        expect(text).not.toBe("");
      }
    }
  });

  it("never carry the message of an error without a key either", () => {
    for (const code of ["invalid_format", "service_validation_error", "home_assistant_error"])
      for (const text of [
        errorText(refused(code), en),
        actionErrorText(refused(code), en),
        packErrorText(refused(code), en),
      ])
        expect(text).not.toContain(ENGLISH);
  });

  it("are the cards' own for each key they tell apart, and every one is a key of the API", () => {
    const keys = new Set(PAIRS.map(([, key]) => key));
    expect(Object.keys(ERROR_WORDS).filter((key) => !keys.has(key))).toEqual([]);
    const texts = Object.values(ERROR_WORDS).map((word) => en(word));
    expect(new Set(texts).size).toBe(texts.length);
  });
});

describe("the placeholders of an error's words", () => {
  it.each(Object.entries(ERROR_WORDS))(
    "of %s are those the contract declares for the key",
    (key, words) => {
      const declared = Object.keys(CONTRACT.placeholders[key] ?? {});
      for (const t of [da, en]) {
        const named = [...t(words).matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
        expect(declared).toEqual(expect.arrayContaining(named));
      }
    },
  );

  it("say the most days a period may cover, where it is longer", () => {
    expect(errorText(refused("invalid_format", "invalid_period", { days: "62" }), en)).toBe(
      "Nothing was sent: the period is longer than Aula takes, at most 62 days.",
    );
    expect(errorText(refused("invalid_format", "invalid_period", { days: "366" }), da)).toBe(
      "Intet blev sendt: perioden er længere, end Aula tager imod, højst 366 dage.",
    );
    expect(errorText(refused("invalid_format", "invalid_period"), en)).toBe(
      "Aula Connect could not read the request.",
    );
  });
});

describe("what was not found", () => {
  const NOT_FOUND = [
    "entry_not_loaded",
    "child_not_found",
    "event_not_found",
    "thread_not_found",
    "vacation_not_found",
    "vacation_request_not_found",
    "pickup_not_found",
    "thing_not_found",
    "unsettled_not_found",
    "contact_group_not_found",
  ];

  it("is told apart by its key, each in words of its own in Danish and English", () => {
    for (const t of [da, en]) {
      const said = NOT_FOUND.map((key) => actionErrorText(refused("not_found", key), t));
      expect(new Set(said).size).toBe(NOT_FOUND.length);
      expect(said).not.toContain(t("actionNotFound"));
    }
    expect(actionErrorText(refused("not_found", "entry_not_loaded"), en)).toBe(
      "Aula Connect's login is not loaded just now. Try again once Aula Connect has started.",
    );
    expect(actionErrorText(refused("not_found", "child_not_found"), da)).toBe(
      "Aula Connect har ikke længere dette barn gennem dette login. Genindlæs siden.",
    );
    expect(actionErrorText(refused("not_found", "event_not_found"), en)).toBe(
      "Aula no longer has this event.",
    );
  });

  it("is said by the code where the key is none the cards know", () => {
    expect(actionErrorText(refused("not_found"), en)).toBe(en("actionNotFound"));
    expect(actionErrorText(refused("not_found", "new_thing_not_found"), en)).toBe(
      en("actionNotFound"),
    );
    expect(errorText(refused("not_found"), en)).toBe(en("errorNotFound"));
  });

  it("tells the entry and the child apart where the children's days are read", () => {
    expect(errorText(refused("not_found", "entry_not_loaded"), en)).toBe(en("errorEntryNotLoaded"));
    expect(errorText(refused("not_found", "child_not_found"), en)).toBe(en("errorChildNotFound"));
  });

  it("tells a task or a thing gone from the entry or the child, where a tick fails", () => {
    expect(tickErrorText(refused("not_found", "task_not_found"), en)).toBe(en("tickGone"));
    expect(tickErrorText(refused("not_found", "thing_not_brought"), en)).toBe(en("tickGone"));
    expect(tickErrorText(refused("not_found", "entry_not_loaded"), en)).toBe(
      en("errorEntryNotLoaded"),
    );
    expect(tickErrorText(refused("not_found", "child_not_found"), en)).toBe(
      en("errorChildNotFound"),
    );
  });

  it("tells the event from the entry and the child, where an event is read", () => {
    expect(eventErrorText(refused("not_found", "event_not_found"), en)).toBe(en("eventNotFound"));
    expect(eventErrorText(refused("not_found"), en)).toBe(en("eventNotFound"));
    expect(eventErrorText(refused("not_found", "entry_not_loaded"), en)).toBe(
      en("errorEntryNotLoaded"),
    );
    expect(eventErrorText(refused("not_found", "child_not_found"), en)).toBe(
      en("errorChildNotFound"),
    );
  });

  it("tells a thing to bring from the entry and the child, where what is brought is saved", () => {
    expect(packErrorText(refused("not_found", "thing_not_found"), en)).toBe(
      en("errorThingNotFound"),
    );
    expect(packErrorText(refused("not_found", "entry_not_loaded"), en)).toBe(
      en("errorEntryNotLoaded"),
    );
    expect(packErrorText(refused("not_found"), en)).toBe(en("packNotFound"));
  });
});

describe("an error worded by its key", () => {
  it("says the login to Aula has expired, wherever it comes", () => {
    const expired = refused("home_assistant_error", "login_expired");
    const said = "The login to Aula has expired. Log in again with MitID in Aula Connect.";
    expect(errorText(expired, en)).toBe(said);
    expect(actionErrorText(expired, en)).toBe(said);
    expect(eventErrorText(expired, en)).toBe(said);
    expect(actionErrorText(new ChangeFailed(expired, { type: "x" }), en)).toBe(said);
  });

  it("names the right the login does not give by what it lets do, never by its key", () => {
    expect(
      actionErrorText(refused("not_allowed", "right_missing", { right: "vacations" }), en),
    ).toBe(
      "This login does not let you register vacations. Ask the person it belongs to, or change what it shares.",
    );
    expect(
      packErrorText(refused("not_allowed", "right_missing", { right: "pack_changes" }), da),
    ).toBe(
      "Dette login lader dig ikke ændre, hvad der skal med. Spørg den, det tilhører, eller ændr det, det deler.",
    );
    for (const t of [da, en]) {
      const said = RIGHTS.map((right) =>
        actionErrorText(refused("not_allowed", "right_missing", { right }), t),
      );
      expect(new Set(said).size).toBe(RIGHTS.length);
      expect(said.filter((text) => text.includes("_") || text === t("actionNotAllowed"))).toEqual(
        [],
      );
    }
    expect(
      actionErrorText(refused("not_allowed", "right_missing", { right: "new_right" }), en),
    ).toBe(en("actionNotAllowed"));
    expect(actionErrorText(refused("not_allowed"), en)).toBe(en("actionNotAllowed"));
    expect(actionErrorText(refused("not_allowed", "right_missing"), en)).toBe(
      en("actionNotAllowed"),
    );
  });

  it("says a change Aula could not be reached for, or refused, was not done", () => {
    expect(actionErrorText(refused("not_sent", "not_sent"), en)).toBe(
      "Aula could not be reached, or refused it, so it was not done. Try again.",
    );
    expect(actionErrorText(refused("not_sent", "not_written"), en)).toBe(en("changeNotWritten"));
  });

  it("says Aula's and Aula Connect's own refusals by their key, and any other as refused", () => {
    expect(actionErrorText(refused("service_validation_error", "no_sick_route"), en)).toBe(
      "Aula offers no way to report this child sick. Tell the institution another way.",
    );
    expect(actionErrorText(refused("service_validation_error", "no_custody"), en)).toBe(
      "Only a guardian with custody of the child can change this in Aula.",
    );
    expect(actionErrorText(refused("service_validation_error", "message_too_long"), da)).toBe(
      "Intet blev sendt: beskeden er længere, end Aula tager imod.",
    );
    expect(
      actionErrorText(
        refused("service_validation_error", "plan_outside_hours", {
          open: "07:00",
          close: "17:00",
        }),
        en,
      ),
    ).toBe("Nothing was sent: a time is outside the institution's hours that day, 07:00 to 17:00.");
    expect(actionErrorText(refused("service_validation_error", "new_rule"), en)).toBe(
      "Aula Connect refused it, so nothing was sent.",
    );
    expect(actionErrorText(refused("service_validation_error"), en)).toBe(
      "Aula Connect refused it, so nothing was sent.",
    );
  });

  it("says a request it could not read without its message", () => {
    expect(actionErrorText(refused("invalid_format"), en)).toBe("Aula Connect could not read it.");
    expect(errorText(refused("home_assistant_error", "cannot_connect"), en)).toBe(
      "Aula could not be read just now. Try again later.",
    );
    expect(errorText(refused("unknown_error"), en)).toBe(
      "Aula could not be read just now. Try again later.",
    );
  });

  it("says a change already being sent, or sent before as another, was not sent again", () => {
    expect(actionErrorText(refused("in_progress", "in_progress"), en)).toBe(
      "This change is already being sent. Wait a moment.",
    );
    expect(actionErrorText(refused("request_conflict", "request_conflict"), en)).toBe(
      "This change's key was sent before with another change, so nothing was sent. Try again.",
    );
  });

  it("says a sensitive thread and notifications Aula does not clear by their key", () => {
    expect(errorText(refused("not_supported", "thread_sensitive"), en)).toBe(
      "The thread is marked sensitive. Read it in Aula.",
    );
    expect(actionErrorText(refused("not_supported", "not_cleared"), en)).toBe(
      "Aula does not clear these notifications at once.",
    );
    expect(actionErrorText(refused("not_supported"), en)).toBe(en("actionNotSupported"));
  });
});
