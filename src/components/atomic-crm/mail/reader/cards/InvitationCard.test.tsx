import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import { InvitationCard } from "./InvitationCard";
import type { InvitationCardApi, MailInvitation } from "./invitationApi";

const invitation = (over: Partial<MailInvitation> = {}): MailInvitation => ({
  method: "REQUEST",
  uid: "u1",
  allDay: false,
  start: {
    utc: "2026-12-10T14:00:00Z",
    local: "2026-12-10T15:00:00",
    zone: "Europe/Paris",
  },
  summary: "Quarterly review",
  location: "Room 4",
  organizer: { email: "alice@example.com", name: "Alice" },
  verified: true,
  localCopy: { state: "none", eventId: null },
  ...over,
});

const apiOf = (
  inv: MailInvitation | null,
  result: {
    created: boolean;
    previousStatus: string | null;
    replied: boolean;
  } = { created: true, previousStatus: null, replied: true },
) => {
  const answer = vi.fn(async (_a: string, _m: string, status) => ({
    eventId: "ev1",
    ...result,
    status,
  }));
  const removeEvent = vi.fn(async () => {});
  const api: InvitationCardApi = {
    get: async () => inv,
    answer: answer as never,
    removeEvent,
  };
  return { api, answer, removeEvent };
};

const open = async (
  inv: MailInvitation | null,
  width = 360,
  result?: Parameters<typeof apiOf>[1],
) => {
  const fake = apiOf(inv, result);
  await page.viewport(width, 740);
  await render(
    <StoryWrapper data={{ contacts: [] }}>
      <InvitationCard accountId="acc" messageId="m1" api={fake.api} />
    </StoryWrapper>,
  );
  return fake;
};

describe("Invitation card", () => {
  it("shows the invitation with three icons of 44 px", async () => {
    await open(invitation());

    await expect.element(page.getByText("Quarterly review")).toBeVisible();
    for (const name of ["Accept", "Maybe", "Decline"]) {
      const icon = page.getByRole("button", { name });
      await expect.element(icon).toBeVisible();
      expect(
        icon.element().getBoundingClientRect().width,
      ).toBeGreaterThanOrEqual(44);
    }
    expect(
      page.getByText("Unverified sender", { exact: false }).elements(),
    ).toHaveLength(0);
  });

  it("sends the answer, then lets a second tap change it", async () => {
    const { answer } = await open(invitation());

    await page.getByRole("button", { name: "Accept" }).click();
    await expect
      .element(page.getByText("Answer sent to the organizer"))
      .toBeVisible();
    await page.getByRole("button", { name: "Maybe" }).click();

    await expect
      .poll(() => answer.mock.calls.map((c) => c[2]))
      .toEqual(["accepted", "tentative"]);
  });

  it("declines then removes the event when Undo follows a sent REPLY", async () => {
    const { answer, removeEvent } = await open(invitation());
    await page.getByRole("button", { name: "Accept" }).click();
    await expect
      .element(page.getByText("Answer sent to the organizer"))
      .toBeVisible();

    await page.getByRole("button", { name: "Undo" }).click();

    await expect.poll(() => removeEvent.mock.calls).toEqual([["acc", "ev1"]]);
    expect(answer.mock.calls.map((c) => c[2])).toEqual([
      "accepted",
      "declined",
    ]);
  });

  it("does not claim the answer was sent when no REPLY was sent", async () => {
    await open(invitation({ verified: false }), 360, {
      created: true,
      previousStatus: null,
      replied: false,
    });
    await page.getByRole("button", { name: "Accept" }).click();
    await expect
      .element(page.getByText("Reply not sent: sender not verified"))
      .toBeVisible();

    expect(
      page.getByText("Answer sent to the organizer").elements(),
    ).toHaveLength(0);
    await expect
      .element(page.getByRole("button", { name: "Undo" }))
      .toBeVisible();
  });

  it("only removes the event on Undo when no REPLY was sent, and says so", async () => {
    const { answer, removeEvent } = await open(
      invitation({ verified: false }),
      360,
      { created: true, previousStatus: null, replied: false },
    );
    await page.getByRole("button", { name: "Accept" }).click();
    await expect
      .element(page.getByText("Reply not sent: sender not verified"))
      .toBeVisible();

    await page.getByRole("button", { name: "Undo" }).click();

    await expect.poll(() => removeEvent.mock.calls).toEqual([["acc", "ev1"]]);
    expect(answer.mock.calls.map((c) => c[2])).toEqual(["accepted"]);
  });

  it("warns about an unverified sender and still leaves the choice to the user", async () => {
    const { answer } = await open(invitation({ verified: false }));

    await expect
      .element(page.getByText("Unverified sender", { exact: false }))
      .toBeVisible();
    expect(answer).not.toHaveBeenCalled();
  });

  it("shows nothing for a mail without invitation or for a cancellation", async () => {
    await open(invitation({ method: "CANCEL" }));
    await new Promise((r) => setTimeout(r, 200));
    expect(
      page.getByRole("region", { name: "Invitation" }).elements(),
    ).toHaveLength(0);
  });
});
