import { difference, union } from "lodash";
import {
  type Identifier,
  RecordContextProvider,
  RecordRepresentation,
  useListContext,
  useTimeout,
  useTranslate,
} from "ra-core";
import { type MouseEvent, useCallback, useRef, useState } from "react";
import { Link } from "react-router";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DENSITY_CHECK_CLASS,
  DENSITY_ROW_CLASS,
  useDensity,
  type Density,
} from "@/components/admin/data-table-density";
import { cn } from "@/lib/utils";
import { EmptyState } from "../misc/EmptyState";
import { ErrorState, ListErrorState } from "../misc/ErrorState";
import { LoadingState } from "../misc/LoadingState";
import { EditSheet } from "../misc/EditSheet";
import { IconAction } from "../misc/IconAction";

import { Status } from "../misc/Status";
import type { Contact } from "../types";
import { Avatar } from "./Avatar";
import { ContactGridCell } from "./ContactGridCell";
import { PageTagsProvider } from "./TagsList";
import { ContactInputs } from "./ContactInputs";
import {
  cleanupContactForEdit,
  defaultEmailJsonb,
  defaultPhoneJsonb,
} from "./contactModel";
import { ContactGridHeader } from "./ContactGridHeader";
import {
  GRID_STORE_KEY,
  gridTableWidth,
  isReadOnlyCellEmpty,
  type ContactGridColumn,
} from "./contactGrid";
import { useGridColumns, useGridWidths } from "./useGridColumns";

// Height reserved while the first page loads: about eight rows.
const LIST_LOADING_HEIGHT = 384;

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
  const columns = useGridColumns();
  const [widths, setWidth] = useGridWidths();
  const [density] = useDensity(GRID_STORE_KEY);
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
    return <LoadingState height={LIST_LOADING_HEIGHT} />;
  }

  if (error) {
    return <ListErrorState />;
  }

  if (contacts.length === 0) {
    return (
      <EmptyState title={translate("resources.contacts.empty.title", {})} />
    );
  }

  return (
    <PageTagsProvider contacts={contacts}>
      <div className="overflow-x-auto">
        <table
          aria-label={translate("crm.contact_records.list_label")}
          className="table-fixed text-sm"
          style={{
            width: "100%",
            minWidth: gridTableWidth(
              columns.map((column) => column.key),
              widths,
            ),
          }}
        >
          <ContactGridHeader
            columns={columns}
            widths={widths}
            onResize={setWidth}
          />
          <tbody>
            {contacts.map((contact) => (
              <RecordContextProvider key={contact.id} value={contact}>
                <ContactRow
                  contact={contact}
                  columns={columns}
                  density={density}
                  handleToggleItem={handleToggleItem}
                />
              </RecordContextProvider>
            ))}
          </tbody>
        </table>
      </div>
    </PageTagsProvider>
  );
};

const ContactRowEditAction = ({ contact }: { contact: Contact }) => {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const name = `${contact.first_name} ${contact.last_name ?? ""}`.trim();

  return (
    <>
      <IconAction
        action="edit"
        label={translate("crm.edit_sheet.edit_contact", { name })}
        onClick={() => setOpen(true)}
      />
      {open ? (
        <EditSheet
          resource="contacts"
          id={contact.id}
          open={open}
          onOpenChange={setOpen}
          redirect={false}
          transform={cleanupContactForEdit}
          defaultValues={{
            email_jsonb: defaultEmailJsonb,
            phone_jsonb: defaultPhoneJsonb,
          }}
          title={translate("crm.edit_sheet.contact_title")}
        >
          <ContactInputs />
        </EditSheet>
      ) : null}
    </>
  );
};

