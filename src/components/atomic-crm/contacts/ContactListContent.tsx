import { difference, union } from "lodash";
import {
  type Identifier,
  RecordContextProvider,
  RecordRepresentation,
  useListContext,
  useLocaleState,
  useTimeout,
  useTranslate,
} from "ra-core";
import { type MouseEvent, useCallback, useRef } from "react";
import { Link } from "react-router";
import { ReferenceField } from "@/components/admin/reference-field";
import { TextField } from "@/components/admin/text-field";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { RotateCcw } from "lucide-react";

import { Status } from "../misc/Status";
import { formatRelativeDate } from "../misc/RelativeDate";
import type { Contact, Ownership } from "../types";
import { OwnershipLine } from "../ownership/OwnershipFilters";
import { Avatar } from "./Avatar";
import { TagsList } from "./TagsList";

export const ContactListContent = () => {
  const translate = useTranslate();
  const {
    data: contacts,
    error,
    isPending,
    onToggleItem,
    onSelect,
    selectedIds,
  } = useListContext<Contact>();
  const lastSelected = useRef<Identifier | null>(null);

  // Handle shift+click to select a range of rows
  const handleToggleItem = useCallback(
    (id: Identifier, event: MouseEvent) => {
      if (!contacts) return;

      const ids = contacts.map((contact) => contact.id);
      const lastSelectedIndex = lastSelected.current
        ? ids.indexOf(lastSelected.current)
        : -1;

      if (event.shiftKey && lastSelectedIndex !== -1) {
        const index = ids.indexOf(id);
        const idsBetweenSelections = ids.slice(
          Math.min(lastSelectedIndex, index),
          Math.max(lastSelectedIndex, index) + 1,
        );

        const isClickedItemSelected = selectedIds?.includes(id);
        const newSelectedIds = isClickedItemSelected
          ? difference(selectedIds, idsBetweenSelections)
          : union(selectedIds, idsBetweenSelections);

        onSelect?.(newSelectedIds);
      } else {
        onToggleItem(id);
      }

      lastSelected.current = id;
    },
    [contacts, selectedIds, onSelect, onToggleItem],
  );

  if (isPending) {
    return <Skeleton className="w-full h-9" />;
  }

  if (error) {
    return null;
  }

  return (
    <table
      aria-label={translate("crm.contact_records.list_label")}
      className="w-full text-sm"
    >
      <thead>
        <tr className="border-b text-left text-xs font-semibold text-muted-foreground">
          <th scope="col" className="w-11 p-0">
            <span className="sr-only">
              {translate("crm.contact_records.select_column")}
            </span>
          </th>
          <th scope="col" className="px-3 py-3 font-semibold">
            {translate("crm.contact_records.column_name")}
          </th>
          <th scope="col" className="px-3 py-3 font-semibold">
            {translate("crm.ownership.organization")}
          </th>
          <th scope="col" className="px-3 py-3 font-semibold">
            {translate("crm.ownership.owner")}
          </th>
          <th scope="col" className="px-3 py-3 font-semibold">
            {translate("crm.common.account_manager")}
          </th>
          <th scope="col" className="px-3 py-3 font-semibold">
            {translate("resources.contacts.fields.last_seen")}
          </th>
        </tr>
      </thead>
      <tbody>
        {contacts.map((contact) => (
          <RecordContextProvider key={contact.id} value={contact}>
            <ContactRow contact={contact} handleToggleItem={handleToggleItem} />
          </RecordContextProvider>
        ))}
      </tbody>
      {contacts.length === 0 && (
        <caption className="p-4 text-left text-muted-foreground caption-bottom">
          {translate("resources.contacts.empty.title", {})}
        </caption>
      )}
    </table>
  );
};

const emptyCell = <span className="text-muted-foreground">—</span>;

