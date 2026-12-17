import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { ResourceContextProvider } from "ra-core";

import { ContactList } from "./ContactList";
import { StoryWrapper, buildContact } from "@/test/StoryWrapper";

const manyContacts = Array.from({ length: 120 }, (_, i) =>
  buildContact({
    id: i + 1,
    first_name: `Person${String(i + 1).padStart(3, "0")}`,
    last_name: "Test",
    last_seen: new Date(Date.UTC(2025, 0, 1, 0, 0, 120 - i)).toISOString(),
  }),
);

describe("ContactList paging", () => {
  it("reaches contacts beyond the first 50 when the list holds 120", async () => {
    await page.viewport(1600, 900);
    const screen = await render(
      <StoryWrapper data={{ contacts: manyContacts }}>
        <ResourceContextProvider value="contacts">
          <ContactList />
        </ResourceContextProvider>
      </StoryWrapper>,
    );
    await expect
      .element(screen.getByText("Person001 Test", { exact: true }))
      .toBeInTheDocument();
    await expect.element(screen.getByText("1-25 of 120")).toBeInTheDocument();
    await screen.getByRole("link", { name: "5", exact: true }).click();
    await expect
      .element(screen.getByText("101-120 of 120"))
      .toBeInTheDocument();
    await expect
      .element(screen.getByText("Person120 Test", { exact: true }))
      .toBeInTheDocument();
  });
});
