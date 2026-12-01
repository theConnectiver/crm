import { CoreAdminContext, Form } from "ra-core";
import { useWatch } from "react-hook-form";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";

import { testI18nProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";

import { AutocompleteArrayInput } from "./autocomplete-array-input";

const TagsValue = () => {
  const tags = useWatch({ name: "tags" });
  return <output aria-label="tags value">{JSON.stringify(tags)}</output>;
};

const renderInput = (
  onCreate: (filter?: string) => unknown,
  choices: { id: string; name: string }[],
) =>
  render(
    <CoreAdminContext i18nProvider={testI18nProvider}>
      <Form record={{ tags: ["tech"] }}>
        <AutocompleteArrayInput
          source="tags"
          choices={choices}
          onCreate={onCreate}
        />
        <TagsValue />
      </Form>
    </CoreAdminContext>,
  );

const createFromFilter = async (
  screen: Awaited<ReturnType<typeof renderInput>>,
  filter: string,
) => {
  await screen.getByPlaceholder("Search").fill(filter);
  await screen.getByRole("option", { name: "Create" }).click();
};

describe("AutocompleteArrayInput", () => {
  it("appends the record returned by onCreate to the selection", async () => {
    // Arrange
    const choices = [{ id: "tech", name: "Tech" }];
    const screen = await renderInput((filter) => {
      const newChoice = { id: "foo", name: filter ?? "" };
      choices.push(newChoice);
      return newChoice;
    }, choices);

    // Act
    await createFromFilter(screen, "Foo");

    // Assert
    await expect
      .element(screen.getByLabelText("tags value"))
      .toHaveTextContent('["tech","foo"]');
  });

  it("keeps the value unchanged when onCreate returns nothing", async () => {
    // Arrange
    const screen = await renderInput(
      () => undefined,
      [{ id: "tech", name: "Tech" }],
    );

    // Act
    await createFromFilter(screen, "Foo");

    // Assert: the create sentinel is not stored in the selection
    await expect
      .element(screen.getByLabelText("tags value"))
      .toHaveTextContent('["tech"]');
  });

  it("does not duplicate a created record that is already selected", async () => {
    // Arrange
    const choices = [{ id: "tech", name: "Tech" }];
    const screen = await renderInput(() => choices[0], choices);

    // Act
    await createFromFilter(screen, "Tech");

    // Assert
    await expect
      .element(screen.getByLabelText("tags value"))
      .toHaveTextContent('["tech"]');
  });

  it("draws one surface: no padded block around the field, no frame on the chips, outline on the container", async () => {
    // Arrange
    const screen = await renderInput(
      () => undefined,
      [{ id: "tech", name: "Tech" }],
    );
    const root = screen.container.querySelector<HTMLElement>(
      '[data-slot="form-control"]',
    )!;
    const field = root.querySelector<HTMLElement>(".group")!;
    await expect
      .element(screen.getByRole("button", { name: "Remove" }))
      .toBeVisible();
    const chip = field.querySelector("button")!.parentElement!;

    // Act
    await screen.getByPlaceholder("Search").click();

    // Assert
    expect(getComputedStyle(root).paddingTop).toBe("0px");
    expect(getComputedStyle(root).backgroundColor).toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(chip).borderTopWidth).toBe("0px");
    expect(getComputedStyle(field).outlineWidth).toBe("2px");
    const input = screen.getByPlaceholder("Search").element();
    expect(getComputedStyle(input).outlineStyle).toBe("none");
  });
});
