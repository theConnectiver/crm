import { expect, test, type Page } from "@playwright/test";
import {
  account,
  actors,
  fixtureUrl,
  freshAddress,
  password,
  refreshSessions,
  unique,
} from "./support.ts";
import { signInThroughPage } from "./ui.ts";

// The Agenda screen (UX-Calendar): readable calendar names, a short French
// time zone list, and an invitation answered from the page.

const people = actors();
const A = account("a");
const B = account("b");

// Page sign-ins replace sessions: B is signed in through the page, so its
// stored session is renewed when the file is done (the others are untouched).
test.afterAll(async () => {
  await refreshSessions(["b"]);
});
test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": freshAddress() });
});

// Waits for the login response itself, so the next navigation never races the sign-in.
async function signInAndWait(page: Page, who: typeof B): Promise<void> {
  const login = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname === "/api/auth/login",
  );
  await signInThroughPage(page, who, password);
  expect((await login).status()).toBe(200);
}

async function seedInvitation(title: string): Promise<string> {
  const answer = await fetch(`${fixtureUrl}/__fixture/seed-event`, {
    method: "POST",
    body: JSON.stringify({
      account: B.id,
      event: {
        title,
        start: "2026-12-14T09:00:00",
        duration: "PT1H",
        timeZone: "Europe/Paris",
        calendarIds: { [`${B.id}-cal`]: true },
        participants: {
          o: { name: "Olga", email: A.email, roles: { owner: true } },
          p1: {
            email: B.email,
            roles: { attendee: true },
            participationStatus: "needs-action",
          },
        },
      },
    }),
  });
  return ((await answer.json()) as { id: string }).id;
}

test("the calendars have readable names and the time zone list is short and French", async ({
  page,
}) => {
  await signInAndWait(page, B);
  await page.goto("/#/calendar");

  const mine = page.getByRole("group", { name: "Mes agendas" });
  await expect(mine.getByRole("checkbox")).not.toHaveCount(0);
  expect(await mine.innerText()).not.toContain("@");

  const zone = page.getByLabel("Fuseau horaire");
  const labels = await zone.locator("option").allTextContents();
  expect(labels.length).toBeLessThan(60);
  expect(labels.some((label) => label.startsWith("Paris · heure"))).toBe(true);
});

test("an invited account answers from the page and the answer is stored", async ({
  page,
}) => {
  const title = unique("Revue");
  const eventId = await seedInvitation(title);

  await signInAndWait(page, B);
  await page.goto("/#/calendar");
  const pending = page.getByRole("region", { name: "Invitations en attente" });
  await expect(pending.getByText(title)).toBeVisible();
  await expect(pending.getByText("De Olga")).toBeVisible();

  await pending.getByRole("button", { name: "Peut-être" }).click();

  await expect(pending.getByText(title)).toHaveCount(0);
  // Read it back with the page's own session (one session per user).
  const stored = await page.request.get(
    `/api/calendar/accounts/${B.id}/events/${eventId}`,
  );
  expect(stored.status()).toBe(200);
  const event = (await stored.json()) as {
    participants: Record<string, { participationStatus: string }>;
  };
  expect(event.participants.p1!.participationStatus).toBe("tentative");

  // The answer is still there after a reload: nothing was kept in the page.
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Invitations en attente" })
      .getByText(title),
  ).toHaveCount(0);
});

test("a guest cannot answer for another account", async () => {
  const eventId = await seedInvitation(unique("Privé"));

  const refused = await people.a.post(
    `/api/calendar/accounts/${B.id}/events/${eventId}/reply`,
    { status: "accepted" },
  );

  expect(refused.status).toBe(403);
});
