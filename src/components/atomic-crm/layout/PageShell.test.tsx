import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { PageShell } from "./PageShell";

const WIDTHS = [
  { width: 360, gutter: 16 },
  { width: 390, gutter: 16 },
  { width: 430, gutter: 16 },
  { width: 1440, gutter: 24 },
] as const;

describe("PageShell", () => {
  for (const { width, gutter } of WIDTHS) {
    it(`puts the title ${gutter} px from the edge at ${width} px`, async () => {
      await page.viewport(width, 900);
      await render(
        <PageShell>
          <h1>Contacts</h1>
        </PageShell>,
      );
      const title = (
        await page.getByRole("heading", { name: "Contacts" }).element()
      ).getBoundingClientRect();
      expect(title.left).toBe(gutter);
    });
  }

  it("caps the content at --content-max (1280 px) and a form at 720 px", async () => {
    await page.viewport(1440, 900);
    await render(
      <>
        <PageShell>
          <p>liste</p>
        </PageShell>
        <PageShell width="form">
          <p>formulaire</p>
        </PageShell>
      </>,
    );
    const shells = [...document.querySelectorAll('[data-slot="page-shell"]')];
    expect(shells.map((el) => el.getBoundingClientRect().width)).toEqual([
      1280, 720,
    ]);
  });
});