const ContactRow = ({
  contact,
  handleToggleItem,
}: {
  contact: Contact;
  handleToggleItem: (id: Identifier, event: MouseEvent) => void;
}) => {
  const translate = useTranslate();
  const [locale = "en"] = useLocaleState();
  const { selectedIds } = useListContext<Contact>();
  const ownership = contact as Contact & Ownership;
  const name = `${contact.first_name} ${contact.last_name ?? ""}`.trim();
  const lastActivity = contact.last_seen
    ? formatRelativeDate(contact.last_seen, locale)
    : null;

  return (
    <tr className="border-b align-middle transition-colors hover:bg-muted/50">
      <td className="w-11 p-0">
        <div
          className="flex size-11 cursor-pointer items-center justify-center"
          onClick={(e) => handleToggleItem(contact.id, e)}
        >
          <Checkbox
            className="cursor-pointer"
            aria-label={translate("crm.contact_records.select_row", { name })}
            checked={selectedIds.includes(contact.id)}
          />
        </div>
      </td>
      <td className="px-3 py-2">
        <Link
          to={`/contacts/${contact.id}/show`}
          className="flex min-w-0 flex-row items-center gap-3"
        >
          <Avatar />
          <span className="min-w-0">
            <span className="block font-medium">{name}</span>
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
      </td>
      <td className="px-3 py-2">
        {ownership.organization_name ??
          (ownership.is_draft === 1
            ? translate("crm.ownership.draft")
            : emptyCell)}
      </td>
      <td className="px-3 py-2">{ownership.owner_email ?? emptyCell}</td>
      <td className="px-3 py-2">
        {contact.sales_id != null ? (
          <ReferenceField source="sales_id" reference="sales" link={false}>
            <TextField source="first_name" />
          </ReferenceField>
        ) : (
          emptyCell
        )}
      </td>
      <td className="px-3 py-2 text-xs text-muted-foreground">
        {contact.last_seen ? (
          <span title={contact.last_seen}>
            {lastActivity} <Status status={contact.status} />
          </span>
        ) : (
          emptyCell
        )}
      </td>
    </tr>
  );
};

export const ContactListContentMobile = () => {
  const translate = useTranslate();
  const {
    data: contacts,
    error,
    isPending,
    refetch,
  } = useListContext<Contact>();
  const oneSecondHasPassed = useTimeout(1000);

  if (isPending) {
    if (!oneSecondHasPassed) {
      return null;
    }
    return (
      <>
        {[...Array(5)].map((_, index) => (
          <div
            key={index}
            className="flex flex-row items-center py-2 hover:bg-muted transition-colors"
          >
            <div className="flex flex-row gap-4 items-center mr-4">
              <Skeleton className="w-10 h-10 rounded-full" />
            </div>
            <div className="flex-1 min-w-0">
              <Skeleton className="w-32 h-5 mb-2" />
              <Skeleton className="w-48 h-4" />
            </div>
          </div>
        ))}
      </>
    );
  }

  if (error && !contacts) {
    return (
      <div className="p-4">
        <div className="text-center text-muted-foreground mb-4">
          {translate("resources.contacts.list.error_loading")}
        </div>
        <div className="text-center mt-2">
          <Button
            onClick={() => {
              refetch();
            }}
          >
            <RotateCcw />
            {translate("crm.common.retry")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="divide-y">
      {contacts.map((contact) => (
        <RecordContextProvider key={contact.id} value={contact}>
          <ContactItemContentMobile contact={contact} />
        </RecordContextProvider>
      ))}
      {contacts.length === 0 && (
        <div className="p-4">
          <div className="text-muted-foreground">
            {translate("resources.contacts.empty.title")}
          </div>
        </div>
      )}
    </div>
  );
};

const ContactItemContentMobile = ({ contact }: { contact: Contact }) => {
  const translate = useTranslate();
  return (
    <Link
      to={`/contacts/${contact.id}/show`}
      className="flex min-h-11 flex-row gap-4 items-center py-2 hover:bg-muted/50 transition-colors"
    >
      <Avatar />
      <div className="flex flex-col grow justify-between">
        <div className="flex-1 min-w-0">
          <div className="flex justify-between">
            <div className="font-medium">
              <RecordRepresentation />
            </div>
            <Status status={contact.status} />
          </div>
          <div className="text-sm text-muted-foreground">
            <div className="flex flex-col gap-1">
              <span>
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
              </span>
              {contact.nb_tasks ? (
                <span>
                  {translate("crm.common.task_count", {
                    smart_count: contact.nb_tasks,
                  })}
                </span>
              ) : null}
            </div>
          </div>
          <OwnershipLine
            ownerEmail={(contact as Ownership).owner_email}
            organizationName={(contact as Ownership).organization_name}
            isDraft={(contact as Ownership).is_draft === 1}
            className="text-sm text-muted-foreground"
          />
        </div>
      </div>
    </Link>
  );
};
