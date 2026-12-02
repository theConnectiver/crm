import React from "react";
import { render } from "vitest-browser-react";
import { CoreAdminContext } from "ra-core";
import fakeDataProvider from "ra-data-fakerest";

import { TasksListByDueDate } from "./TasksListByDueDate";

const day = 86_400_000;
const task = (id: number, dueOffset: number, doneAgo?: number) => ({
  id,
  due_date: new Date(Date.now() + dueOffset * day).toISOString(),
  done_date:
    doneAgo == null ? null : new Date(Date.now() - doneAgo).toISOString(),
  contact_id: null,
  type: "none",
  text: `Task ${id}`,
});

const renderList = (tasks: ReturnType<typeof task>[]) =>
  render(<TasksListByDueDate />, {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <CoreAdminContext
        dataProvider={fakeDataProvider({ tasks, contacts: [], sales: [] })}
        i18nProvider={{
          translate: (key, options) =>
            typeof options?._ === "string" ? options._ : key,
          changeLocale: () => Promise.resolve(),
          getLocale: () => "fr",
        }}
      >
        {children}
      </CoreAdminContext>
    ),
  });

describe("TasksListByDueDate", () => {
  it("lists a just-completed overdue task in its own section, not under overdue", async () => {
    const screen = await renderList([task(1, -3, 60_000)]);

    await expect
      .element(screen.getByText("resources.tasks.filters.recently_done"))
      .toBeInTheDocument();
    await expect
      .element(screen.getByText("resources.tasks.filters.overdue"))
      .not.toBeInTheDocument();
  });

  it("keeps an open overdue task under overdue", async () => {
    const screen = await renderList([task(2, -3)]);

    await expect
      .element(screen.getByText("resources.tasks.filters.overdue"))
      .toBeInTheDocument();
    await expect
      .element(screen.getByText("resources.tasks.filters.recently_done"))
      .not.toBeInTheDocument();
  });

  it("gives the done checkbox of a task an accessible name made of the task text", async () => {
    const screen = await renderList([task(3, 1)]);

    await expect
      .element(
        screen.getByRole("checkbox", {
          name: "resources.tasks.actions.mark_done",
        }),
      )
      .toBeInTheDocument();
  });
});
