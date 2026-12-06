import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { InvitationAnswer } from "./invitationsApi";
import { PendingInvitations } from "./PendingInvitations";
import type { PendingInvitation } from "./pendingInvitations";

const planning: PendingInvitation = {
  eventId: "inv1",
  title: "Planning",
  startMs: Date.UTC(2026, 11, 10, 9, 0),
  from: "Boss",
};
const retro: PendingInvitation = {
  eventId: "inv2",
  title: "Retro",
  startMs: Date.UTC(2026, 11, 11, 9, 0),
  from: "Boss",
};

const renderPanel = (
  invitations: PendingInvitation[],
  handlers: {
    onAnswer?: (eventId: string, status: InvitationAnswer) => Promise<void>;
    onOpen?: (eventId: string) => void;
  } = {},
) =>
  render(
    <StoryWrapper>
      <PendingInvitations
        invitations={invitations}
        locale="en"
        zone="UTC"
        onAnswer={handlers.onAnswer ?? (async () => {})}
        onOpen={handlers.onOpen ?? (() => {})}
      />
    </StoryWrapper>,
  );

describe("PendingInvitations", () => {
  it("shows how many invitations are waiting", async () => {
    await renderPanel([planning, retro]);

    await expect
      .element(page.getByText("2 pending invitations"))
      .toBeInTheDocument();
  });

  it("shows no count when nothing is waiting", async () => {
    await renderPanel([]);

    await expect
      .element(page.getByText("No pending invitation."))
      .toBeVisible();
    await expect
      .element(page.getByText(/\d+ pending invitations?/))
      .not.toBeInTheDocument();
  });

  it("answers with one tap on the matching icon", async () => {
    const answered: [string, InvitationAnswer][] = [];
    await renderPanel([planning], {
      onAnswer: async (eventId, status) => {
        answered.push([eventId, status]);
      },
    });

    await page.getByRole("button", { name: "Maybe" }).click();

    expect(answered).toEqual([["inv1", "tentative"]]);
  });

  it("says the answer was not saved and keeps the invitation when the answer fails", async () => {
    await renderPanel([planning], {
      onAnswer: async () => {
        throw new Error("down");
      },
    });

    await page.getByRole("button", { name: "Decline" }).click();

    await expect
      .element(page.getByText("Your answer could not be saved."))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "View invitation: Planning" }))
      .toBeVisible();
  });

  it("opens the event when the title is tapped", async () => {
    const opened: string[] = [];
    await renderPanel([planning, retro], {
      onOpen: (eventId) => opened.push(eventId),
    });

    await page.getByRole("button", { name: "View invitation: Retro" }).click();

    expect(opened).toEqual(["inv2"]);
  });
});
