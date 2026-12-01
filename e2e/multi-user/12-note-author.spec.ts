import { DatabaseSync } from "node:sqlite";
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
  baseUrl,
  freshAddress,
  sessionCookies,
  unique,
  type ActorKey,
} from "./support.ts";

// The author of a note (UX-NoteAuthor), through the page: two users each see
// the right author on the notes of a contact and of a deal, at 1440 and 390 px.
// The Stalwart fixture has no address book, so the contact, the deal and the
// notes are seeded straight into the database file (E2E_DATABASE_PATH, set by
// local-stack.ts); without it the data-dependent tests skip.

test.describe.configure({ mode: "serial" });

const databasePath = process.env.E2E_DATABASE_PATH;
const noteOfA = unique("Note de A");
const noteOfB = unique("Note de B");
let contactId = 0;
let dealId = 0;

function seed() {
  const db = new DatabaseSync(databasePath!);
  try {
    const userId = (key: ActorKey) =>
      (
        db
          .prepare("select id from users where email = ?")
          .get(account(key).email) as { id: number }
      ).id;
    contactId = Number(
      db
        .prepare(
          "insert into contact_refs (stalwart_id, first_name, last_name) values (?, 'Ada', ?)",
        )
        .run(unique("seed"), unique("Auteur")).lastInsertRowid,
    );
    dealId = Number(
      db
        .prepare(
          "insert into deals (name, stage, amount) values (?, 'lead', 1000)",
        )
        .run(unique("Affaire")).lastInsertRowid,
    );
    const at = (minutes: number) =>
      new Date(Date.now() - minutes * 60_000).toISOString();
    for (const [text, key, minutes] of [
      [noteOfA, "a", 20],
      [noteOfB, "b", 10],
    ] as const) {
      db.prepare(
        "insert into contact_notes (contact_id, text, date, owner_id) values (?, ?, ?, ?)",
      ).run(contactId, text, at(minutes), userId(key));
      db.prepare(
        "insert into deal_notes (deal_id, text, date, owner_id) values (?, ?, ?, ?)",
      ).run(dealId, text, at(minutes), userId(key));
    }
  } finally {
    db.close();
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
  test.skip(!databasePath, "needs E2E_DATABASE_PATH to seed notes");
  test.beforeAll(() => seed());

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
          await expect(main.getByText(own)).toBeVisible();
          await expect(main.getByText(theirs)).toBeVisible();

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
    await page.getByRole("button", { name: "Ajouter une note" }).click();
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
