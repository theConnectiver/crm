import { useTranslate } from "ra-core";

import { ContactsModule } from "./ContactsModule";
import { CONTACTS_MODULE_PATH } from "./route";

export const ContactsModulePage = () => {
  const translate = useTranslate();
  return (
    <div className="p-6 max-md:p-4">
      <h1 className="text-[22px] font-semibold mb-4">
        {translate("crm.contacts_module.title")}
      </h1>
      <ContactsModule />
    </div>
  );
};

ContactsModulePage.path = CONTACTS_MODULE_PATH;
