import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { ListContextProvider, RecordContextProvider } from "ra-core";

import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import { tagPalette } from "../tags/colors";
import { TagsList } from "./TagsList";
import { BulkTagButton } from "./BulkTagButton";
import { TagsListEdit } from "./TagsListEdit";

const channel = (value: number) => {
  const normalized = value / 255;
  return normalized <= 0.03928
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
};

const luminance = (color: string) => {
  const [r, g, b] = color.match(/[\d.]+/g)!.map(Number);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

const contrast = (foreground: string, background: string) => {
  const [lighter, darker] = [luminance(foreground), luminance(background)].sort(
    (a, b) => b - a,
  );
  return (lighter + 0.05) / (darker + 0.05);
};

const allColors = [...tagPalette.light, ...tagPalette.dark];
const tags = allColors.map((color, index) => ({
  id: index + 1,
  name: `Tag ${index + 1}`,
  color,
}));

const expectReadable = (title: string) => {
  const chip = page.getByText(title).element() as HTMLElement;
  const style = getComputedStyle(chip);
  expect(contrast(style.color, style.backgroundColor)).toBeGreaterThanOrEqual(
    4.5,
  );
};

describe("tag badges on every palette colour", () => {
  it("keeps the contact list badges readable", async () => {
    await page.viewport(1440, 900);
    const contact = buildContact({ id: 1, tags: tags.map((t) => t.id) });
    await render(
      <StoryWrapper data={{ contacts: [contact], tags } as never}>
        <RecordContextProvider value={contact}>
          <TagsList />
        </RecordContextProvider>
      </StoryWrapper>,
    );

    await expect.element(page.getByText("Tag 1")).toBeVisible();
    tags.forEach((tag) => expectReadable(tag.name));
  });

  it("keeps the add-tag menu badges readable", async () => {
    await page.viewport(1440, 900);
    const contact = buildContact({ id: 1, tags: [] });
    const screen = await render(
      <StoryWrapper data={{ contacts: [contact], tags } as never}>
        <RecordContextProvider value={contact}>
          <TagsListEdit />
        </RecordContextProvider>
      </StoryWrapper>,
    );

    await screen.getByRole("button", { name: "Add tag" }).click();
    await expect.element(page.getByText("Tag 1")).toBeVisible();
    tags.forEach((tag) => expectReadable(tag.name));
  });

  it("keeps the bulk tag dialog badges readable", async () => {
    await page.viewport(1440, 900);
    const contact = buildContact({ id: 1, tags: [] });
    const screen = await render(
      <StoryWrapper data={{ contacts: [contact], tags } as never}>
        <ListContextProvider
          value={
            {
              selectedIds: [contact.id],
              onUnselectItems: () => {},
            } as never
          }
        >
          <BulkTagButton />
        </ListContextProvider>
      </StoryWrapper>,
    );

    await screen.getByRole("button", { name: /^tag$/i }).click();
    await expect.element(page.getByText("Tag 1")).toBeVisible();
    tags.forEach((tag) => expectReadable(tag.name));
  });
});
