import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import {
  SIDEBAR_COLLAPSED_KEY,
  SIDEBAR_DEFAULT,
  SIDEBAR_WIDTH_KEY,
  useSidebarState,
} from "./useSidebarState";

const Probe = () => {
  const s = useSidebarState();
  return (
    <div>
      <output data-testid="out">{`${s.width}|${s.collapsed}`}</output>
      <button onClick={s.toggle}>toggle</button>
      <button onClick={() => s.commit(9999)}>wide</button>
      <button onClick={s.reset}>reset</button>
    </div>
  );
};

describe("useSidebarState", () => {
  beforeEach(() => window.localStorage.clear());

  it("starts expanded at the default width", async () => {
    await render(<Probe />);
    await expect
      .element(page.getByTestId("out"))
      .toHaveTextContent(`${SIDEBAR_DEFAULT}|false`);
  });

  it("ignores a corrupt stored width", async () => {
    window.localStorage.setItem(SIDEBAR_WIDTH_KEY, "oops");
    await render(<Probe />);
    await expect
      .element(page.getByTestId("out"))
      .toHaveTextContent(`${SIDEBAR_DEFAULT}|false`);
  });

  it("keeps the collapsed state across a remount", async () => {
    const first = await render(<Probe />);
    await page.getByRole("button", { name: "toggle" }).click();
    expect(window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY)).toBe("1");
    await first.unmount();
    await render(<Probe />);
    await expect
      .element(page.getByTestId("out"))
      .toHaveTextContent(`${SIDEBAR_DEFAULT}|true`);
  });

  it("caps the width at the maximum and resets to the default", async () => {
    await render(<Probe />);
    await page.getByRole("button", { name: "wide" }).click();
    await expect
      .element(page.getByTestId("out"))
      .toHaveTextContent("360|false");
    await page.getByRole("button", { name: "reset" }).click();
    await expect
      .element(page.getByTestId("out"))
      .toHaveTextContent(`${SIDEBAR_DEFAULT}|false`);
    expect(window.localStorage.getItem(SIDEBAR_WIDTH_KEY)).toBeNull();
  });
});
