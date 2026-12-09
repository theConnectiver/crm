import { lazyScreen } from "../root/lazyPreload";
import type { Contact } from "../types";

const ContactCreate = lazyScreen(() =>
  import("./ContactCreate").then((m) => ({ default: m.ContactCreate })),
);
const ContactEdit = lazyScreen(() =>
  import("./ContactEdit").then((m) => ({ default: m.ContactEdit })),
);
const ContactList = lazyScreen(() =>
  import("./ContactList").then((m) => ({ default: m.ContactList })),
);
const HubPage = lazyScreen(() =>
  import("../hub/HubPage").then((m) => ({ default: m.HubPage })),
);

export default {
  list: ContactList,
  show: HubPage,
  edit: ContactEdit,
  create: ContactCreate,
  recordRepresentation: (record: Contact) =>
    record?.first_name + " " + record?.last_name,
};
