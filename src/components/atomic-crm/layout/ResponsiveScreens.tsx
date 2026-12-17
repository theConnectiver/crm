import { useIsMobile } from "@/hooks/use-mobile";

import { ContactsViews } from "../contacts/ContactsViews";
import {
  ContactList,
  ContactListMobile,
  ReglagesPage,
} from "../root/lazyScreens";

// Same route, two presentations: the address does not depend on the screen
// width, so a link or a bookmark works on desktop and on phone.

export const ContactsListScreen = () => (
  <ContactsViews>
    {useIsMobile() ? <ContactListMobile /> : <ContactList />}
  </ContactsViews>
);

// Réglages is one responsive page (tabs scroll sideways on a phone).
export const SettingsScreen = () => <ReglagesPage />;
