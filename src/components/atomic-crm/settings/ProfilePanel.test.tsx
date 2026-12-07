import { CoreAdminContext, memoryStore, TestMemoryRouter } from "ra-core";
import { render } from "vitest-browser-react";
import { afterEach } from "vitest";
import { page } from "vitest/browser";

import { testI18nProvider } from "../providers/commons/i18nProvider";
import { ProfilePanel } from "./ProfilePanel";

const renderProfile = (role: "user" | "super-admin") =>
  render(
    <TestMemoryRouter initialEntries={["/settings"]}>
      <CoreAdminContext
        i18nProvider={testI18nProvider}
        store={memoryStore()}
        authProvider={{
          login: async () => {},
          logout: async () => {},
          checkAuth: async () => {},
          checkError: async () => {},
          getIdentity: async () => ({
            id: "alice@example.test",
            fullName: "alice@example.test",
          }),
        }}
        dataProvider={
          {
            getOne: async () => ({
              data: { id: "alice@example.test", role },
            }),
          } as never
        }
      >
        <ProfilePanel />
      </CoreAdminContext>
    </TestMemoryRouter>,
  );

describe("profile panel", () => {
  afterEach(() => page.viewport(1280, 800));

  it("shows the avatar, the display name and a password row, and no admin-only sentence to a user", async () => {
    // Arrange / Act
    const screen = await renderProfile("user");

    // Assert
    await expect
      .element(screen.getByText("User", { exact: true }))
      .toBeVisible();
    await expect.element(screen.getByText("A", { exact: true })).toBeVisible();
    await expect
      .element(screen.getByText("Alice", { exact: true }))
      .toBeVisible();
    await expect.element(screen.getByText("alice@example.test")).toBeVisible();
    await expect
      .element(screen.getByText("Password", { exact: true }))
      .toBeVisible();
    expect(
      screen.getByText(/managed in Domains and accounts/).elements(),
    ).toHaveLength(0);
    expect(
      screen.getByRole("link", { name: "Change the password" }).elements(),
    ).toHaveLength(0);
  });

  it("gives the super-admin the sentence and a link to the accounts screen from the password row", async () => {
    const screen = await renderProfile("super-admin");

    await expect
      .element(screen.getByText("Super-administrator", { exact: true }))
      .toBeVisible();
    await expect
      .element(screen.getByText(/managed in Domains and accounts/))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Change the password" }))
      .toHaveAttribute("href", "/administration");
  });

  it.each([360, 390, 430])(
    "keeps the password link at least 44 px high and nothing scrolling sideways at %i px",
    async (width) => {
      await page.viewport(width, 844);
      const screen = await renderProfile("super-admin");

      const link = screen.getByRole("link", { name: "Change the password" });
      await expect.element(link).toBeVisible();
      const box = (link.element() as HTMLElement).getBoundingClientRect();
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
        window.innerWidth,
      );
    },
  );
});
