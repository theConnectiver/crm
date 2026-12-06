import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { MessageContent } from "./readerApi";
import type { MailEventApis } from "../../calendar/editor/useEventFromMail";
import { EventFromMail } from "./EventFromMail";

const message = {
  id: "m1",
  threadId: "t1",
  subject: "Point projet",
  from: [{ name: "Zoe", email: "zoe@example.test" }],
  to: [],
  cc: [],
  replyTo: [],
  receivedAt: "2026-12-05T08:00:00Z",
  document: "",
  text: "",
  remoteImages: 0,
  imagesShown: false,
  attachments: [],
} as MessageContent;

const open = async (
  width: number,
  candidates: { start: string; title: string; allDay: false }[] = [],
) => {
  const fake = {
    reader: {
      getContent: vi.fn(async () => message),
      getAppointments: vi.fn(async () => ({
        messageId: "m1",
        candidates,
        outcome: null,
      })),
      setOutcome: vi.fn(async () => {}),
      clearOutcome: vi.fn(async () => {}),
    },
    appointments: {
      create: vi.fn(async () => ({ uid: "u1@crm" }) as never),
      cancel: vi.fn(async () => ({}) as never),
    },
  };
  await page.viewport(width, 780);
  await render(
    <StoryWrapper>
      <EventFromMail
        accountId="acc"
        messageId="m1"
        apis={fake as unknown as MailEventApis}
      />
    </StoryWrapper>,
  );
  return fake;
};

const ICON = "Create an event from the mail";

describe("Event from the open mail", () => {
  it.each([360, 390, 430])("is a 44 px icon at %i px", async (width) => {
    await open(width);

    const box = page
      .getByRole("button", { name: ICON })
      .element()
      .getBoundingClientRect();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  });

  it("creates a one-hour future event titled by the subject and offers Undo", async () => {
    const fake = await open(390);

    await page.getByRole("button", { name: ICON }).click();

    await vi.waitFor(() =>
      expect(fake.appointments.create).toHaveBeenCalledTimes(1),
    );
    const [account, input] = fake.appointments.create.mock
      .calls[0] as unknown as [
      string,
      { title: string; start: string; end: string },
    ];
    expect(account).toBe("acc");
    expect(input.title).toBe("Point projet");
    expect(Date.parse(input.start)).toBeGreaterThan(Date.now());
    expect(Date.parse(input.end) - Date.parse(input.start)).toBe(3_600_000);
    await page.getByRole("button", { name: "Undo" }).click();
    await vi.waitFor(() =>
      expect(fake.appointments.cancel).toHaveBeenCalledWith("acc", "u1@crm"),
    );
  });

  it("takes the detected appointment whatever its day", async () => {
    const fake = await open(390, [
      { start: "2099-01-12T14:00:00+01:00", title: "Réunion", allDay: false },
    ]);

    await page.getByRole("button", { name: ICON }).click();

    await vi.waitFor(() =>
      expect(fake.appointments.create).toHaveBeenCalledWith(
        "acc",
        expect.objectContaining({
          title: "Réunion",
          start: "2099-01-12T13:00:00Z",
        }),
      ),
    );
  });
});
