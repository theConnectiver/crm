import { useState } from "react";
import { page, userEvent } from "vitest/browser";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { useLocation } from "react-router";

import { StoryWrapper } from "@/test/StoryWrapper";
import { SEQUENCE_TIMEOUT_MS } from "@/hooks/useShortcuts";
import { GlobalSearchButton } from "../search/GlobalSearchButton";
import { SidebarProvider, useSidebar } from "@/components/ui/sidebar";
import { useMailDealShortcut } from "../deals/useMailDeal";
import { TopBar } from "./TopBar";
import { ShortcutsHelp } from "./ShortcutsHelp";
import { useNavigationShortcuts } from "./useNavigationShortcuts";

const Where = () => <p data-testid="where">{useLocation().pathname}</p>;

const Screen = () => {
  useNavigationShortcuts();
  return (
    <>
      <Where />
      <input aria-label="Field" />
      <button type="button">Opener</button>
      <GlobalSearchButton />
      <ShortcutsHelp />
    </>
  );
};

const renderScreen = () =>
  render(
    <StoryWrapper data={{}} layoutChildren={<Screen />}>
      <p>Page</p>
    </StoryWrapper>,
  );

const TopBarScreen = () => {
  useNavigationShortcuts();
  return (
    <>
      <Where />
      <input aria-label="Field" />
      <TopBar />
      <ShortcutsHelp />
    </>
  );
};

const renderWithTopBar = async () => {
  await page.viewport(1280, 800);
  return render(
    <StoryWrapper data={{}} layoutChildren={<TopBarScreen />}>
      <p>Page</p>
    </StoryWrapper>,
  );
};

const where = () => page.getByTestId("where");

describe("keyboard shortcuts", () => {
  it("goes to the contacts with g then c", async () => {
    await renderScreen();
    await userEvent.keyboard("gc");
    await expect.element(where()).toHaveTextContent("/contacts");
  });

  it("does nothing when gc is typed in a field", async () => {
    await renderScreen();
    await userEvent.click(page.getByLabelText("Field"));
    await userEvent.keyboard("gc");
    await expect.element(where()).toHaveTextContent("/");
    await expect.element(page.getByLabelText("Field")).toHaveValue("gc");
  });

  it("ignores a key pressed during IME composition", async () => {
    await renderScreen();
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key: "g", bubbles: true }),
    );
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "c",
        bubbles: true,
        isComposing: true,
      }),
    );
    await expect.element(where()).toHaveTextContent("/");
  });

  it("drops a sequence whose second key comes too late", async () => {
    await renderScreen();
    await userEvent.keyboard("g");
    await new Promise((resolve) =>
      setTimeout(resolve, SEQUENCE_TIMEOUT_MS + 200),
    );
    await userEvent.keyboard("c");
    await expect.element(where()).toHaveTextContent("/");
  });

  it("lists the shortcuts on ? and returns the focus on Escape", async () => {
    await renderScreen();
    const opener = page.getByRole("button", { name: "Opener" });
    await userEvent.click(opener);
    await userEvent.keyboard("?");
    const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByText("Go to contacts")).toBeVisible();
    await expect.element(dialog.getByText("Open the search")).toBeVisible();
    await userEvent.keyboard("gc");
    await expect.element(where()).toHaveTextContent("/");
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.poll(() => document.activeElement).toBe(opener.element());
  });

  it("still opens the palette on Ctrl+K and /", async () => {
    await renderScreen();
    await userEvent.keyboard("{Control>}k{/Control}");
    await expect.element(page.getByPlaceholder("Search Cosmo")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect
      .element(page.getByPlaceholder("Search Cosmo"))
      .not.toBeInTheDocument();
    await userEvent.keyboard("/");
    await expect.element(page.getByPlaceholder("Search Cosmo")).toBeVisible();
  });

  it("opens contact creation with n on the contact list reached by g c", async () => {
    await renderWithTopBar();
    await userEvent.keyboard("gc");
    await expect.element(where()).toHaveTextContent("/contacts");
    await userEvent.keyboard("n");
    await expect.element(where()).toHaveTextContent("/contacts/create");
  });

  it("does not open the help dialog when ? is typed in a field", async () => {
    await renderScreen();
    await userEvent.click(page.getByLabelText("Field"));
    await userEvent.keyboard("?");
    await expect.element(page.getByLabelText("Field")).toHaveValue("?");
    await expect
      .element(page.getByRole("dialog", { name: "Keyboard shortcuts" }))
      .not.toBeInTheDocument();
  });

  it("stops single-key shortcuts when turned off, keeps modifiers, and can be turned back on with Ctrl+/", async () => {
    await renderWithTopBar();
    const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    const toggle = page.getByRole("switch", { name: "Single-key shortcuts" });
    await userEvent.keyboard("?");
    await userEvent.click(toggle);
    await expect.element(toggle).not.toBeChecked();
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();
    await userEvent.click(document.body);

    await userEvent.keyboard("?");
    await expect.element(dialog).not.toBeInTheDocument();
    await userEvent.keyboard("gc");
    await expect.element(where()).toHaveTextContent("/");

    await userEvent.keyboard("{Control>}/{/Control}");
    await expect.element(dialog).toBeVisible();
    await userEvent.click(toggle);
    await expect.element(toggle).toBeChecked();
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();
    await userEvent.click(document.body);
    await userEvent.keyboard("gc");
    await expect.element(where()).toHaveTextContent("/contacts");
  });

  it("opens the shortcuts dialog from the account menu", async () => {
    await renderWithTopBar();
    // The top bar carries the account menu below 768 px.
    await page.viewport(390, 800);
    await userEvent.click(page.getByRole("button", { name: "Account menu" }));
    await userEvent.click(
      page.getByRole("menuitem", { name: "Keyboard shortcuts" }),
    );
    await expect
      .element(page.getByRole("dialog", { name: "Keyboard shortcuts" }))
      .toBeVisible();
  });
});

const SidebarState = () => <p data-testid="sb">{useSidebar().state}</p>;

describe("sidebar shortcut", () => {
  it("toggles the sidebar on Ctrl+B", async () => {
    await page.viewport(1280, 800);
    await render(
      <SidebarProvider>
        <SidebarState />
      </SidebarProvider>,
    );
    await expect.element(page.getByTestId("sb")).toHaveTextContent("expanded");
    await userEvent.keyboard("{Control>}b{/Control}");
    await expect.element(page.getByTestId("sb")).toHaveTextContent("collapsed");
  });
});

const MailDeal = () => {
  const [opened, setOpened] = useState(false);
  useMailDealShortcut(!opened, () => setOpened(true));
  return (
    <>
      <p data-testid="deal">{opened ? "open" : "closed"}</p>
      <input aria-label="Subject" />
    </>
  );
};

describe("mail deal shortcut", () => {
  it("opens the deal on d, but not while typing", async () => {
    await render(<MailDeal />);
    await userEvent.click(page.getByLabelText("Subject"));
    await userEvent.keyboard("d");
    await expect.element(page.getByTestId("deal")).toHaveTextContent("closed");
    await userEvent.click(document.body);
    await userEvent.keyboard("d");
    await expect.element(page.getByTestId("deal")).toHaveTextContent("open");
  });
});
