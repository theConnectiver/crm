import { afterEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { useDataProvider, type DataProvider } from "ra-core";
import { toast } from "sonner";

import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import { TasksListContent } from "./TasksListContent";
import { TasksPage } from "./TasksPage";

/** Noon local time, `offset` calendar days from today: never on a day edge. */
const at = (offset: number) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  date.setHours(12, 0, 0, 0);
  return date.toISOString();
};
const inTwoDays = at(2);
const threeDaysAgo = at(-3);

// A factory: the fake provider mutates its data, so each render gets its own copy.
const makeData = () =>
  ({
    users: [
      { id: 1, email: "me@example.test", role: "user" },
      { id: 2, email: "bob@example.test", role: "user" },
    ],
    contacts: [
      buildContact({ id: 1, first_name: "Ada", last_name: "Lovelace" }),
    ],
    tasks: [
      {
        id: 1,
        contact_id: 1,
        text: "Call Ada back",
        type: "call",
        due_date: inTwoDays,
        owner_id: 1,
      },
      {
        id: 2,
        contact_id: 1,
        text: "Send the quote",
        type: "none",
        due_date: threeDaysAgo,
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
  }) as never;

// The identity id of the HTTP provider is the session e-mail.
const signedInAsMe = {
  getIdentity: async () => ({ id: "me@example.test", fullName: "Me" }),
};

const renderPage = (listener?: React.ReactNode) =>
  render(
    <StoryWrapper data={makeData()} authProvider={signedInAsMe}>
      <TasksPage />
      {listener}
    </StoryWrapper>,
  );

describe("TasksPage", () => {
  // sonner keeps toasts in a module-level store: a toast still leaving when the
  // test ends would reappear in the next render with its "Annuler" bound to the
  // previous test's data. Wait until the toasts are gone from the DOM.
  afterEach(async () => {
    toast.dismiss();
    await expect
      .poll(() => document.querySelectorAll("[data-sonner-toast]").length)
      .toBe(0);
  });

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

  it("shows the title, then the contact avatar link, the relative due date and the type icon", async () => {
    await page.viewport(1440, 900);
    const screen = await renderPage();

    await expect.element(screen.getByText("Call Ada back")).toBeVisible();
    await expect
      .element(screen.getByText(/^In 2 d, \d{2}:\d{2}$/))
      .toBeVisible();
    await expect
      .element(screen.getByRole("img", { name: "Call" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "(Re: Ada Lovelace)" }).first())
      .toHaveAttribute("href", "/contacts/1/show");
  });

  it("draws an overdue due date in the destructive colour", async () => {
    await page.viewport(1440, 900);
    const screen = await renderPage();

    await expect.element(screen.getByText("Overdue by 3 d")).toBeVisible();
    await expect
      .element(screen.getByText("Overdue by 3 d"))
      .toHaveClass("text-destructive");
    await expect
      .element(screen.getByText(/^In 2 d/))
      .not.toHaveClass("text-destructive");
  });

  it("keeps the check target and the contact link at least 44 px at 390 px", async () => {
    await page.viewport(390, 844);
    const screen = await renderPage();
    await expect.element(screen.getByText("Call Ada back")).toBeVisible();

    // The contact reference loads after the title: wait for the link first.
    const contactLink = screen
      .getByRole("link", { name: "(Re: Ada Lovelace)" })
      .first();
    await expect.element(contactLink).toBeVisible();

    const checkTarget = screen
      .getByRole("checkbox")
      .first()
      .element()
      .closest("label")!
      .getBoundingClientRect();
    const link = contactLink.element().getBoundingClientRect();

    expect(Math.round(checkTarget.width)).toBeGreaterThanOrEqual(44);
    expect(Math.round(checkTarget.height)).toBeGreaterThanOrEqual(44);
    expect(Math.round(link.width)).toBeGreaterThanOrEqual(44);
    expect(Math.round(link.height)).toBeGreaterThanOrEqual(44);
  });

  it("shows only my tasks by default and everyone's on request", async () => {
    await page.viewport(1440, 900);
    const screen = await renderPage();

    await expect.element(screen.getByText("Call Ada back")).toBeVisible();
    expect(screen.getByText("Bob's own task").query()).toBeNull();
    await expect
      .element(screen.getByRole("button", { name: "My tasks" }))
      .toHaveAttribute("aria-pressed", "true");

    await screen.getByRole("button", { name: "All tasks" }).click();
    await expect.element(screen.getByText("Bob's own task")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "All tasks" }))
      .toHaveAttribute("aria-pressed", "true");

    await screen.getByRole("button", { name: "My tasks" }).click();
    await expect
      .poll(() => screen.getByText("Bob's own task").query())
      .toBeNull();
  });

  it("offers Undo after completing a task and reopens it on Undo", async () => {
    await page.viewport(1440, 900);
    let dataProvider: DataProvider | null = null;
    const Listener = () => {
      dataProvider = useDataProvider();
      return null;
    };
    const screen = await renderPage(<Listener />);
    await expect.element(screen.getByText("Send the quote")).toBeVisible();
    const doneDate = async () =>
      (await dataProvider!.getOne("tasks", { id: 2 })).data.done_date;

    await screen
      .getByRole("checkbox", { name: 'Mark "Send the quote" as done' })
      .click();

    await expect.element(page.getByText("Task completed")).toBeVisible();
    await expect.poll(doneDate).toBeTruthy();

    await page.getByRole("button", { name: "Undo", exact: true }).click();

    await expect.poll(doneDate).toBeFalsy();
  });
});

describe("TasksListContent", () => {
  it("has no owner chips unless asked (the home page list keeps its look)", async () => {
    await page.viewport(1440, 900);
    const screen = await render(
      <StoryWrapper data={makeData()} authProvider={signedInAsMe}>
        <TasksListContent />
      </StoryWrapper>,
    );

    await expect.element(screen.getByText("Call Ada back")).toBeVisible();
    expect(screen.getByRole("button", { name: "My tasks" }).query()).toBeNull();
    await expect.element(screen.getByText("Bob's own task")).toBeVisible();
  });
});
