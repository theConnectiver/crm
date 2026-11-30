import { ContactsModule } from "./ContactsModule";
import { CONTACTS_MODULE_PATH } from "./route";

export const ContactsModulePage = () => (
  <div className="max-w-screen-xl mx-auto mt-4">
    <ContactsModule />
  </div>
);

ContactsModulePage.path = CONTACTS_MODULE_PATH;
