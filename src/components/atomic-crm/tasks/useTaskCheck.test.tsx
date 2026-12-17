import { afterEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { toast } from "sonner";

import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import { TasksPage } from "./TasksPage";

const makeData = () =>
  ({
    users: [{ id: 1, email: "me@example.test", role: "user" }],
    contacts: [
      buildContact({ id: 1, first_name: "Ada", last_name: "Lovelace" }),
    ],
    tasks: [
      {
        id: 1,
        contact_id: 1,
        text: "Send the quote",
        type: "none",
        due_date: new Date().toISOString(),
        owner_id: 1,
      },
    ],
  }) as never;

const signedInAsMe = {
  getIdentity: async () => ({ id: "me@example.test", fullName: "Me" }),
};

const renderWith = (update: () => Promise<never>) =>
  render(
    <StoryWrapper
      data={makeData()}
      authProvider={signedInAsMe}
      dataProvider={{ update }}
    >
      <TasksPage />
    </StoryWrapper>,
  );

const checkbox = { name: 'Mark "Send the quote" as done' };

describe("useTaskCheck optimistic update", () => {
  afterEach(async () => {
    toast.dismiss();
    await expect
      .poll(() => document.querySelectorAll("[data-sonner-toast]").length)
      .toBe(0);
  });

  it("completes the task in the UI while the server has not answered", async () => {
    await page.viewport(1440, 900);
    const screen = await renderWith(() => new Promise(() => {}));

    await screen.getByRole("checkbox", checkbox).click();

    await expect.element(page.getByText("Task completed")).toBeVisible();
  });

  it("reverts the task and shows an error when the server rejects", async () => {
    await page.viewport(1440, 900);
    const screen = await renderWith(() => Promise.reject(new Error("boom")));

    await screen.getByRole("checkbox", checkbox).click();

    await expect
      .element(
        page.getByText("The task could not be updated. Change reverted."),
      )
      .toBeVisible();
    await expect.element(screen.getByRole("checkbox", checkbox)).toBeVisible();
  });
});
