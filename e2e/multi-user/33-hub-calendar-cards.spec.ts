import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import {
  account,
  actors,
  baseUrl,
  fixtureUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The calendar cards of the contact hub timeline: the appointment card (state,
// link to the Agenda, another user's event reduced to its date and owner), the
// invitation card (Accepter, Peut-être, Refuser; « Annuler » after an automatic
// insertion) and the cards of the appointments the intake found in a mail
// (HUB-17, HUB-17b). At 360, 390 and 430 px, targets >= 44 px, French only.

test.describe.configure({ mode: "serial" });

const people = actors();
const ROOT = account("root");
const OTHER = account("a");
const lastName = unique("Agenda");
const contactEmail = `ada-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}@example.test`;
const TIMELINE = /\/api\/contacts\/\d+\/timeline/;
let contactId = 0;

const DAY_MS = 86_400_000;
/** `YYYY-MM-DD` of the given instant in Europe/Paris, the browser zone of this spec. */
const parisDay = (time: Date): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(time);
const dayOf = (offset: number): string =>
  parisDay(new Date(Date.now() + offset * DAY_MS));
const at = (daysAgo: number, hour: number, minute: number): number => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
};

type Owner = ReturnType<typeof account>;

/** An event placed in `owner`'s calendar with the contact as guest; returns its uid. */
async function seedEvent(
  owner: Owner,
  offset: number,
  title: string,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const uid = `hub17b-${title.replace(/\s+/g, "-")}@example.test`;
  const response = await fetch(`${fixtureUrl}/__fixture/seed-event`, {
    method: "POST",
    body: JSON.stringify({
      account: owner.id,
      event: {
        uid,
        title,
        start: `${dayOf(offset)}T09:00:00`,
        duration: "PT1H",
        timeZone: "Europe/Paris",
        calendarIds: { [`${owner.id}-cal`]: true },
        participants: {
          o: { email: owner.email, roles: { owner: true, attendee: true } },
          p1: {
            email: contactEmail,
            roles: { attendee: true },
            participationStatus: "needs-action",
          },
        },
        ...extra,
      },
    }),
  });
  expect(response.ok).toBe(true);
  return uid;
}

type TimelineEvent = {
  id: string;
  ts: number;
  title: string | null;
  status: string | null;
  mine: boolean;
  ownerEmail: string;
};

/** The events the real timeline returns for the contact, as the owner of the session. */
async function realEvents(): Promise<TimelineEvent[]> {
  const answer = await people.root.get(
    `/api/contacts/${contactId}/timeline?kinds=event&limit=100`,
  );
  return answer.json<{ items: TimelineEvent[] }>().items;
}

async function sessionContext(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies().root.split("=");
  const ctx = await browser.newContext({
    viewport,
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    isMobile: viewport.width < 760,
    hasTouch: viewport.width < 760,
    extraHTTPHeaders: { "x-forwarded-for": freshAddress() },
  });
  await ctx.addCookies([
    {
      name,
      value: value.join("="),
      domain: new URL(baseUrl).hostname,
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
  return ctx;
}

/** The real timeline answer plus the stubbed items whose kind the request asks for. */
async function stubTimeline(page: Page, extra: { kind: string; ts: number }[]) {
  await page.route(TIMELINE, async (route) => {
    const real = await route.fetch();
    const body = (await real.json()) as {
      items: { ts: number }[];
      nextCursor: string | null;
    };
    const kinds = new URL(route.request().url()).searchParams
      .get("kinds")
      ?.split(",");
    const added = extra.filter((i) => kinds?.includes(i.kind));
    const items = [...body.items, ...added].sort((x, y) => y.ts - x.ts);
    await route.fulfill({
      response: real,
      json: { items, nextCursor: body.nextCursor },
    });
  });
}

const logOf = (page: Page) =>
  page.getByRole("log", { name: "Échanges avec le contact" });

/** The date label the app draws for a timestamp, computed by the browser itself. */
const whenOf = (page: Page, ts: number): Promise<string> =>
  page.evaluate(
    (value) =>
      new Intl.DateTimeFormat("fr-FR", {
        dateStyle: "full",
        timeStyle: "short",
      }).format(new Date(value)),
    ts,
  );

// ---- stubs for the cards that need a mail ----

const INVITE_ID = "inv-m1";
const INSERTED_ID = "inv-m2";
const INVITE_TITLE = unique("Revue projet");
const INSERTED_TITLE = unique("Point equipe");

async function stubInvitations(page: Page) {
  await page.route(
    /\/api\/mail\/accounts\/[^/]+\/messages\/[^/]+\/invitation$/,
    (route) => {
      const id = /messages\/([^/]+)\/invitation/.exec(
        route.request().url(),
      )![1];
      return route.fulfill({
        json: {
          invitation: {
            method: "REQUEST",
            uid: `uid-${id}`,
            allDay: false,
            start: {
              utc: "2030-03-05T13:00:00.000Z",
              local: "2030-03-05T14:00:00",
              zone: "Europe/Paris",
            },
            summary: id === INVITE_ID ? INVITE_TITLE : INSERTED_TITLE,
            location: null,
            organizer: { email: OTHER.email, name: "Olga" },
            verified: true,
            localCopy: {
              state: id === INSERTED_ID ? "present" : "absent",
              eventId: id === INSERTED_ID ? "evt-ins" : null,
            },
          },
        },
      });
    },
  );
}

const invitationItems = [
  {
    id: INVITE_ID,
    kind: "invitation",
    ts: at(2, 10, 0),
    action: "skipped",
    eventId: `uid-${INVITE_ID}`,
  },
  {
    id: INSERTED_ID,
    kind: "invitation",
    ts: at(2, 11, 0),
    action: "inserted",
    eventId: `uid-${INSERTED_ID}`,
  },
];

const AUTO_SUBJECT = unique("Point budget");
const KEPT_SUBJECT = unique("Revue devis");
const SUGGESTED_SUBJECT = unique("Rendez-vous client");
const detectedItems = [
  {
    id: "det-auto",
    kind: "detected",
    ts: at(1, 9, 0),
    action: "inserted",
    logId: 42,
    subject: `Re: ${AUTO_SUBJECT}`,
    start: Date.now() + 2 * DAY_MS,
  },
  {
    id: "det-kept",
    kind: "detected",
    ts: at(1, 9, 30),
    action: "inserted",
    logId: 43,
    subject: KEPT_SUBJECT,
    start: Date.now() + 3 * DAY_MS,
  },
  {
    id: "det-sugg",
    kind: "detected",
    ts: at(1, 10, 0),
    action: "suggested",
    logId: null,
    subject: SUGGESTED_SUBJECT,
    start: Date.now() + 4 * DAY_MS,
  },
];

const CONTENT = (id: string) => ({
  id,
  threadId: "t1",
  subject: SUGGESTED_SUBJECT,
  from: [{ name: "Ada", email: contactEmail }],
  to: [],
  cc: [],
  replyTo: [],
  receivedAt: null,
  document: "",
  text: "Bonjour",
  remoteImages: 0,
  imagesShown: false,
  attachments: [],
});

test.beforeAll(async () => {
  const ada = await people.root.post("/api/contacts", {
    first_name: "Ada",
    last_name: lastName,
    email_jsonb: [{ email: contactEmail, type: "Work" }],
    phone_jsonb: [],
  });
  expect(ada.status).toBe(201);
  contactId = ada.json<{ id: number }>().id;
});

// ---- HUB-17: the appointment card ----

test("the appointment card shows the title, the date and its state with a link to the Agenda, and another user's event shows its date and owner only", async ({
  browser,
}) => {
  const title = unique("Dejeuner");
  const secret = unique("Confidentiel");
  const uid = await seedEvent(ROOT, 61, title, { status: "tentative" });
  await seedEvent(OTHER, 64, secret);
  const isOtherOnOwnDay = (e: TimelineEvent) =>
    !e.mine &&
    e.ownerEmail === OTHER.email &&
    parisDay(new Date(e.ts)) === dayOf(64);
  await expect
    .poll(
      async () => {
        const events = await realEvents();
        return (
          events.some((e) => e.title === title) && events.some(isOtherOnOwnDay)
        );
      },
      { timeout: 90_000 },
    )
    .toBe(true);
  const events = await realEvents();
  const mine = events.find((e) => e.title === title)!;
  const theirs = events.find(isOtherOnOwnDay)!;
  expect(mine).toMatchObject({ id: uid, status: "tentative", mine: true });
  expect(theirs).toMatchObject({ title: null, status: null, mine: false });

  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show`);
  const log = logOf(page);

  const own = log.getByRole("region", {
    name: `Rendez-vous : ${title}, ${await whenOf(page, mine.ts)}`,
    exact: true,
  });
  await expect(own).toBeVisible();
  await expect(own.getByText("Provisoire")).toBeVisible();
  await expect(
    own.getByRole("link", { name: "Ouvrir dans l’agenda" }),
  ).toHaveAttribute("href", new RegExp(`/calendar\\?date=${dayOf(61)}&event=`));

  const other = log.getByRole("region", {
    name: `Rendez-vous de ${OTHER.email}, ${await whenOf(page, theirs.ts)}`,
    exact: true,
  });
  await expect(other).toBeVisible();
  await expect(other.getByText(`Rendez-vous de ${OTHER.email}`)).toBeVisible();
  await expect(other.getByRole("link")).toHaveCount(0);
  await expect(other.getByText(/Provisoire|Confirmé|Passé/)).toHaveCount(0);
  await expect(page.getByText(secret)).toHaveCount(0);
  await ctx.close();
});

test("a confirmed appointment says Confirmé and its icon opens the Agenda on that day", async ({
  browser,
}) => {
  const title = unique("Revue annuelle");
  await seedEvent(ROOT, 62, title);
  await expect
    .poll(async () => (await realEvents()).some((e) => e.title === title), {
      timeout: 90_000,
    })
    .toBe(true);
  const mine = (await realEvents()).find((e) => e.title === title)!;

  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show`);
  const card = logOf(page).getByRole("region", {
    name: `Rendez-vous : ${title}, ${await whenOf(page, mine.ts)}`,
    exact: true,
  });
  await expect(card.getByText("Confirmé")).toBeVisible();

  await card.getByRole("link", { name: "Ouvrir dans l’agenda" }).click();
  await expect(page).toHaveURL(new RegExp(`/calendar\\?date=${dayOf(62)}`));
  await ctx.close();
});

test("an appointment that ended says Passé", async ({ browser }) => {
  const title = unique("Ancien rendez-vous");
  await seedEvent(ROOT, -63, title);
  await expect
    .poll(async () => (await realEvents()).some((e) => e.title === title), {
      timeout: 90_000,
    })
    .toBe(true);
  const mine = (await realEvents()).find((e) => e.title === title)!;

  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show`);
  const card = logOf(page).getByRole("region", {
    name: `Rendez-vous : ${title}, ${await whenOf(page, mine.ts)}`,
    exact: true,
  });
  await expect(card.getByText("Passé")).toBeVisible();
  await ctx.close();
});

// ---- HUB-17: the invitation card ----

test("the invitation card has the three answer icons, and one tap sends the answer", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await stubTimeline(page, invitationItems);
  await stubInvitations(page);
  const answers: unknown[] = [];
  await page.route(/\/messages\/[^/]+\/invitation\/answer$/, (route) => {
    answers.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        eventId: "evt-1",
        created: true,
        previousStatus: null,
        status: "accepted",
        replied: true,
      },
    });
  });
  await page.goto(`/#/contacts/${contactId}/show`);

  const card = logOf(page).getByRole("region", {
    name: new RegExp(`^Invitation : ${INVITE_TITLE}, `),
  });
  await expect(card).toBeVisible();
  await expect(card.getByRole("button")).toHaveCount(3);
  await expect(card.getByRole("button", { name: "Peut-être" })).toBeVisible();
  await expect(card.getByRole("button", { name: "Refuser" })).toBeVisible();
  await card.getByRole("button", { name: "Accepter" }).click();
  await expect(card.getByRole("button", { name: "Accepter" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect(answers).toEqual([{ status: "accepted" }]);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await ctx.close();
});

const closeNotice = (page: Page) =>
  page.getByRole("button", { name: "Fermer la notification" }).click();

test("after an automatic insertion the invitation card removes the event only on the Annuler click", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await stubTimeline(page, invitationItems);
  await stubInvitations(page);
  const removals: string[] = [];
  await page.route(
    /\/api\/calendar\/accounts\/[^/]+\/events\/evt-ins$/,
    (route) => {
      removals.push(route.request().method());
      return route.fulfill({ status: 204 });
    },
  );
  await page.goto(`/#/contacts/${contactId}/show`);

  const card = logOf(page).getByRole("region", {
    name: new RegExp(`^Rendez-vous ajouté : ${INSERTED_TITLE}, `),
  });
  await expect(card).toBeVisible();
  expect(removals).toEqual([]);

  await card.getByRole("button", { name: "Annuler" }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByText("Rendez-vous retiré de l’agenda")).toBeVisible();
  expect(removals).toEqual([]);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.getByRole("button", { name: "Fermer la notification" }).click();
  await expect.poll(() => removals).toEqual(["DELETE"]);
  await expect(card).toHaveCount(0);
  await ctx.close();
});

// ---- HUB-17b: the cards of appointments found by the intake ----

test("an appointment added automatically is hidden on Annuler and undone only when the notice closes, with no dialog", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await stubTimeline(page, detectedItems);
  const undone: string[] = [];
  await page.route(/\/api\/intake\/\d+\/undo$/, (route) => {
    undone.push(
      route
        .request()
        .url()
        .replace(/^.*\/api/, "/api"),
    );
    return route.fulfill({ status: 204 });
  });
  await page.goto(`/#/contacts/${contactId}/show`);

  const card = logOf(page).getByRole("region", {
    name: new RegExp(`^Rendez-vous ajouté automatiquement : ${AUTO_SUBJECT}, `),
  });
  await expect(card).toBeVisible();
  await expect(card.getByText("Ajouté automatiquement")).toBeVisible();
  await expect(card.getByRole("button")).toHaveCount(1);
  expect(undone).toEqual([]);

  await card.getByRole("button", { name: "Annuler" }).click();
  await expect(card).toHaveCount(0);
  await expect(page.getByText("Rendez-vous retiré de l’agenda")).toBeVisible();
  expect(undone).toEqual([]);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await closeNotice(page);
  await expect.poll(() => undone).toEqual(["/api/intake/42/undo"]);
  await expect(card).toHaveCount(0);
  await ctx.close();
});

test("the Annuler action of the notice brings the automatic appointment back and calls nothing", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await stubTimeline(page, detectedItems);
  const undone: string[] = [];
  await page.route(/\/api\/intake\/\d+\/undo$/, (route) => {
    undone.push(route.request().url());
    return route.fulfill({ status: 204 });
  });
  await page.goto(`/#/contacts/${contactId}/show`);

  const card = logOf(page).getByRole("region", {
    name: new RegExp(`^Rendez-vous ajouté automatiquement : ${AUTO_SUBJECT}, `),
  });
  await card.getByRole("button", { name: "Annuler" }).click();
  await expect(card).toHaveCount(0);

  await page.getByText("Rendez-vous retiré de l’agenda").waitFor();
  await page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Rendez-vous retiré de l’agenda" })
    .getByRole("button", { name: "Annuler" })
    .click();
  await expect(card).toBeVisible();
  expect(undone).toEqual([]);
  await ctx.close();
});

test("an automatic appointment the user changed since is kept: on 409 the card comes back without its Annuler", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await stubTimeline(page, detectedItems);
  await page.route(/\/api\/intake\/43\/undo$/, (route) =>
    route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({ message: "The appointment was changed since." }),
    }),
  );
  await page.goto(`/#/contacts/${contactId}/show`);

  const card = logOf(page).getByRole("region", {
    name: new RegExp(`^Rendez-vous ajouté automatiquement : ${KEPT_SUBJECT}, `),
  });
  await card.getByRole("button", { name: "Annuler" }).click();
  await expect(card).toHaveCount(0);
  await closeNotice(page);
  await expect(
    card.getByText(
      "Ce rendez-vous a été modifié depuis son ajout : il reste dans votre agenda.",
    ),
  ).toBeVisible();
  await expect(card.getByRole("button")).toHaveCount(0);
  await ctx.close();
});

