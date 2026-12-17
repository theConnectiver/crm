import { I18nContextProvider } from "ra-core";
import { Inbox } from "lucide-react";
import { render } from "vitest-browser-react";
import { cdp, page } from "vitest/browser";

import { StoryWrapper } from "@/test/StoryWrapper";
import { i18nProvider } from "../providers/commons/i18nProvider";
import { EmptyState } from "./EmptyState";
import { PageSkeleton } from "./PageSkeleton";

const wrap = (node: React.ReactNode) => (
  <StoryWrapper>
    <I18nContextProvider value={i18nProvider}>{node}</I18nContextProvider>
  </StoryWrapper>
);

describe("page states", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
  });
  afterEach(async () => {
    await i18nProvider.changeLocale("en");
  });

  it("shows a title block and four rows while a page loads, announced in French", async () => {
    await render(wrap(<PageSkeleton />));
    await expect
      .element(page.getByText("Chargement en cours"))
      .toBeInTheDocument();
    const skeleton = document.querySelector('[data-slot="page-skeleton"]');
    expect(skeleton?.querySelectorAll("[data-row]")).toHaveLength(4);
    expect(skeleton?.querySelector(".rounded-full")).toBeNull();
    await expect
      .element(page.getByText("Chargement en cours"))
      .toBeInTheDocument();
  });

  it("shimmers a skeleton while the page loads", async () => {
    await render(wrap(<PageSkeleton />));
    await expect
      .element(page.getByText("Chargement en cours"))
      .toBeInTheDocument();
    const block = document.querySelector('[data-slot="skeleton"]') as Element;
    expect(getComputedStyle(block).animationName).toBe("skeleton-shimmer");
    expect(getComputedStyle(block).animationDuration).toBe("1.6s");
  });

  it("stops the skeleton shimmer under prefers-reduced-motion", async () => {
    const session = cdp();
    await session.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "reduce" }],
    });
    try {
      await render(wrap(<PageSkeleton />));
      await expect
        .element(page.getByText("Chargement en cours"))
        .toBeInTheDocument();
      const block = document.querySelector('[data-slot="skeleton"]') as Element;
      expect(getComputedStyle(block).animationName).toBe("none");
    } finally {
      await session.send("Emulation.setEmulatedMedia", {
        features: [{ name: "prefers-reduced-motion", value: "" }],
      });
    }
  });

  it("shows a 40 px icon, a title and an icon action with a name", async () => {
    await page.viewport(390, 844);
    let clicks = 0;
    await render(
      wrap(
        <EmptyState
          icon={Inbox}
          title="Aucun contact"
          action={{
            action: "newContact",
            label: "Nouveau contact",
            onClick: () => {
              clicks += 1;
            },
          }}
        />,
      ),
    );
    const icon = document.querySelector(
      '[data-slot="empty-icon"]',
    ) as HTMLElement;
    expect(icon.getBoundingClientRect().width).toBe(48);
    await expect.element(page.getByText("Aucun contact")).toBeVisible();
    const button = page.getByRole("button", { name: "Nouveau contact" });
    expect(
      (await button.element()).getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(44);
    await button.click();
    expect(clicks).toBe(1);
  });

  it("renders its title as a heading, level 2 by default and the level asked for otherwise", async () => {
    await render(
      wrap(
        <>
          <EmptyState icon={Inbox} title="Aucun contact" />
          <EmptyState icon={Inbox} title="Aucune note" headingLevel={3} />
        </>,
      ),
    );
    await expect
      .element(page.getByRole("heading", { name: "Aucun contact", level: 2 }))
      .toBeVisible();
    await expect
      .element(page.getByRole("heading", { name: "Aucune note", level: 3 }))
      .toBeVisible();
  });

  it("shows no action when none is given", async () => {
    await render(wrap(<EmptyState icon={Inbox} title="Aucun contact" />));
    expect(document.querySelector("button")).toBeNull();
  });

  it("renders one sentence and at most one primary action", async () => {
    await render(
      wrap(
        <EmptyState
          icon={Inbox}
          title="Aucun contact"
          hint="Les contacts apparaissent ici."
          action={{
            action: "newContact",
            label: "Nouveau contact",
            onClick: () => {},
          }}
        />,
      ),
    );

    expect(
      document.querySelectorAll('[data-slot="empty-state"] p'),
    ).toHaveLength(1);
    expect(
      document.querySelectorAll('[data-slot="empty-state"] button'),
    ).toHaveLength(1);
  });
});
