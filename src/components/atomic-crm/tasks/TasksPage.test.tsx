import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { useDataProvider, type DataProvider } from "ra-core";

import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import { TasksPage } from "./TasksPage";

const inTwoDays = new Date(Date.now() + 2 * 86_400_000).toISOString();
const lastWeek = new Date(Date.now() - 7 * 86_400_000).toISOString();

const data = {
  users: [
    { id: 1, email: "me@example.test", role: "user" },
    { id: 2, email: "bob@example.test", role: "user" },
  ],
  contacts: [buildContact({ id: 1, first_name: "Ada", last_name: "Lovelace" })],
  tasks: [
    {
      id: 1,
      contact_id: 1,
      text: "Call Ada back",
      type: "none",
      due_date: inTwoDays,
      owner_id: 1,
    },
    {
      id: 2,
      contact_id: 1,
      text: "Send the quote",
      type: "none",
      due_date: lastWeek,
      owner_id: 1,
    },
    {
      id: 3,
      contact_id: 1,
      text: "Bob's own task",
      type: "none",
      due_date: inTwoDays,
      owner_id: 2,
    },
  ],
} as never;

// The identity id of the HTTP provider is the session e-mail.
const signedInAsMe = {
  getIdentity: async () => ({ id: "me@example.test", fullName: "Me" }),
};

const renderPage = (listener?: React.ReactNode) =>
  render(
    <StoryWrapper data={data} authProvider={signedInAsMe}>
      <TasksPage />
      {listener}
    </StoryWrapper>,
  );

describe("TasksPage", () => {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
  ]) {
    it(`shows the task rows at ${width} px`, async () => {
      await page.viewport(width, height);
      const screen = await renderPage();

      await expect.element(screen.getByText("Call Ada back")).toBeVisible();
      await expect.element(screen.getByText("Send the quote")).toBeVisible();
      expect(screen.getByRole("checkbox").all()).toHaveLength(2);
      expect(
        document.documentElement.scrollWidth - window.innerWidth,
      ).toBeLessThanOrEqual(0);
    });
  }

  it("keeps a space between the due date and the contact link", async () => {
    await page.viewport(1440, 900);
    const screen = await renderPage();

    await expect.element(screen.getByText("Call Ada back")).toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "(Re: Ada Lovelace)" }).first())
      .toBeVisible();
    expect(document.body.textContent).toMatch(/\S \(Re: Ada Lovelace\)/);
  });

  it("shows only my tasks by default and everyone's on request", async () => {
    await page.viewport(1440, 900);
    const screen = await renderPage();

    await expect.element(screen.getByText("Call Ada back")).toBeVisible();
    expect(screen.getByText("Bob's own task").query()).toBeNull();

    await screen.getByRole("tab", { name: "All tasks" }).click();
    await expect.element(screen.getByText("Bob's own task")).toBeVisible();

    await screen.getByRole("tab", { name: "My tasks" }).click();
    await expect
      .poll(() => screen.getByText("Bob's own task").query())
      .toBeNull();
  });

  it("completes a task from its checkbox", async () => {
    await page.viewport(1440, 900);
    let dataProvider: DataProvider | null = null;
    const Listener = () => {
      dataProvider = useDataProvider();
      return null;
    };
    const screen = await renderPage(<Listener />);
    await expect.element(screen.getByText("Call Ada back")).toBeVisible();

    await screen.getByRole("checkbox").first().click();

    await expect
      .poll(async () => {
        const { data } = await dataProvider!.getOne("tasks", { id: 2 });
        return data.done_date;
      })
      .toBeTruthy();
  });
});
