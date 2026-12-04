import type { Meta } from "@storybook/react-vite";

import { HubPage } from "./HubPage";

import { StoryWrapper, buildContact } from "@/test/StoryWrapper";

const meta = {
  title: "Atomic CRM/Hub/Contact Hub Mobile",
  parameters: {
    layout: "fullscreen",
  },
  globals: {
    viewport: { value: "mobile1", isRotated: false },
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
];

export const MobileSuccess = () => (
  <StoryWrapper data={{ contacts: successContacts }}>
    <HubPage resource="contacts" id={1} />
  </StoryWrapper>
);