test("a suggested appointment is added on Ajouter à l’agenda with the contact as guest, or dismissed on Ignorer once the notice closes", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await stubTimeline(page, detectedItems);
  const created: { title: string; participants: { email: string }[] }[] = [];
  const outcomes: unknown[] = [];
  await page.route(/\/messages\/det-sugg\/appointments$/, (route) =>
    route.fulfill({
      json: {
        messageId: "det-sugg",
        candidates: [
          {
            start: "2030-03-05T14:00:00+01:00",
            end: "2030-03-05T15:00:00+01:00",
            allDay: false,
            title: SUGGESTED_SUBJECT,
            sourceSpan: { start: 0, end: 9, text: "rdv mardi" },
          },
        ],
        outcome: null,
      },
    }),
  );
  await page.route(/\/messages\/det-sugg\/content/, (route) =>
    route.fulfill({ json: CONTENT("det-sugg") }),
  );
  await page.route(
    /\/api\/calendar\/accounts\/[^/]+\/appointments$/,
    (route) => {
      created.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { uid: "ap-det" } });
    },
  );
  await page.route(/\/messages\/det-sugg\/appointments\/outcome$/, (route) => {
    outcomes.push(route.request().postDataJSON());
    return route.fulfill({ json: { outcome: "inserted" } });
  });
  await page.goto(`/#/contacts/${contactId}/show`);

  const card = logOf(page).getByRole("region", {
    name: new RegExp(`^Rendez-vous détecté : ${SUGGESTED_SUBJECT}, `),
  });
  await expect(card).toBeVisible();
  await expect(card.getByRole("button")).toHaveCount(2);
  await expect(card.getByRole("button", { name: "Ignorer" })).toBeVisible();
  expect(created).toEqual([]);

  await card.getByRole("button", { name: "Ajouter à l’agenda" }).click();
  await expect(
    card.getByText("Rendez-vous ajouté à votre agenda."),
  ).toBeVisible();
  expect(created).toHaveLength(1);
  expect(created[0]!.title).toBe(SUGGESTED_SUBJECT);
  expect(created[0]!.participants.map((p) => p.email)).toContain(contactEmail);
  expect(outcomes).toEqual([{ action: "inserted", eventId: "ap-det" }]);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  outcomes.length = 0;
  await page.reload();
  const again = logOf(page).getByRole("region", {
    name: new RegExp(`^Rendez-vous détecté : ${SUGGESTED_SUBJECT}, `),
  });
  await again.getByRole("button", { name: "Ignorer" }).click();
  await expect(again).toHaveCount(0);
  await expect(page.getByText("Suggestion ignorée")).toBeVisible();
  expect(outcomes).toEqual([]);

  await closeNotice(page);
  await expect.poll(() => outcomes).toEqual([{ action: "dismissed" }]);
  await ctx.close();
});

