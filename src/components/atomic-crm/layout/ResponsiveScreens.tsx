import { useIsMobile } from "@/hooks/use-mobile";

import { ContactList, ContactListMobile } from "../contacts/ContactList";
import { ReglagesPage } from "../settings/ReglagesPage";

// Same route, two presentations: the address does not depend on the screen
// width, so a link or a bookmark works on desktop and on phone.

export const ContactsListScreen = () =>
  useIsMobile() ? <ContactListMobile /> : <ContactList />;

// Réglages is one responsive page (tabs scroll sideways on a phone).
export const SettingsScreen = () => <ReglagesPage />;
