import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { MailInvitation } from "./invitationApi";
import { AppointmentSuggestionCard } from "./AppointmentSuggestionCard";
import type { AppointmentSuggestions, MessageContent } from "../readerApi";

const message = {
  id: "m1",
  threadId: "t1",
  subject: "Point projet",
  from: [{ name: "Zoe", email: "zoe@example.test" }],
  to: [{ name: null, email: "a@example.test" }],
  cc: [],
  replyTo: [],
  receivedAt: "2099-01-05T08:00:00Z",
  document: "",
  text: "",
  remoteImages: 0,
  imagesShown: false,
  attachments: [],
} as MessageContent;

const withCandidate: AppointmentSuggestions = {
  messageId: "m1",
  outcome: null,
  candidates: [
    {
      start: "2099-01-12T14:00:00+01:00",
      allDay: false,
      title: "Meeting",
      place: "the office",
    },
  ],
};

const open = async (
  suggestions: AppointmentSuggestions = withCandidate,
  {
    width = 360,
    invitation = null,
  }: { width?: number; invitation?: MailInvitation | null } = {},
) => {
  const readerApi = {
    getContent: vi.fn(async () => message),
    getAppointments: vi.fn(async () => suggestions),
    setOutcome: vi.fn(async () => {}),
    clearOutcome: vi.fn(async () => {}),
  };
  const appointmentsApi = {
    create: vi.fn(async () => ({ uid: "u1@crm" }) as never),
    cancel: vi.fn(async () => ({}) as never),
  };
  const invitationApi = { get: vi.fn(async () => invitation) };
  await page.viewport(width, 740);
  await render(
    <StoryWrapper data={{ contacts: [] }}>
      <AppointmentSuggestionCard
        accountId="acc"
        messageId="m1"
        readerApi={readerApi}
        appointmentsApi={appointmentsApi}
        invitationApi={invitationApi}
      />
    </StoryWrapper>,
  );
  return { readerApi, appointmentsApi, invitationApi };
};

const card = () => page.getByRole("region", { name: "Detected appointment" });

describe("Appointment suggestion card", () => {
  it.each([360, 390, 430])(
    "shows title, time, place and participants with two 44 px icons at %i px",
    async (width) => {
      await open(withCandidate, { width });

      await expect.element(page.getByText("Meeting")).toBeVisible();
      await expect.element(page.getByText(/2:00\s?PM/)).toBeVisible();
      await expect.element(page.getByText("Where: the office")).toBeVisible();
      await expect
        .element(page.getByText("With: Zoe, a@example.test"))
        .toBeVisible();
      for (const name of ["Add to the calendar", "Dismiss this suggestion"]) {
        const icon = page.getByRole("button", { name });
        await expect.element(icon).toBeVisible();
        const box = icon.element().getBoundingClientRect();
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
    },
  );

  it("creates the prefilled event on one tap, records it and offers Undo", async () => {
    const { appointmentsApi, readerApi } = await open();

    await page.getByRole("button", { name: "Add to the calendar" }).click();

    await expect
      .element(
        page.getByText("Appointment added to the calendar", { exact: true }),
      )
      .toBeVisible();
    expect(appointmentsApi.create).toHaveBeenCalledWith("acc", {
      title: "Meeting",
      start: "2099-01-12T13:00:00Z",
      end: "2099-01-12T14:00:00Z",
      location: "the office",
      participants: [
        { email: "zoe@example.test", name: "Zoe" },
        { email: "a@example.test", name: null },
      ],
    });
    await expect
      .poll(() => readerApi.setOutcome.mock.calls)
      .toEqual([["acc", "m1", { action: "inserted", eventId: "u1@crm" }]]);
    await expect
      .element(page.getByText("Added to the calendar", { exact: true }))
      .toBeVisible();
    expect(
      page.getByRole("button", { name: "Add to the calendar" }).elements(),
    ).toHaveLength(0);
  });

  it("cancels the event and shows the card again when Undo is tapped", async () => {
    const { appointmentsApi, readerApi } = await open();
    await page.getByRole("button", { name: "Add to the calendar" }).click();
    await expect
      .element(page.getByRole("button", { name: "Undo" }))
      .toBeVisible();

    await page.getByRole("button", { name: "Undo" }).click();

    await expect
      .poll(() => appointmentsApi.cancel.mock.calls)
      .toEqual([["acc", "u1@crm"]]);
    await expect
      .poll(() => readerApi.clearOutcome.mock.calls)
      .toEqual([["acc", "m1"]]);
    await expect
      .element(page.getByRole("button", { name: "Add to the calendar" }))
      .toBeVisible();
  });

  it("dismisses the suggestion for this message without creating anything", async () => {
    const { appointmentsApi, readerApi } = await open();

    await page.getByRole("button", { name: "Dismiss this suggestion" }).click();

    await expect
      .poll(() => readerApi.setOutcome.mock.calls)
      .toEqual([["acc", "m1", { action: "dismissed" }]]);
    await expect.poll(() => card().elements()).toHaveLength(0);
    expect(appointmentsApi.create).not.toHaveBeenCalled();
  });

  it("shows nothing for a mail without intent, a handled suggestion or an invitation", async () => {
    const none = await open({ messageId: "m1", outcome: null, candidates: [] });
    await expect.poll(() => none.invitationApi.get.mock.calls.length).toBe(1);
    expect(card().elements()).toHaveLength(0);
  });

  it("shows nothing once the suggestion was dismissed earlier", async () => {
    const handled = await open({
      messageId: "m1",
      outcome: "dismissed",
      candidates: [],
    });
    await expect
      .poll(() => handled.readerApi.getAppointments.mock.calls.length)
      .toBe(1);
    expect(card().elements()).toHaveLength(0);
  });

  it("leaves the answer to the invitation card when the mail carries an invitation", async () => {
    const invitation = {
      method: "REQUEST",
      uid: "u",
      allDay: false,
      start: {
        utc: "2099-01-12T13:00:00Z",
        local: "2099-01-12T14:00:00",
        zone: "Europe/Paris",
      },
      summary: "Review",
      location: null,
      organizer: null,
      verified: true,
      localCopy: { state: "none", eventId: null },
    } as MailInvitation;
    const mounted = await open(withCandidate, { invitation });
    await expect
      .poll(() => mounted.invitationApi.get.mock.calls.length)
      .toBe(1);
    expect(card().elements()).toHaveLength(0);
  });
});
