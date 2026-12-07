import type { Meta } from "@storybook/react-vite";
import { ResourceContextProvider } from "ra-core";
import { Route, Routes } from "react-router";

import { ContactList } from "./ContactList";
import { ImportPage } from "../misc/ImportPage";

import { StoryWrapper, buildContact } from "@/test/StoryWrapper";

const meta = {
  title: "Atomic CRM/Contacts/Contact List",
  parameters: {
    layout: "fullscreen",
  },
} satisfies Meta;

export default meta;

const successContacts = [
  buildContact({
    first_name: "Ada",
    id: 1,
    last_name: "Lovelace",
    last_seen: "2025-01-05T10:00:00.000Z",
    title: "CTO",
  }),
  buildContact({
    first_name: "Grace",
    id: 2,
    last_name: "Hopper",
    last_seen: "2025-01-06T11:00:00.000Z",
    title: "Rear Admiral",
  }),
];

export const DesktopEmpty = () => (
  <StoryWrapper>
    <ResourceContextProvider value="contacts">
      <ContactList />
    </ResourceContextProvider>
  </StoryWrapper>
);

export const DesktopEmptyWithImportPage = () => (
  <StoryWrapper>
    <Routes>
      <Route path={ImportPage.path} element={<ImportPage />} />
      <Route
        path="*"
        element={
          <ResourceContextProvider value="contacts">
            <ContactList />
          </ResourceContextProvider>
        }
      />
    </Routes>
  </StoryWrapper>
);

export const DesktopSuccess = () => (
  <StoryWrapper data={{ contacts: successContacts }}>
    <ResourceContextProvider value="contacts">
      <ContactList />
    </ResourceContextProvider>
  </StoryWrapper>
);

export const DesktopLoading = () => (
  <StoryWrapper
    dataProvider={{
      getList: async (resource) => {
        if (resource === "contacts") {
          await new Promise(() => {});
        }
        return { data: [], total: 0 };
      },
    }}
  >
    <ResourceContextProvider value="contacts">
      <ContactList />
    </ResourceContextProvider>
  </StoryWrapper>
);

export const DesktopError = () => (
  <StoryWrapper
    dataProvider={{
      getList: async (resource) => {
        if (resource === "contacts") {
          throw new Error("Error loading contacts");
        }
        return { data: [], total: 0 };
      },
    }}
  >
    <ResourceContextProvider value="contacts">
      <ContactList />
    </ResourceContextProvider>
  </StoryWrapper>
);

const dataForBulkAddTag = {
  contacts: [
    buildContact({
      first_name: "Ada",
      id: 1,
      last_name: "Lovelace",
      tags: [1],
    }),
    buildContact({
      first_name: "Grace",
      id: 2,
      last_name: "Hopper",
      tags: [],
    }),
  ],
  tags: [{ color: "#A5B4FC", id: 1, name: "VIP" }],
};

export const BulkTagButton = () => (
  <StoryWrapper data={dataForBulkAddTag}>
    <ResourceContextProvider value="contacts">
      <ContactList />
    </ResourceContextProvider>
  </StoryWrapper>
);

// The account manager of a contact is its owner: a CRM user (D4), not a legacy
// sales row. The signed-in identity is the session e-mail.
const dataForAccountManagerFilter = {
  contacts: [
    {
      ...buildContact({ first_name: "Ada", id: 1, last_name: "Lovelace" }),
      owner_id: 1,
    },
    {
      ...buildContact({ first_name: "Grace", id: 2, last_name: "Hopper" }),
      owner_id: 2,
    },
  ],
  users: [
    { id: 1, email: "jane@atomic.dev", role: "super-admin" },
    { id: 2, email: "mariecurie@atomic.dev", role: "user" },
  ],
} as unknown as Parameters<typeof StoryWrapper>[0]["data"];

const signedInAsJane = {
  getIdentity: async () => ({
    id: "jane@atomic.dev",
    fullName: "jane@atomic.dev",
  }),
};

export const AdminAccountManagerFilter = () => (
  <StoryWrapper
    authProvider={signedInAsJane}
    data={dataForAccountManagerFilter}
  >
    <ResourceContextProvider value="contacts">
      <ContactList />
    </ResourceContextProvider>
  </StoryWrapper>
);

export const NonAdminAccountManagerFilter = () => (
  <StoryWrapper
    authProvider={{
      ...signedInAsJane,
      canAccess: async ({ resource }) => resource !== "sales",
    }}
    data={dataForAccountManagerFilter}
  >
    <ResourceContextProvider value="contacts">
      <ContactList />
    </ResourceContextProvider>
  </StoryWrapper>
);
