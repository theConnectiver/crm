import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { CoreAdminContext } from "ra-core";

import { Notification } from "@/components/admin/notification";

import {
  i18nProvider,
  testI18nProvider,
} from "../providers/commons/i18nProvider";
import { PhoneGuide } from "./PhoneGuide";

const renderGuide = (provider = testI18nProvider) =>
  render(
    <CoreAdminContext i18nProvider={provider}>
      <Notification />
      <PhoneGuide email="alice@example.test" />
    </CoreAdminContext>,
  );

// A stand-in clipboard: what the page writes is what a paste would give.
const fakeClipboard = () => {
  const held = { text: "" };
  const spy = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockImplementation(async (text: string) => {
      held.text = text;
    });
  return { held, restore: () => spy.mockRestore() };
};

describe("phone guide", () => {
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  it("shows the iPhone card first with the real hosts, paths and ports", async () => {
    const screen = await renderGuide();
    const host = window.location.host;

    await expect
      .element(screen.getByRole("heading", { name: "iPhone and iPad" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("heading", { name: "Android", exact: true }))
      .not.toBeInTheDocument();
    await expect.element(screen.getByText(host, { exact: true })).toBeVisible();
    await expect
      .element(screen.getByText("alice@example.test", { exact: true }))
      .toBeVisible();
    await expect.element(screen.getByText(`${host}/dav/cal`)).toBeVisible();
    await expect.element(screen.getByText(`${host}/dav/card`)).toBeVisible();
    await expect
      .element(screen.getByText("/.well-known/caldav", { exact: true }))
      .toBeVisible();
    await expect
      .element(screen.getByText("/.well-known/carddav", { exact: true }))
      .toBeVisible();
    await expect
      .element(screen.getByText("mail.cosmohpi.com:993"))
      .toBeVisible();
    await expect
      .element(screen.getByText("mail.cosmohpi.com:465"))
      .toBeVisible();
  });

  it("switches to the Android card with the base URL and hides the iPhone card", async () => {
    const screen = await renderGuide();

    await page.getByRole("radio", { name: "Android" }).click();

    await expect
      .element(screen.getByRole("heading", { name: "Android", exact: true }))
      .toBeVisible();
    await expect
      .element(screen.getByText(`https://${window.location.host}`))
      .toBeVisible();
    await expect
      .element(screen.getByRole("heading", { name: "iPhone and iPad" }))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole("radio", { name: "Android" }))
      .toBeChecked();
  });

  it("puts the value on the clipboard and says Copied", async () => {
    const clipboard = fakeClipboard();
    try {
      const screen = await renderGuide();

      await page
        .getByRole("button", { name: "Copy: Calendar (CalDAV)" })
        .click();

      await expect.element(screen.getByText("Copied")).toBeVisible();
      expect(clipboard.held.text).toBe(`${window.location.host}/dav/cal`);
    } finally {
      clipboard.restore();
    }
  });

  it("tells the user to copy by hand when the clipboard refuses", async () => {
    const spy = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValue(new Error("denied"));
    try {
      const screen = await renderGuide();

      await page.getByRole("button", { name: "Copy: Server" }).click();

      await expect
        .element(
          screen.getByText(
            "Copy failed. Select the value and copy it by hand.",
          ),
        )
        .toBeVisible();
    } finally {
      spy.mockRestore();
    }
  });

  it("shows one toast when the same value is copied again", async () => {
    const clipboard = fakeClipboard();
    try {
      const screen = await renderGuide();
      const copy = page.getByRole("button", { name: "Copy: Server" });

      await copy.click();
      await expect
        .element(screen.getByText("Copied", { exact: true }))
        .toBeVisible();
      await copy.click();
      await expect
        .element(screen.getByText("Copied", { exact: true }))
        .toBeVisible();

      // The toast list settles asynchronously (the first toast is replaced, not
      // stacked): wait for it to converge to exactly one "Copied" toast.
      await expect
        .poll(
          () =>
            [...document.querySelectorAll("[data-sonner-toast]")].filter(
              (toast) => toast.textContent?.trim() === "Copied",
            ),
          { message: "exactly one Copied toast" },
        )
        .toHaveLength(1);
    } finally {
      clipboard.restore();
    }
  });

  it("is written in French: the copy icon and the toast", async () => {
    await i18nProvider.changeLocale("fr");
    const clipboard = fakeClipboard();
    try {
      const screen = await renderGuide(i18nProvider);

      await expect
        .element(screen.getByRole("radio", { name: "iPhone" }))
        .toBeVisible();
      await page
        .getByRole("button", { name: "Copier : Calendrier (CalDAV)" })
        .click();

      await expect.element(screen.getByText("Copié")).toBeVisible();
    } finally {
      clipboard.restore();
      await i18nProvider.changeLocale("en");
    }
  });

  it.each([360, 390, 430])(
    "gives every copy icon and platform choice at least 44 px at %i px",
    async (width) => {
      await page.viewport(width, 800);
      const screen = await renderGuide();
      await expect
        .element(screen.getByRole("radio", { name: "iPhone" }))
        .toBeVisible();

      const targets = [
        ...document.querySelectorAll<HTMLElement>(
          'button[data-action="copy"], [role="radio"]',
        ),
      ];
      expect(targets.length).toBeGreaterThan(2);
      for (const target of targets) {
        const box = target.getBoundingClientRect();
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
      for (const target of document.querySelectorAll<HTMLElement>(
        'button[data-action="copy"]',
      )) {
        expect(target.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
      }
      expect(
        document.documentElement.scrollWidth - window.innerWidth,
      ).toBeLessThanOrEqual(0);
    },
  );
});
