import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { StoryWrapper } from "@/test/StoryWrapper";
import { NoteMailOrigin } from "./NoteMailOrigin";

const accounts = {
  listAccounts: async () => [{ accountId: "acc-a", email: "a@example.test" }],
};
const identity = { getIdentity: async () => ({ id: "a@example.test" }) };
const ownLink = {
  forEntity: async () => [
    {
      id: 1,
      account_id: "acc-a",
      message_id: "m1",
      thread_id: null,
      entity_type: "note" as const,
      entity_id: 3,
      created_at: "",
    },
  ],
};

describe("Mail origin of a note", () => {
  it.each([360, 390, 430])(
    "shows a 44 px link to the message for the mailbox owner at %i px",
    async (width) => {
      await page.viewport(width, 740);
      await render(
        <StoryWrapper authProvider={identity}>
          <NoteMailOrigin noteId={3} api={accounts as never} links={ownLink} />
        </StoryWrapper>,
      );

      // The mark is a line of the note text; the icon adds no second one.
      await expect
        .element(page.getByText("From a mail"))
        .not.toBeInTheDocument();
      const open = page.getByRole("link", { name: "Open the mail" });
      await expect.element(open).toHaveAttribute("href", "/mail?message=m1");
      expect(
        open.element().getBoundingClientRect().width,
      ).toBeGreaterThanOrEqual(44);
    },
  );

  it("shows no open icon to a user the server holds no link for", async () => {
    await page.viewport(360, 740);
    await render(
      <StoryWrapper authProvider={identity}>
        <NoteMailOrigin
          noteId={3}
          api={accounts as never}
          links={{ forEntity: async () => [] }}
        />
        <p>after</p>
      </StoryWrapper>,
    );

    await expect.element(page.getByText("after")).toBeVisible();
    await expect
      .element(page.getByRole("link", { name: "Open the mail" }))
      .not.toBeInTheDocument();
  });
});
