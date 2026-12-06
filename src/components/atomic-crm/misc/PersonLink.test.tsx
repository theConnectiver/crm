import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import type { DataProvider } from "ra-core";

import { PersonHarness } from "@/test/PersonLinkHarness";
import { OpenPersonAction, PersonLink } from "./PersonLink";

const zoe = { id: 7, email_jsonb: [{ email: "zoe@example.test" }] };

const knownList = () =>
  vi.fn(async () => ({
    data: [zoe],
    total: 1,
  })) as unknown as DataProvider["getList"];
const emptyList = () =>
  vi.fn(async () => ({
    data: [],
    total: 0,
  })) as unknown as DataProvider["getList"];

describe("PersonLink", () => {
  it("links to the hub of the contact that holds the address and remembers the current page", async () => {
    // Arrange
    await render(
      <PersonHarness getList={knownList()}>
        <PersonLink email="Zoe@Example.test">Zoe</PersonLink>
      </PersonHarness>,
    );

    // Act
    const link = page.getByRole("link", { name: "Zoe" });
    await expect.element(link).toBeVisible();
    await link.click();

    // Assert
    await expect
      .element(page.getByTestId("where"))
      .toHaveTextContent("/contacts/7/show?from=%2Fmail%3Fmessage%3Dm1");
  });

  it("names an avatar link with the label it is given", async () => {
    await render(
      <PersonHarness getList={knownList()}>
        <PersonLink email="zoe@example.test" label="Open the profile of Zoe">
          <span aria-hidden="true">ZM</span>
        </PersonLink>
      </PersonHarness>,
    );

    await expect
      .element(page.getByRole("link", { name: "Open the profile of Zoe" }))
      .toBeVisible();
  });

  it("keeps plain text when no contact holds the address", async () => {
    const getList = emptyList();
    await render(
      <PersonHarness getList={getList}>
        <PersonLink email="nobody@example.test">Nobody</PersonLink>
      </PersonHarness>,
    );

    await vi.waitFor(() => expect(getList).toHaveBeenCalled());
    await expect.element(page.getByText("Nobody")).toBeVisible();
    expect(page.getByRole("link").elements()).toHaveLength(0);
  });
});

describe("OpenPersonAction", () => {
  it("draws the open-profile icon for a known address and goes to the hub", async () => {
    await render(
      <PersonHarness getList={knownList()}>
        <OpenPersonAction
          email="zoe@example.test"
          label="Open the profile of Zoe"
        />
      </PersonHarness>,
    );

    const icon = page.getByRole("link", { name: "Open the profile of Zoe" });
    await expect.element(icon).toBeVisible();
    await icon.click();

    await expect
      .element(page.getByTestId("where"))
      .toHaveTextContent("/contacts/7/show?from=%2Fmail%3Fmessage%3Dm1");
  });

  it("draws nothing for an unknown address", async () => {
    const getList = emptyList();
    await render(
      <PersonHarness getList={getList}>
        <OpenPersonAction
          email="nobody@example.test"
          label="Open the profile of Nobody"
        />
      </PersonHarness>,
    );

    await vi.waitFor(() => expect(getList).toHaveBeenCalled());
    expect(page.getByRole("link").elements()).toHaveLength(0);
  });
});
