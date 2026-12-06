import { toast } from "sonner";
import { HttpError } from "ra-core";
import { render } from "vitest-browser-react";
import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import type { AppointmentsApi } from "../../calendar/editor/appointmentsApi";
import type { ReaderApi } from "../../mail/reader/readerApi";
import type { TimelineItem } from "../timeline/timelineApi";
import type { DetectedApi } from "./detectedApi";
import { DetectedCard } from "./DetectedCard";

vi.mock("../../mail/mailbox-switch/useMailAccounts", () => ({
  useMailAccounts: () => ({
    accounts: [{ accountId: "acc1", email: "me@example.test" }],
    isPending: false,
  }),
  ownAccountId: () => "acc1",
}));

// 2030-03-05 14:00 in Paris (winter time, UTC+1).
const START = Date.UTC(2030, 2, 5, 13, 0);

const item = (extra: Record<string, unknown>): TimelineItem => ({
  id: "m1",
  kind: "detected",
  ts: Date.now(),
  action: "inserted",
  logId: 7,
  subject: "Re: Point budget",
  start: START,
  ...extra,
});

const candidate = {
  start: "2030-03-05T14:00:00+01:00",
  end: "2030-03-05T15:00:00+01:00",
  allDay: false as const,
  title: "Point budget",
  sourceSpan: { start: 0, end: 9, text: "rdv mardi" },
};

type Deps = {
  api?: Partial<DetectedApi>;
  reader?: Partial<ReaderApi>;
  appointmentsApi?: Partial<AppointmentsApi>;
};

const renderCard = (timelineItem: TimelineItem, deps: Deps = {}) =>
  render(
    <StoryWrapper data={{ contacts: [buildContact({ id: 1 })] } as never}>
      <DetectedCard
        item={timelineItem}
        contactName="Ada"
        reader={(deps.reader ?? {}) as ReaderApi}
        api={{ undo: async () => undefined, ...deps.api } as DetectedApi}
        appointmentsApi={
          {
            create: async () => ({ uid: "ap1" }),
            ...deps.appointmentsApi,
          } as never
        }
      />
    </StoryWrapper>,
  );

