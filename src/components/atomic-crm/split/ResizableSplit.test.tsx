import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

import { ResizableSplit } from "./ResizableSplit";

const KEY = "cosmo.split.test";

const Screen = () => (
  <ResizableSplit storageKey={KEY} list={<p>Liste</p>} detail={<p>Aperçu</p>} />
);

const detailWidth = async () =>
  (await page.getByRole("complementary").element()).getBoundingClientRect()
    .width;

describe("ResizableSplit", () => {
  beforeEach(async () => {
    window.localStorage.clear();
    await page.viewport(1440, 900);
  });

  it("shows the list and the detail side by side at the default width", async () => {
    await render(<Screen />);
    expect(await detailWidth()).toBe(520);
    const list = (
      await page.getByText("Liste").element()
    ).getBoundingClientRect();
    const detail = (
      await page.getByText("Aperçu").element()
    ).getBoundingClientRect();
    expect(list.right).toBeLessThanOrEqual(detail.left);
  });

  it("restores a stored width", async () => {
    window.localStorage.setItem(KEY, "640");
    await render(<Screen />);
    expect(await detailWidth()).toBe(640);
  });

  it("ignores a corrupt stored width", async () => {
    window.localStorage.setItem(KEY, "garbage");
    await render(<Screen />);
    expect(await detailWidth()).toBe(520);
  });

  it("resizes with the arrow keys on the handle and stores the width", async () => {
    await render(<Screen />);
    (await page.getByRole("separator").element()).focus();
    await userEvent.keyboard("{ArrowLeft}");
    expect(await detailWidth()).toBe(544);
    expect(window.localStorage.getItem(KEY)).toBe("544");
  });

  it("resets to the default width on a double click", async () => {
    window.localStorage.setItem(KEY, "700");
    await render(<Screen />);
    await page.getByRole("separator").dblClick();
    expect(await detailWidth()).toBe(520);
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });
});