const ContactRow = ({
  contact,
  columns,
  density,
  handleToggleItem,
}: {
  contact: Contact;
  columns: ContactGridColumn[];
  density: Density;
  handleToggleItem: (id: Identifier, event: MouseEvent) => void;
}) => {
  const translate = useTranslate();
  const { selectedIds } = useListContext<Contact>();
  const name = `${contact.first_name} ${contact.last_name ?? ""}`.trim();

  return (
    <tr
      className={cn(
        "border-b align-middle transition-colors hover:bg-brand-soft/60",
        DENSITY_ROW_CLASS[density],
      )}
    >
      <td className="w-11 p-0">
        <div
          className={cn(
            "flex cursor-pointer items-center justify-center",
            DENSITY_CHECK_CLASS[density],
          )}
          onClick={(e) => handleToggleItem(contact.id, e)}
        >
          <Checkbox
            className="cursor-pointer"
            aria-label={translate("crm.contact_records.select_row", { name })}
            checked={selectedIds.includes(contact.id)}
          />
        </div>
      </td>
      {columns.map((column) => (
        <td
          key={column.key}
          className={cn(
            "min-w-0 break-words px-3",
            density === "compact" ? "py-0.5" : "py-2",
          )}
        >
          {column.key === "name" ? (
            <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <ContactGridCell column={column} contact={contact} />
              </div>
              <ContactRowEditAction contact={contact} />
            </div>
          ) : (
            <ContactGridCell column={column} contact={contact} />
          )}
        </td>
      ))}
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
    selectedIds,
    onToggleItem,
    onSelect,
    onUnselectItems,
  } = useListContext<Contact>();
  const [selecting, setSelecting] = useState(false);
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
            className="flex flex-row items-center py-2 hover:bg-brand-soft/60 transition-colors"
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

  if (error) {
    return <ErrorState error={error} onRetry={() => void refetch()} />;
  }

  const toggleSelecting = () => {
    if (selecting) onUnselectItems();
    setSelecting(!selecting);
  };

  return (
    // overflow-x-clip: the status tooltip of a card never widens the page.
    <div className="divide-y overflow-x-clip">
      {contacts.length > 0 && (
        <div className="flex min-h-11 items-center justify-between gap-2 pb-2">
          <IconAction
            action="select"
            variant="outline"
            className="min-h-11 min-w-11"
            filled={selecting}
            aria-pressed={selecting}
            label={translate(
              selecting
                ? "crm.contact_records.select_mode_done"
                : "crm.contact_records.select_mode",
            )}
            onClick={toggleSelecting}
          />
          {selecting && (
            <IconAction
              action="selectAll"
              className="min-h-11 min-w-11"
              label={translate("crm.contact_records.select_all")}
              onClick={() => onSelect(contacts.map((contact) => contact.id))}
            />
          )}
        </div>
      )}
      {contacts.map((contact) => (
        <RecordContextProvider key={contact.id} value={contact}>
          <ContactItemContentMobile
            contact={contact}
            selection={
              selecting
                ? {
                    checked: selectedIds.includes(contact.id),
                    toggle: () => onToggleItem(contact.id),
                  }
                : undefined
            }
          />
        </RecordContextProvider>
      ))}
      {contacts.length === 0 && (
        <EmptyState title={translate("resources.contacts.empty.title")} />
      )}
    </div>
  );
};

const ContactItemContentMobile = ({
  contact,
  selection,
}: {
  contact: Contact;
  /** Set while the list is in selection mode. */
  selection?: { checked: boolean; toggle: () => void };
}) => {
  const translate = useTranslate();
  const name = `${contact.first_name} ${contact.last_name ?? ""}`.trim();
  const columns = useGridColumns();
  // A card leaves out what is empty (a draft has no organization yet): the
  // fields are still all on the record page.
  const fields = columns.filter(
    (column) => column.key !== "name" && !isReadOnlyCellEmpty(column, contact),
  );
  const showsStatus = !columns.some((column) => column.key === "last_seen");
  const card = (
    <div className="flex min-w-0 flex-1 flex-col gap-1 py-2">
      <div className="flex min-h-11 items-center gap-1">
        <Link
          to={`/contacts/${contact.id}/show`}
          className="flex min-h-11 min-w-0 flex-1 flex-row items-center gap-4 transition-colors hover:bg-muted/50"
        >
          <Avatar />
          <div className="min-w-0 flex-1">
            <div className="flex justify-between gap-2">
              <div className="min-w-0 font-medium">
                <RecordRepresentation />
              </div>
              {showsStatus && <Status status={contact.status} />}
            </div>
            {contact.nb_tasks ? (
              <div className="text-sm text-muted-foreground">
                {translate("crm.common.task_count", {
                  smart_count: contact.nb_tasks,
                })}
              </div>
            ) : null}
          </div>
        </Link>
        <ContactRowEditAction contact={contact} />
      </div>
      {fields.map((column) => (
        <div key={column.key} className="flex items-center gap-3 pl-14">
          <span className="w-24 shrink-0 text-xs text-muted-foreground">
            {translate(column.labelKey)}
          </span>
          <div className="min-w-0 flex-1 break-words text-sm">
            <ContactGridCell column={column} contact={contact} />
          </div>
        </div>
      ))}
    </div>
  );
  if (!selection) return card;
  return (
    <div className="flex items-start">
      <div
        className="flex size-11 shrink-0 cursor-pointer items-center justify-center self-start"
        onClick={selection.toggle}
      >
        <Checkbox
          className="cursor-pointer"
          aria-label={translate("crm.contact_records.select_row", { name })}
          checked={selection.checked}
        />
      </div>
      {card}
    </div>
  );
};
