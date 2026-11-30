import { useIsMobile } from "@/hooks/use-mobile";

import { ContactList, ContactListMobile } from "../contacts/ContactList";
import { SettingsPage } from "../settings/SettingsPage";
import { SettingsPageMobile } from "../settings/SettingsPageMobile";

// Same route, two presentations: the address does not depend on the screen
// width, so a link or a bookmark works on desktop and on phone.

export const ContactsListScreen = () =>
  useIsMobile() ? <ContactListMobile /> : <ContactList />;

export const SettingsScreen = () =>
  useIsMobile() ? <SettingsPageMobile /> : <SettingsPage />;
