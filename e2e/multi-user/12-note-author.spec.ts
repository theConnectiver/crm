import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
  type Response,
} from "@playwright/test";
import {
  account,
  actors,
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
  type ActorKey,
} from "./support.ts";

/** Mirrors WIDE_QUERY ("(min-width: 1280px)") in src/components/atomic-crm/hub/panel/useIsWide.ts: the side panel renders only from this width. */
const SIDE_PANEL_MIN_WIDTH = 1280;

// The author of a note (UX-NoteAuthor), through the page: two users each see
// the right author on the notes of a contact and of a deal, at 1440 and 390 px.
// The contact, the deal and the notes are created through the HTTP surface,
// each note by its own author, so the run needs no access to the database file.

test.describe.configure({ mode: "serial" });

const people = actors();
const noteOfA = unique("Note de A");
const noteOfB = unique("Note de B");
let contactId = 0;
let dealId = 0;

async function seed() {
  // The records belong to root, so the owner line never names A or B.
  const contact = await people.root.post("/api/contacts", {
    first_name: "Ada",
    last_name: unique("Auteur note-author"),
    email_jsonb: [],
  });
  expect(contact.status).toBe(201);
  contactId = contact.json<{ id: number }>().id;
  const deal = await people.root.post("/api/deals", {
    name: unique("Affaire note-author"),
    stage: "lead",
    amount: 1000,
    index: 0,
  });
  expect(deal.status).toBe(201);
  dealId = deal.json<{ id: number }>().id;
  const at = (minutes: number) =>
    new Date(Date.now() - minutes * 60_000).toISOString();
  for (const [text, key, minutes] of [
    [noteOfA, "a", 20],
    [noteOfB, "b", 10],
  ] as const) {
    const onContact = await people[key].post("/api/contact_notes", {
      contact_id: contactId,
      text,
      date: at(minutes),
    });
    expect(onContact.status).toBe(201);
    const onDeal = await people[key].post("/api/deal_notes", {
      deal_id: dealId,
      text,
      date: at(minutes),
    });
    expect(onDeal.status).toBe(201);
  }
}

async function sessionContext(
  browser: Browser,
  who: ActorKey,
  viewport: { width: number; height: number },
): Promise<BrowserContext> {
  const [name, ...value] = sessionCookies()[who].split("=");
  const ctx = await browser.newContext({
    viewport,
    locale: "fr-FR",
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

/** Listens for the four kinds of load problem (UA 4). */
function watchLoad(target: Page) {
  const problems = {
    consoleErrors: [] as string[],
    pageErrors: [] as string[],
    cspViolations: [] as string[],
    badResponses: [] as string[],
  };
  target.on("console", (message) => {
    if (message.type() === "error") problems.consoleErrors.push(message.text());
  });
  target.on("pageerror", (error) => problems.pageErrors.push(error.message));
  target.on("response", (response: Response) => {
    if (response.status() >= 400)
      problems.badResponses.push(`${response.status()} ${response.url()}`);
  });
  void target.exposeFunction("__reportCsp", (blocked: string) =>
    problems.cspViolations.push(blocked),
  );
  void target.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as unknown as Record<string, (b: string) => void>).__reportCsp(
        event.blockedURI,
      );
    });
  });
  return problems;
}

const clean = {
  consoleErrors: [],
  pageErrors: [],
  cspViolations: [],
  badResponses: [],
};

test.describe("author of a note", () => {
  test.beforeAll(async () => {
    await seed();
  });

  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    for (const who of ["a", "b"] as const) {
      const other = who === "a" ? "b" : "a";
      for (const screen of ["contact", "deal"] as const) {
        test(`${who.toUpperCase()} sees the author of each ${screen} note at ${viewport.width} px`, async ({
          browser,
        }) => {
          const ctx = await sessionContext(browser, who, viewport);
          const page = await ctx.newPage();
          const problems = watchLoad(page);

          await page.goto(
            screen === "contact"
              ? `/#/contacts/${contactId}/show`
              : `/#/deals/${dealId}/show`,
          );
          const main =
            screen === "deal"
              ? page.getByRole("dialog")
              : page.locator("#main-content");
          const own = who === "a" ? noteOfA : noteOfB;
          const theirs = who === "a" ? noteOfB : noteOfA;
          for (const text of [own, theirs]) {
            if (screen === "deal") {
              await expect(main.getByText(text)).toHaveCount(1);
              continue;
            }
            // A contact note shows once on each surface: the thread, the
            // author-attributed activity feed, and (desktop only) the side panel.
            const panel = viewport.width >= SIDE_PANEL_MIN_WIDTH ? 1 : 0;
            await expect(main.getByRole("log").getByText(text)).toHaveCount(1);
            await expect(
              main.getByRole("complementary").getByText(text),
            ).toHaveCount(panel);
            await expect(main.getByText(text)).toHaveCount(2 + panel);
          }

          // The other user is named by e-mail; the current user is "Vous"/"Moi".
          await expect(
            main.getByText(account(other).email).first(),
          ).toBeVisible();
          await expect(main.getByText(account(who).email)).toHaveCount(0);
          await expect(
            main.getByText(/Vous avez ajouté une note|\bMoi\b/).first(),
          ).toBeVisible();
          await page.waitForLoadState("networkidle");

          // The deal dialog is not laid out for a phone yet (another parcel):
          // sideways overflow and UA 4 are asserted on the contact record only.
          if (screen === "contact") {
            const overflow = await page.evaluate(
              () => document.documentElement.scrollWidth - window.innerWidth,
            );
            expect(overflow).toBeLessThanOrEqual(0);
            expect(problems).toEqual(clean);
          } else expect(problems.pageErrors).toEqual([]);
          await ctx.close();
        });
      }
    }
  }

  test("a note added by B is attributed to B without sending an owner", async ({
    browser,
  }) => {
    const ctx = await sessionContext(browser, "b", { width: 390, height: 844 });
    const page = await ctx.newPage();
    const text = unique("Ajout de B");
    await page.goto(`/#/contacts/${contactId}/show`);
    await page.getByRole("button", { name: "Noter" }).click();
    const sent: string[] = [];
    page.on("request", (request) => {
      if (request.method() === "POST" && request.url().includes("_notes"))
        sent.push(request.postData() ?? "");
    });
    await page.getByRole("textbox", { name: "Ajouter une note" }).fill(text);
    await page.getByRole("button", { name: "Enregistrer" }).click();
    // Saving on a phone redirects to the new note's page once the contact is
    // re-read, so the list is only a transient screen: assert the settled one,
    // where the note is signed "Moi" (B's own note).
    await expect(page).toHaveURL(
      new RegExp(`#/contacts/${contactId}/notes/\\d+$`),
    );
    const main = page.locator("#main-content");
    // The note's own page (heading "Note pour ...") is the settled view; only
    // there is the author the single "Moi" on the page.
    await expect(
      main.getByRole("heading", { name: /^Note pour/ }),
    ).toBeVisible();
    await expect(main.getByText(text)).toBeVisible();
    await expect(main.getByText(/\bMoi\b/)).toBeVisible();
    await expect(main.getByText(account("b").email)).toHaveCount(0);

    expect(sent).toHaveLength(1);
    expect(sent[0]).not.toContain("sales_id");
    expect(sent[0]).not.toContain("owner");
    await ctx.close();
  });
});
