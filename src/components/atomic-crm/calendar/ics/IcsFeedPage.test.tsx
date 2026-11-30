import { render } from "vitest-browser-react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

import { IcsFeedPage } from "./IcsFeedPage";

const Where = () => {
  const location = useLocation();
  return <p>{`${location.pathname}${location.search}`}</p>;
};

describe("old calendar subscription address", () => {
  it("sends the person to the calendar subscription tab of the devices screen", async () => {
    const screen = await render(
      <MemoryRouter initialEntries={["/calendar-feed"]}>
        <Routes>
          <Route path={IcsFeedPage.path} element={<IcsFeedPage />} />
          <Route path="/devices" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
    await expect.element(screen.getByText("/devices?tab=ics")).toBeVisible();
  });
});
