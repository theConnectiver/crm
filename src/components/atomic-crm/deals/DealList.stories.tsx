import type { Meta } from "@storybook/react-vite";
import { ResourceContextProvider } from "ra-core";

import DealList from "./DealList";

import { StoryWrapper, buildCompany, buildDeal } from "@/test/StoryWrapper";

const meta = {
  title: "Atomic CRM/Deals/Deal List",
  parameters: {
    layout: "fullscreen",
  },
} satisfies Meta;

export default meta;

const dataForOwnerFilter = {
  companies: [buildCompany()],
  deals: [
    { ...buildDeal({ id: 1, name: "Jane deal" }), owner_id: 1 },
    { ...buildDeal({ id: 2, index: 1, name: "Marie deal" }), owner_id: 2 },
  ],
  users: [
    { id: 1, email: "jane@example.test", role: "super-admin" },
    { id: 2, email: "marie@example.test", role: "user" },
  ],
} as unknown as Parameters<typeof StoryWrapper>[0]["data"];

export const OwnerFilter = () => (
  <StoryWrapper data={dataForOwnerFilter}>
    <ResourceContextProvider value="deals">
      <DealList />
    </ResourceContextProvider>
  </StoryWrapper>
);

export const OwnerFilterAsMember = () => (
  <StoryWrapper
    authProvider={{
      getIdentity: async () => ({ id: "marie@example.test" }),
    }}
    data={dataForOwnerFilter}
  >
    <ResourceContextProvider value="deals">
      <DealList />
    </ResourceContextProvider>
  </StoryWrapper>
);
