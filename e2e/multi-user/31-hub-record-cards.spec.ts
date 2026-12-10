import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import {
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The record cards of the contact hub timeline (HUB-18): a task checkable in
// place with « Annuler », a deal stage change, a note and a mail link, each
// opening its record. The records are real (created through the API); only the
// two mails are stubbed, because no mail index can be seeded here. A mail link
// is the user's own: another user never gets it in the timeline.
// At 360, 390 and 430 px, targets >= 44 px, French only.

test.describe.configure({ mode: "serial" });

const people = actors();
const lastName = unique("Cartes");
const dealName = unique("Affaire hub-record-cards");
const taskText = unique("Relancer hub-record-cards");
const noteText = unique("Rencontre hub-record-cards");
const ACCOUNT = "acc-root";
const MESSAGE = "root-m1";
const TIMELINE = /\/api\/contacts\/\d+\/timeline/;
let contactId = 0;
let taskId = 0;
let dealId = 0;
let noteId = 0;

const at = (daysAgo: number, hour: number, minute: number): number => {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
};

const MAILS = [
  {
    id: "m2",
    kind: "mail",
    ts: at(4, 9, 30),
    threadId: "t1",
    direction: "out",
    mailboxRole: "sent",
    subject: "Re: Devis",
    hasAttachment: false,
    senderVerified: true,
  },
  {
    id: "m1",
    kind: "mail",
    ts: at(5, 16, 45),
    threadId: "t1",
    direction: "in",
    mailboxRole: "inbox",
    subject: "Devis",
    hasAttachment: false,
    senderVerified: true,
  },
];

async function sessionContext(
  browser: Browser,
  viewport: { width: number; height: number },
  who: "root" | "a" = "root",
): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies()[who].split("=");
  const ctx = await browser.newContext({
    viewport,
    locale: "fr-FR",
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

/** The real answer of the server plus two stubbed mails, newest first. */
async function stubMails(page: Page) {
  await page.route(TIMELINE, async (route) => {
    const real = await route.fetch();
    const body = (await real.json()) as {
      items: { ts: number }[];
      nextCursor: string | null;
    };
    const items = [...body.items, ...MAILS].sort((a, b) => b.ts - a.ts);
    await route.fulfill({
      response: real,
      json: { items, nextCursor: body.nextCursor },
    });
  });
  await page.route(/\/messages\/[^/]+\/content/, (route) => {
    const id = /\/messages\/([^/]+)\/content/.exec(route.request().url())![1];
    return route.fulfill({
      json: {
        id,
        threadId: "t1",
        subject: "",
        from: [],
        to: [],
        cc: [],
        replyTo: [],
        receivedAt: null,
        document: "",
        text: "Bonjour",
        remoteImages: 0,
        imagesShown: false,
        attachments: [],
      },
    });
  });
}

const logOf = (page: Page) =>
  page.getByRole("log", { name: "Échanges avec le contact" });

const taskRegion = (page: Page) =>
  logOf(page).getByRole("region", {
    name: `Tâche : ${taskText}`,
    exact: true,
  });

const doneDate = async (): Promise<string | null> => {
  const tasks = (await people.root.get("/api/tasks?limit=1000")).json<
    { id: number; done_date: string | null }[]
  >();
  return tasks.find((t) => t.id === taskId)!.done_date;
};

test.beforeAll(async () => {
  const ada = await people.root.post("/api/contacts", {
    first_name: "Ada",
    last_name: lastName,
    email_jsonb: [],
    phone_jsonb: [],
  });
  expect(ada.status).toBe(201);
  contactId = ada.json<{ id: number }>().id;
  const note = await people.root.post("/api/contact_notes", {
    contact_id: contactId,
    text: noteText,
    date: new Date(at(3, 10, 0)).toISOString(),
  });
  expect(note.status).toBe(201);
  noteId = note.json<{ id: number }>().id;
  const task = await people.root.post("/api/tasks", {
    contact_id: contactId,
    type: "none",
    text: taskText,
    due_date: new Date(Date.now() + 2 * 86_400_000).toISOString(),
  });
  expect(task.status).toBe(201);
  taskId = task.json<{ id: number }>().id;
  const deal = await people.root.post("/api/deals", {
    name: dealName,
    stage: "opportunity",
    amount: 1000,
    index: 0,
    contact_ids: [contactId],
  });
  expect(deal.status).toBe(201);
  dealId = deal.json<{ id: number }>().id;
  const moved = await people.root.patch(`/api/deals/${dealId}`, {
    stage: "won",
  });
  expect(moved.status).toBeLessThan(300);
});

test("at 1440 px the thread shows two mails, the note, the task and the deal in date order with the right cards", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await stubMails(page);
  await page.goto(`/#/contacts/${contactId}/show`);

  const log = logOf(page);
  await expect(taskRegion(page)).toBeVisible();
  await expect(log.getByRole("article")).toHaveCount(2);
  const names = await log
    .locator("article, section[aria-label]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? ""));

  // 2 mails + note + task + deal created + deal stage change = 6 items; the
  // mails and the note have fixed dates, the three others were made just now.
  expect(names).toHaveLength(6);
  expect(names[0]).toMatch(/^Reçu de Ada, .+ 16:45$/);
  expect(names[1]).toMatch(/^Envoyé à Ada, .+ 09:30$/);
  expect(names[2]).toMatch(/^Note, /);
  const rest = names.slice(3);
  expect(rest).toContain(`Tâche : ${taskText}`);
  expect(rest).toContain(`Affaire passée à l'étape « Gagnée », ${dealName}`);
  expect(
    rest.filter(
      (name) =>
        name.startsWith("Affaire créée en ") && name.endsWith(`, ${dealName}`),
    ),
  ).toHaveLength(1);
  await expect(log.getByText(noteText)).toBeVisible();
  await ctx.close();
});

test("the task is checked in place, « Annuler » reopens it, and no dialog opens", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show`);

  const card = taskRegion(page);
  await card.getByRole("checkbox", { name: /comme terminée/ }).click();
  await expect(page.getByText("Tâche terminée")).toBeVisible();
  await expect.poll(doneDate).not.toBeNull();
  await expect(
    card.getByRole("checkbox", { name: /comme à faire/ }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Annuler" }).click();
  await expect.poll(doneDate).toBeNull();
  await expect(
    card.getByRole("checkbox", { name: /comme terminée/ }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await ctx.close();
});

test("the deal card opens the deal and the note card opens the note", async ({
  browser,
}) => {
  const ctx = await sessionContext(browser, { width: 1440, height: 900 });
  const page = await ctx.newPage();
  await page.goto(`/#/contacts/${contactId}/show`);

  const log = logOf(page);
  await log
    .getByRole("region", {
      name: `Affaire passée à l'étape « Gagnée », ${dealName}`,
      exact: true,
    })
    .getByRole("link", { name: "Ouvrir l'affaire" })
    .click();
  await expect(page).toHaveURL(new RegExp(`/deals/${dealId}/show`));

  await page.goto(`/#/contacts/${contactId}/show`);
  await logOf(page)
    .getByRole("region", { name: /^Note, / })
    .getByRole("link", { name: "Ouvrir la note" })
    .click();
  await expect(page).toHaveURL(
    new RegExp(`/contacts/${contactId}/notes/${noteId}`),
  );
  await ctx.close();
});

test("a mail link is in its owner's timeline only, while tasks, notes and deals are shared", async ({
  browser,
}) => {
  const made = await people.root.post(`/api/mail/accounts/${ACCOUNT}/links`, {
    messageId: MESSAGE,
    entityType: "task",
    entityId: taskId,
  });
  expect(made.status).toBe(201);
  const linkId = made.json<{ id: number }>().id;
  try {
    const query = `/api/contacts/${contactId}/timeline?kinds=link,task,note,deal`;
    const kindsOf = async (who: "root" | "a") =>
      (await people[who].get(query))
        .json<{ items: { kind: string }[] }>()
        .items.map((item) => item.kind);
    const mine = await kindsOf("root");
    const theirs = await kindsOf("a");
    expect(mine).toContain("link");
    expect(theirs).not.toContain("link");
    expect(theirs).toEqual(expect.arrayContaining(["task", "note", "deal"]));

    const ownerCtx = await sessionContext(browser, {
      width: 1440,
      height: 900,
    });
    const owner = await ownerCtx.newPage();
    await owner.goto(`/#/contacts/${contactId}/show`);
    const card = logOf(owner).getByRole("region", {
      name: "Tâche créée depuis un courrier",
    });
    await expect(card).toBeVisible();
    await expect(
      card.getByRole("link", { name: "Ouvrir le courrier" }),
    ).toHaveAttribute("href", new RegExp(`/mail\\?message=${MESSAGE}$`));
    await ownerCtx.close();

    const otherCtx = await sessionContext(
      browser,
      { width: 1440, height: 900 },
      "a",
    );
    const other = await otherCtx.newPage();
    await other.goto(`/#/contacts/${contactId}/show`);
    await expect(taskRegion(other)).toBeVisible();
    await expect(
      logOf(other).getByRole("region", {
        name: "Tâche créée depuis un courrier",
      }),
    ).toHaveCount(0);
    await otherCtx.close();
  } finally {
    await people.root.delete(`/api/mail/accounts/${ACCOUNT}/links/${linkId}`);
  }
});

for (const width of [360, 390, 430]) {
  test(`on a phone at ${width} px the cards fit, keep 44 px targets and never scroll sideways`, async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, { width, height: 780 });
    const page = await ctx.newPage();
    await stubMails(page);
    await page.goto(`/#/contacts/${contactId}/show`);

    const log = logOf(page);
    await expect(taskRegion(page)).toBeVisible();
    await expect(log.getByRole("region")).toHaveCount(4);

    const probe = await page.evaluate(() => {
      const log = document.querySelector('[data-slot="hub-timeline"]')!;
      const small = [
        ...log.querySelectorAll<HTMLElement>(
          "section button, section a, section [role=checkbox]",
        ),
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

test.afterAll(async () => {
  // Nothing else to clean: the link of the isolation test is removed in its own
  // `finally`, so 23-mail-task.spec.ts finds no stray link on the same message.
});
