import { ContactsModule } from "./ContactsModule";
import { CONTACTS_MODULE_PATH } from "./route";

export const ContactsModulePage = () => (
  <div className="p-6 max-md:p-4">
    <ContactsModule />
  </div>
);

ContactsModulePage.path = CONTACTS_MODULE_PATH;
