import React from "react";
import { render } from "vitest-browser-react";
import { CoreAdminContext } from "ra-core";
import fakeDataProvider from "ra-data-fakerest";

import { testI18nProvider } from "../providers/commons/i18nProvider";
import { TasksListByDueDate } from "./TasksListByDueDate";

const task = (id: number) => ({
  id,
  due_date: new Date(Date.now() + 86_400_000 * 20).toISOString(),
  done_date: null,
  contact_id: 1,
  type: "none",
  text: `Task ${id}`,
});

// The server holds 1500 tasks; one page of two comes back.
const renderList = (props: { filterByContact?: number }) => {
  const base = fakeDataProvider({
    tasks: [task(1), task(2)],
    contacts: [],
    sales: [],
  });
  const dataProvider = {
    ...base,
    getList: async (r: string, p: Parameters<typeof base.getList>[1]) => ({
      ...(await base.getList(r, p)),
      total: 1500,
    }),
  };
  return render(<TasksListByDueDate {...props} />, {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <CoreAdminContext
        dataProvider={dataProvider}
        i18nProvider={testI18nProvider}
      >
        {children}
      </CoreAdminContext>
    ),
  });
};

describe("TasksListByDueDate server total", () => {
  it("tells that 1500 tasks exist when only two are loaded", async () => {
    const screen = await renderList({});

    await expect
      .element(screen.getByText("Showing 2 of 1500"))
      .toBeInTheDocument();
  });

  it("links a contact's truncated list to the full task list", async () => {
    const screen = await renderList({ filterByContact: 1 });

    await expect
      .element(screen.getByRole("link", { name: "View all" }))
      .toHaveAttribute("href", "#/tasks");
  });
});
