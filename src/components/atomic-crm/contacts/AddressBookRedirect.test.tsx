import { render } from "vitest-browser-react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

import { AddressBookRedirect } from "./AddressBookRedirect";

const Where = () => {
  const { pathname, search } = useLocation();
  return <p>{`at ${pathname}${search}`}</p>;
};

describe("AddressBookRedirect", () => {
  it("sends the old address book URL to the contact list and keeps the query", async () => {
    const screen = await render(
      <MemoryRouter initialEntries={["/address-book?view=senders"]}>
        <Routes>
          <Route path="/address-book" element={<AddressBookRedirect />} />
          <Route path="/contacts" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );

    await expect
      .element(screen.getByText("at /contacts?view=senders"))
      .toBeVisible();
  });
});
