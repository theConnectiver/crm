import { useState } from "react";
import { ResourceContextProvider } from "ra-core";
import { Link, useLocation } from "react-router";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { TextInput } from "@/components/admin/text-input";
import {
  i18nProvider,
  testI18nProvider,
} from "@/components/atomic-crm/providers/commons/i18nProvider";
import { StoryWrapper } from "@/test/StoryWrapper";
import { CreateSheet } from "./CreateSheet";

// Guards "leave the page with unsaved typing": ra-core blocks the router
// navigation and asks through window.confirm. It only works on a data router.
const LeaveLink = ({ label = "Leave for contacts" }: { label?: string }) => (
  <Link to="/contacts">{label}</Link>
);

const Where = () => <p>{`At ${useLocation().pathname}`}</p>;

const SheetPanel = () => {
  const [open, setOpen] = useState(true);
  return (
    <ResourceContextProvider value="tags">
      <Where />
      {open ? null : <LeaveLink label="Leave from the page" />}
      <CreateSheet
        resource="tags"
        open={open}
        onOpenChange={setOpen}
        redirect={false}
        title="New tag"
      >
        <TextInput source="name" />
        {/* Inside the modal drawer: the rest of the page is inert while it is open. */}
        <LeaveLink />
      </CreateSheet>
    </ResourceContextProvider>
  );
};

const renderCompanyForm = (locale: typeof testI18nProvider) =>
  render(
    <StoryWrapper
      dataRouter
      i18nProvider={locale}
      initialEntries={["/companies/create"]}
      layoutChildren={<LeaveLink />}
    >
      <div />
    </StoryWrapper>,
  );

const renderSheet = () =>
  render(
    <StoryWrapper
      dataRouter
      data={{ tags: [] }}
      initialEntries={["/companies"]}
      layoutChildren={<SheetPanel />}
    >
      <div />
    </StoryWrapper>,
  );

describe("leaving a form with unsaved typing", () => {
  beforeAll(() => {
    page.viewport(1600, 900);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ["en", testI18nProvider],
    ["fr", i18nProvider],
  ])(
    "asks for confirmation on the full-page company form (%s)",
    async (_locale, provider) => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      const screen = await renderCompanyForm(provider);

      await screen.getByRole("textbox").first().fill("Acme Corp");
      await screen.getByRole("link", { name: "Leave for contacts" }).click();

      await expect
        .poll(() => confirm.mock.calls[0]?.[0])
        .toBe(provider.translate("ra.message.unsaved_changes"));
      // Cancelling keeps the user on the form with the typed value.
      await expect
        .element(screen.getByRole("textbox").first())
        .toHaveValue("Acme Corp");
    },
  );

  it("does not ask when nothing was typed on the company form", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const screen = await renderCompanyForm(testI18nProvider);
    await expect.element(screen.getByRole("textbox").first()).toBeVisible();

    await screen.getByRole("link", { name: "Leave for contacts" }).click();

    await expect
      .element(screen.getByRole("textbox").first())
      .not.toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks for confirmation from the create sheet", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const screen = await renderSheet();

    await screen.getByLabelText(/^name/i).fill("Grace");
    await screen.getByRole("link", { name: "Leave for contacts" }).click();

    await expect
      .poll(() => confirm.mock.calls[0]?.[0])
      .toBe(testI18nProvider.translate("ra.message.unsaved_changes"));
  });

  it("does not ask after a successful save from the create sheet", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const screen = await renderSheet();

    await screen.getByLabelText(/^name/i).fill("Grace");
    await screen.getByRole("button", { name: "Save" }).click();
    await expect
      .element(screen.getByRole("dialog", { name: "New tag" }))
      .not.toBeInTheDocument();
    await screen.getByRole("link", { name: "Leave from the page" }).click();

    await expect.element(screen.getByText("At /contacts")).toBeVisible();
    expect(confirm).not.toHaveBeenCalled();
  });
});
