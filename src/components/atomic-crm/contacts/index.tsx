import type { Contact } from "../types";
import { lazy } from "react";

const ContactCreate = lazy(() =>
  import("./ContactCreate").then((m) => ({ default: m.ContactCreate })),
);
const ContactEdit = lazy(() =>
  import("./ContactEdit").then((m) => ({ default: m.ContactEdit })),
);
const ContactList = lazy(() =>
  import("./ContactList").then((m) => ({ default: m.ContactList })),
);
const HubPage = lazy(() =>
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
