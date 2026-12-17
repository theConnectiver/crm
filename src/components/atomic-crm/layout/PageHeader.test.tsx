import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { DialogTitle } from "@/components/ui/dialog";
import { StoryWrapper } from "@/test/StoryWrapper";
import { PageHeader } from "./PageHeader";

const crumbs = [{ label: "Companies", to: "/companies" }, { label: "Acme" }];

describe("PageHeader", () => {
  it("renders one h1, a breadcrumb ending on the current page, and the actions", async () => {
    await render(
      <StoryWrapper>
        <PageHeader
          crumbs={crumbs}
          title="Acme"
          actions={<button type="button">Edit</button>}
        />
      </StoryWrapper>,
    );

    await expect
      .element(page.getByRole("heading", { level: 1 }))
      .toHaveTextContent("Acme");
    expect(document.querySelectorAll("h1")).toHaveLength(1);
    const nav = page.getByRole("navigation", { name: /breadcrumb/i });
    await expect
      .element(nav.getByRole("link", { name: "Companies" }))
      .toBeVisible();
    const current = document.querySelector('[aria-current="page"]');
    expect(current?.textContent).toBe("Acme");
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    const actions = document.querySelector('[data-slot="page-header-actions"]');
    expect(actions?.textContent).toContain("Edit");
  });

  it("truncates a 200-character name and shows it in full on keyboard focus", async () => {
    await page.viewport(800, 600);
    const longName = "A".repeat(200);
    await render(
      <StoryWrapper>
        <PageHeader
          crumbs={[
            { label: "Companies", to: "/companies" },
            { label: longName },
          ]}
          title={longName}
        />
      </StoryWrapper>,
    );

    await expect.element(page.getByRole("heading", { level: 1 })).toBeVisible();
    const title = document.querySelector<HTMLElement>(
      "[data-page-header-title]",
    )!;
    expect(title.className).toContain("truncate");
    expect(title.scrollWidth).toBeGreaterThan(title.clientWidth);
    await userEvent.tab();
    await userEvent.tab();
    expect(document.activeElement).toBe(title);
    await expect
      .poll(
        () =>
          document.querySelector('[data-slot="tooltip-content"]')?.textContent,
      )
      .toBe(longName);
  });

  it("uses the dialog title as its only heading inside a dialog", async () => {
    await render(
      <StoryWrapper>
        <Dialog open>
          <DialogContent>
            <PageHeader crumbs={crumbs} title="Deal" heading={DialogTitle} />
          </DialogContent>
        </Dialog>
      </StoryWrapper>,
    );

    expect(document.querySelectorAll("h1")).toHaveLength(0);
    await expect
      .element(page.getByRole("dialog", { name: "Deal" }))
      .toBeVisible();
  });
});
