import { useLocaleState, useTranslate } from "ra-core";
import { Link } from "react-router";
import { ReferenceField } from "@/components/admin/reference-field";
import { TextField } from "@/components/admin/text-field";

import { ownerDisplayName } from "../ownership/ownerDisplayName";
import { Status } from "../misc/Status";
import { formatRelativeDate } from "../misc/RelativeDate";
import type { Contact, Ownership } from "../types";
import { Avatar } from "./Avatar";
import { TagsList } from "./TagsList";
import { EditableCell } from "./EditableCell";
import type { ContactGridColumn } from "./contactGrid";

const emptyCell = <span className="text-muted-foreground">—</span>;

const NameCell = ({ contact }: { contact: Contact }) => {
  const translate = useTranslate();
  const name = `${contact.first_name} ${contact.last_name ?? ""}`.trim();
  return (
    <Link
      to={`/contacts/${contact.id}/show`}
      className="flex min-w-0 flex-row items-center gap-3"
    >
      <Avatar />
      <span className="min-w-0">
        <span className="block font-medium text-foreground">{name}</span>
        {contact.title || contact.company_id != null || contact.nb_tasks ? (
          <span className="block text-xs text-muted-foreground">
            {contact.title && contact.company_id != null
              ? `${translate("resources.contacts.position_at", {
                  title: contact.title,
                })} `
              : contact.title}
            {contact.company_id != null && (
              <ReferenceField
                source="company_id"
                reference="companies"
                link={false}
              >
                <TextField source="name" />
              </ReferenceField>
            )}
            {contact.nb_tasks
              ? ` - ${translate("crm.common.task_count", {
                  smart_count: contact.nb_tasks,
                })}`
              : ""}
            &nbsp;&nbsp;
            <TagsList />
          </span>
        ) : null}
      </span>
    </Link>
  );
};

const LastSeenCell = ({ contact }: { contact: Contact }) => {
  const [locale = "fr"] = useLocaleState();
  return contact.last_seen ? (
    <span className="text-xs text-muted-foreground" title={contact.last_seen}>
      {formatRelativeDate(contact.last_seen, locale)}{" "}
      <Status status={contact.status} />
    </span>
  ) : (
    emptyCell
  );
};

/** The content of one cell of the contact grid. */
export const ContactGridCell = ({
  column,
  contact,
}: {
  column: ContactGridColumn;
  contact: Contact;
}) => {
  const translate = useTranslate();
  const ownership = contact as Contact & Ownership;
  if (column.editField) {
    return (
      <EditableCell
        contact={contact}
        field={column.editField}
        labelKey={column.labelKey}
      />
    );
  }
  switch (column.key) {
    case "name":
      return <NameCell contact={contact} />;
    case "organization":
      return (
        <>
          {ownership.organization_name ??
            (ownership.is_draft === 1
              ? translate("crm.ownership.draft")
              : emptyCell)}
        </>
      );
    case "company":
      return contact.company_id != null && contact.company_name ? (
        <Link
          to={`/companies/${contact.company_id}/show`}
          className="text-foreground hover:underline"
        >
          {contact.company_name}
        </Link>
      ) : (
        emptyCell
      );
    case "owner":
      return (
        <>
          {ownership.owner_email
            ? ownerDisplayName({ email: ownership.owner_email })
            : emptyCell}
        </>
      );
    default:
      return <LastSeenCell contact={contact} />;
  }
};
