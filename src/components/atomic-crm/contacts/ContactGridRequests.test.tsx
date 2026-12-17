import { render } from "vitest-browser-react";
import { expect, it } from "vitest";
import { ListContextProvider, useList } from "ra-core";
import { StoryWrapper, buildContact } from "@/test/StoryWrapper";
import { ContactListContent } from "./ContactListContent";

const tags = [
  { id: 1, name: "VIP", color: "#fca5a5" },
  { id: 2, name: "Prospect", color: "#93c5fd" },
  { id: 3, name: "Lead", color: "#86efac" },
  { id: 4, name: "Partner", color: "#fde68a" },
  { id: 5, name: "Client", color: "#c4b5fd" },
  { id: 6, name: "Churned", color: "#d1d5db" },
  { id: 7, name: "Press", color: "#fdba74" },
];
const contacts = Array.from({ length: 25 }, (_, index) =>
  buildContact({
    id: index + 1,
    first_name: `First${index + 1}`,
    last_name: `Last${index + 1}`,
    company_id: 100 + index,
    company_name: `Company${index + 1}`,
    // Distinct tag-id sets per row so per-row fetches cannot be deduped
    tags: [1, (index % 5) + 3],
  }),
);

const Page = () => {
  const list = useList({ data: contacts, perPage: 25 });
  return (
    <ListContextProvider value={list}>
      <ContactListContent />
    </ListContextProvider>
  );
};

it("shows company names and tag badges for 25 rows with a bounded number of requests", async () => {
  // Arrange
  const calls: string[] = [];
  const record =
    (name: string, result: (resource: string, params: any) => unknown) =>
    async (resource: string, params: any) => {
      calls.push(`${name}:${resource}`);
      return result(resource, params);
    };
  const dataProvider = {
    getOne: record("getOne", () => ({ data: { id: 0 } })),
    getMany: record("getMany", (_r, params) => ({
      data: tags.filter((tag) => params.ids.includes(tag.id)),
    })),
    getManyReference: record("getManyReference", () => ({
      data: [],
      total: 0,
    })),
  };

  // Act
  const screen = await render(
    <StoryWrapper dataProvider={dataProvider as never} initialEntries={["/"]}>
      <Page />
    </StoryWrapper>,
  );

  // Assert
  await expect.element(screen.getByText("Company25").first()).toBeVisible();
  await expect.element(screen.getByText("VIP").first()).toBeVisible();
  expect(screen.getByText("VIP").elements()).toHaveLength(25);
  expect(calls.filter((call) => call.endsWith(":companies"))).toEqual([]);
  expect(calls.filter((call) => call.endsWith(":tags"))).toHaveLength(1);
});
