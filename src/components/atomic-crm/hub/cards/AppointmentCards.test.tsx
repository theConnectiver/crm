import { render } from "vitest-browser-react";
import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import type { InvitationCardApi } from "../../mail/reader/cards/invitationApi";
import type { ReaderApi } from "../../mail/reader/readerApi";
import type { TimelineItem } from "../timeline/timelineApi";
import { AppointmentCard } from "./AppointmentCards";
import { InvitationCard } from "./InvitationCard";

vi.mock("../../mail/mailbox-switch/useMailAccounts", () => ({
  useMailAccounts: () => ({
    accounts: [{ accountId: "acc1", email: "me@example.test" }],
    isPending: false,
  }),
  ownAccountId: () => "acc1",
}));

const reader = {} as ReaderApi;
const DAY = 24 * 3600 * 1000;

const eventItem = (extra: Record<string, unknown>): TimelineItem => ({
  id: "ev1",
  kind: "event",
  ts: Date.now() + 2 * DAY,
  end: Date.now() + 2 * DAY + 3600_000,
  mine: true,
  title: "Lunch with Ada",
  status: "confirmed",
  ownerEmail: "me@example.test",
  ...extra,
});

const renderCard = (item: TimelineItem) =>
  render(
    <StoryWrapper data={{ contacts: [buildContact({ id: 1 })] } as never}>
      <AppointmentCard item={item} contactName="Ada" reader={reader} />
    </StoryWrapper>,
  );

describe("the appointment card of the hub timeline", () => {
  it("shows the title, the date and a confirmed state with a link to the Agenda", async () => {
    const screen = await renderCard(eventItem({}));

    await expect
      .element(
        screen.getByRole("region", { name: /^Appointment: Lunch with Ada, / }),
      )
      .toBeVisible();
    await expect.element(screen.getByText("Confirmed")).toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Open in the calendar" }))
      .toHaveAttribute(
        "href",
        expect.stringMatching(/^\/calendar\?date=\d{4}-\d{2}-\d{2}&event=ev1$/),
      );
  });

  it("shows a tentative appointment as tentative", async () => {
    const screen = await renderCard(eventItem({ status: "tentative" }));

    await expect.element(screen.getByText("Tentative")).toBeVisible();
  });

  it("shows an appointment that ended as past", async () => {
    const screen = await renderCard(
      eventItem({
        ts: Date.now() - 3 * DAY,
        end: Date.now() - 3 * DAY + 3600_000,
      }),
    );

    await expect.element(screen.getByText("Past")).toBeVisible();
  });

  it("shows another user's appointment with its date and owner only", async () => {
    const screen = await renderCard(
      eventItem({
        id: "opaque",
        mine: false,
        title: null,
        status: null,
        ownerEmail: "boss@example.test",
      }),
    );

    await expect
      .element(screen.getByText("Appointment of boss@example.test"))
      .toBeVisible();
    expect(screen.container.querySelector("a")).toBeNull();
    expect(screen.container.textContent).not.toMatch(
      /Confirmed|Tentative|Past/,
    );
  });
});

describe("the appointment card when the owner e-mail is masked", () => {
  it("names a neutral owner instead of an empty one", async () => {
    const screen = await renderCard(
      eventItem({
        id: "opaque",
        mine: false,
        title: null,
        status: null,
        ownerEmail: null,
      }),
    );

    await expect
      .element(screen.getByText("Appointment of Another user"))
      .toBeVisible();
  });
});

const invitation = {
  method: "REQUEST",
  uid: "u1",
  allDay: false,
  start: {
    utc: "2030-03-05T13:00:00.000Z",
    local: "2030-03-05T14:00:00",
    zone: "Europe/Paris",
  },
  summary: "Project review",
  location: null,
  organizer: { email: "ada@example.test", name: "Ada" },
  verified: true,
  localCopy: { state: "present", eventId: "evt-9" },
};

const invitationItem = (action: string): TimelineItem => ({
  id: "m1",
  kind: "invitation",
  ts: Date.now(),
  action,
  eventId: "u1",
});

const renderInvitation = (action: string, api: Partial<InvitationCardApi>) =>
  render(
    <StoryWrapper data={{ contacts: [buildContact({ id: 1 })] } as never}>
      <InvitationCard
        item={invitationItem(action)}
        contactName="Ada"
        reader={reader}
        api={{ get: async () => invitation, ...api } as InvitationCardApi}
      />
    </StoryWrapper>,
  );

describe("the invitation card of the hub timeline", () => {
  it("offers Accept, Maybe and Decline for an invitation not yet answered, and sends the choice", async () => {
    const answer = vi.fn(async () => ({
      eventId: "evt-9",
      created: true,
      previousStatus: null,
      status: "accepted" as const,
      replied: true,
    }));
    const screen = await renderInvitation("skipped", { answer });

    await expect.element(screen.getByText("Project review")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Maybe" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Decline" }))
      .toBeVisible();
    await screen.getByRole("button", { name: "Accept" }).click();

    await expect
      .poll(() => answer.mock.calls)
      .toEqual([["acc1", "m1", "accepted"]]);
  });

  it("says the appointment was added and removes it only after the undo window", async () => {
    const removeEvent = vi.fn(async () => undefined);
    const screen = await renderInvitation("inserted", { removeEvent });

    await expect.element(screen.getByText("Appointment added")).toBeVisible();
    expect(screen.container.querySelectorAll("button")).toHaveLength(1);
    await screen.getByRole("button", { name: "Undo" }).click();

    await expect
      .element(screen.getByRole("region", { name: /^Appointment added: / }))
      .not.toBeInTheDocument();
    expect(removeEvent).not.toHaveBeenCalled();
  });
});
