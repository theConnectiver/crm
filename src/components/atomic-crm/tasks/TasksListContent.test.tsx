import React from "react";
import { render } from "vitest-browser-react";
import { CoreAdminContext, type I18nProvider } from "ra-core";
import fakeDataProvider from "ra-data-fakerest";

import { TasksListContent } from "./TasksListContent";

const echo: I18nProvider = {
  translate: (key: string) => key,
  changeLocale: () => Promise.resolve(),
  getLocale: () => "fr",
};

describe("TasksListContent", () => {
  it("shows the designed empty state when there is no task", async () => {
    const screen = await render(<TasksListContent />, {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <CoreAdminContext
          dataProvider={fakeDataProvider({
            tasks: [],
            contacts: [],
            sales: [],
          })}
          i18nProvider={echo}
        >
          {children}
        </CoreAdminContext>
      ),
    });
    await expect
      .element(screen.getByText("resources.tasks.empty_list_hint"))
      .toBeInTheDocument();
  });
});