describe("the card of an appointment the intake found, added automatically", () => {
  const regionName = /^Appointment added automatically: Point budget, /;

  it("names the state, shows the subject without Re: and offers a single Undo icon", async () => {
    const screen = await renderCard(item({}));

    await expect
      .element(screen.getByRole("region", { name: regionName }))
      .toBeVisible();
    await expect.element(screen.getByText("Added automatically")).toBeVisible();
    expect(screen.container.querySelectorAll("button")).toHaveLength(1);
    await expect
      .element(screen.getByRole("button", { name: "Undo" }))
      .toBeVisible();
    expect(screen.container.textContent).toContain("2:00");
  });

  it("hides the card on the Undo click and removes nothing while the notice is open", async () => {
    const undo = vi.fn(async () => undefined);
    const screen = await renderCard(item({}), { api: { undo } });

    await screen.getByRole("button", { name: "Undo" }).click();

    await expect
      .element(screen.getByRole("region", { name: regionName }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByText("Appointment removed from the calendar"))
      .toBeVisible();
    expect(undo).not.toHaveBeenCalled();
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("brings the card back with no call when the Undo action of the notice is tapped", async () => {
    const undo = vi.fn(async () => undefined);
    const screen = await renderCard(item({}), { api: { undo } });
    await screen.getByRole("button", { name: "Undo" }).click();
    await expect
      .element(screen.getByText("Appointment removed from the calendar"))
      .toBeVisible();

    await screen.getByRole("button", { name: "Undo" }).click();

    await expect
      .element(screen.getByRole("region", { name: regionName }))
      .toBeVisible();
    expect(undo).not.toHaveBeenCalled();
  });

  it("removes the event once the notice closes, and the card stays hidden", async () => {
    const undo = vi.fn(async () => undefined);
    const screen = await renderCard(item({}), { api: { undo } });
    await screen.getByRole("button", { name: "Undo" }).click();
    await expect
      .element(screen.getByText("Appointment removed from the calendar"))
      .toBeVisible();

    toast.dismiss();

    await expect.poll(() => undo.mock.calls).toEqual([[7]]);
    await expect
      .element(screen.getByRole("region", { name: regionName }))
      .not.toBeInTheDocument();
  });

  it("brings the card back, without icon, when the server reports the event was changed since", async () => {
    const undo = vi.fn(async () => {
      throw new HttpError("The appointment was changed since.", 409);
    });
    const screen = await renderCard(item({}), { api: { undo } });
    await screen.getByRole("button", { name: "Undo" }).click();
    await expect
      .element(screen.getByText("Appointment removed from the calendar"))
      .toBeVisible();

    toast.dismiss();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent(
        "This appointment was changed since it was added: it stays in your calendar.",
      );
    expect(
      screen
        .getByRole("region", { name: regionName })
        .element()
        .querySelectorAll("button"),
    ).toHaveLength(0);
  });

  it("brings the card back with its Undo icon and an error when the removal fails otherwise", async () => {
    const undo = vi.fn(async () => {
      throw new Error("down");
    });
    const screen = await renderCard(item({}), { api: { undo } });
    await screen.getByRole("button", { name: "Undo" }).click();
    await expect
      .element(screen.getByText("Appointment removed from the calendar"))
      .toBeVisible();

    toast.dismiss();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("The action failed. Try again.");
    await expect
      .element(screen.getByRole("button", { name: "Undo" }))
      .toBeEnabled();
  });

  it("shows no icon once the event is kept (no undo token)", async () => {
    const screen = await renderCard(item({ logId: null }));

    await expect.element(screen.getByText("Added automatically")).toBeVisible();
    expect(screen.container.querySelectorAll("button")).toHaveLength(0);
  });
});

describe("the card of an appointment the intake only suggested", () => {
  const suggested = item({ action: "suggested", logId: null });
  const regionName = /^Appointment detected: Point budget, /;

  it("offers Add to calendar and Dismiss, and nothing else", async () => {
    const screen = await renderCard(suggested);

    await expect
      .element(screen.getByRole("region", { name: regionName }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Add to calendar" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Dismiss" }))
      .toBeVisible();
    expect(screen.container.querySelectorAll("button")).toHaveLength(2);
  });

  it("adds the appointment prefilled from the mail on the tap, records it and says so", async () => {
    const getAppointments = vi.fn(async () => ({
      messageId: "m1",
      candidates: [candidate],
      outcome: null,
    }));
    const getContent = vi.fn(async () => ({
      subject: "Re: Point budget",
      from: [{ name: "Alice", email: "alice@example.com" }],
      to: [],
      cc: [],
    }));
    const setOutcome = vi.fn(async () => undefined);
    const create = vi.fn(async () => ({ uid: "ap1" }));
    const screen = await renderCard(suggested, {
      reader: { getAppointments, getContent, setOutcome } as never,
      appointmentsApi: { create } as never,
    });
    expect(create).not.toHaveBeenCalled();

    await screen.getByRole("button", { name: "Add to calendar" }).click();

    await expect
      .element(screen.getByText("Appointment added to your calendar."))
      .toBeVisible();
    expect(create).toHaveBeenCalledWith(
      "acc1",
      expect.objectContaining({
        title: "Point budget",
        start: "2030-03-05T13:00:00Z",
        end: "2030-03-05T14:00:00Z",
        participants: [{ email: "alice@example.com", name: "Alice" }],
      }),
    );
    expect(setOutcome).toHaveBeenCalledWith("acc1", "m1", {
      action: "inserted",
      eventId: "ap1",
    });
    expect(screen.container.querySelectorAll("button")).toHaveLength(0);
  });

  it("shows an error and creates nothing when the message has no appointment left", async () => {
    const create = vi.fn(async () => ({ uid: "ap1" }));
    const screen = await renderCard(suggested, {
      reader: {
        getAppointments: async () => ({
          messageId: "m1",
          candidates: [],
          outcome: "dismissed",
        }),
      } as never,
      appointmentsApi: { create } as never,
    });

    await screen.getByRole("button", { name: "Add to calendar" }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("The action failed. Try again.");
    expect(create).not.toHaveBeenCalled();
  });

  it("hides the card on Dismiss and records nothing while the notice is open", async () => {
    const setOutcome = vi.fn(async () => undefined);
    const screen = await renderCard(suggested, {
      reader: { setOutcome } as never,
    });

    await screen.getByRole("button", { name: "Dismiss" }).click();

    await expect
      .element(screen.getByRole("region", { name: regionName }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByText("Suggestion dismissed"))
      .toBeVisible();
    expect(setOutcome).not.toHaveBeenCalled();
  });

  it("brings the suggestion back with no call when the Undo action of the notice is tapped", async () => {
    const setOutcome = vi.fn(async () => undefined);
    const screen = await renderCard(suggested, {
      reader: { setOutcome } as never,
    });
    await screen.getByRole("button", { name: "Dismiss" }).click();
    await expect
      .element(screen.getByText("Suggestion dismissed"))
      .toBeVisible();

    await screen.getByRole("button", { name: "Undo" }).click();

    await expect
      .element(screen.getByRole("region", { name: regionName }))
      .toBeVisible();
    expect(setOutcome).not.toHaveBeenCalled();
  });

  it("records the dismissal once the notice closes", async () => {
    const setOutcome = vi.fn(async () => undefined);
    const screen = await renderCard(suggested, {
      reader: { setOutcome } as never,
    });
    await screen.getByRole("button", { name: "Dismiss" }).click();
    await expect
      .element(screen.getByText("Suggestion dismissed"))
      .toBeVisible();

    toast.dismiss();

    await expect
      .poll(() => setOutcome.mock.calls)
      .toEqual([["acc1", "m1", { action: "dismissed" }]]);
    await expect
      .element(screen.getByRole("region", { name: regionName }))
      .not.toBeInTheDocument();
  });
});

describe("the detected card and other kinds", () => {
  it("draws nothing for an item of another kind", async () => {
    const screen = await renderCard(item({ kind: "event" }));

    expect(screen.container.querySelector("section")).toBeNull();
  });
});
