import { expect, test, type BrowserContext } from "@playwright/test";
import {
  account,
  actors,
  baseUrl,
  fixtureUrl,
  freshAddress,
  sessionCookies,
  unique,
} from "./support.ts";

// The Agenda screen (UX-Calendar): readable calendar names, a short French
// time zone list, and an invitation answered from the page.

const people = actors();
const A = account("a");
const B = account("b");

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": freshAddress() });
});

// Signs B in with the session the global setup already opened. A login per
// test would spend B's budget of 10 attempts per 15 minutes (an HTTP 429 from
// the 11th), so a repeated or full run would fail on the limit, not on a defect.
async function signInAs(context: BrowserContext, who: typeof B): Promise<void> {
  const [name, ...value] = sessionCookies()[who.key].split("=");
  await context.addCookies([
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
  context,
}) => {
  await signInAs(context, B);
  await page.goto("/#/calendar");

  const mine = page.getByRole("group", { name: "Mes agendas" });
  await expect(mine.getByRole("button")).not.toHaveCount(0);
  expect(await mine.innerText()).not.toContain("@");

  await page.getByRole("combobox", { name: "Fuseau horaire" }).click();
  const labels = await page.getByRole("option").allTextContents();
  expect(labels.length).toBeLessThan(60);
  expect(labels.some((label) => /^Paris \(UTC\+[12]\)$/.test(label))).toBe(
    true,
  );
});

test("an invited account answers from the page and the answer is stored", async ({
  page,
  context,
}) => {
  const title = unique("Revue");
  const eventId = await seedInvitation(title);

  await signInAs(context, B);
  await page.goto("/#/calendar");
  const pending = page.getByRole("region", { name: "Invitations en attente" });
  await expect(pending.getByText(title)).toBeVisible();
  // Earlier runs leave their invitations in the image: work on this one's card.
  const card = pending.getByRole("listitem").filter({ hasText: title });
  await expect(card.getByText("De Olga")).toBeVisible();

  await card.getByRole("button", { name: "Peut-être" }).click();

  await expect(pending.getByText(title)).toHaveCount(0);
  // Read it back with the page's own session (the page signs in with a session of its own).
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