for (const width of [360, 390, 430]) {
  test(`on a phone at ${width} px the calendar cards fit, keep 44 px targets and never scroll sideways`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, { width, height: 780 });
    const page = await ctx.newPage();
    await stubTimeline(page, [...invitationItems, ...detectedItems]);
    await stubInvitations(page);
    await page.goto(`/#/contacts/${contactId}/show`);

    const log = logOf(page);
    await expect(
      log.getByRole("region", {
        name: new RegExp(`^Invitation : ${INVITE_TITLE}, `),
      }),
    ).toBeVisible();
    await expect(
      log.getByRole("region", {
        name: new RegExp(`^Rendez-vous détecté : ${SUGGESTED_SUBJECT}, `),
      }),
    ).toBeVisible();
    await expect(
      log.getByRole("region", {
        name: new RegExp(
          `^Rendez-vous ajouté automatiquement : ${AUTO_SUBJECT}, `,
        ),
      }),
    ).toBeVisible();

    const probe = await page.evaluate(() => {
      const thread = document.querySelector('[data-slot="hub-timeline"]')!;
      const small = [
        ...thread.querySelectorAll<HTMLElement>("section button, section a"),
      ]
        .map((el) => el.getBoundingClientRect())
        .filter(
          (r) =>
            r.width > 0 &&
            (Math.round(r.width) < 44 || Math.round(r.height) < 44),
        )
        .map((r) => `${Math.round(r.width)}x${Math.round(r.height)}`);
      return {
        small,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      };
    });
    expect(probe.small).toEqual([]);
    expect(probe.scrollWidth).toBe(probe.clientWidth);
    await ctx.close();
  });
}
