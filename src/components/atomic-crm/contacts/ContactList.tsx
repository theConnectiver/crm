import jsonExport from "jsonexport/dist";
import { ListErrorState } from "../misc/ErrorState";
import { Suspense, useState } from "react";
import {
  downloadCSV,
  InfiniteListBase,
  useGetIdentity,
  useListContext,
  useTranslate,
  type Exporter,
} from "ra-core";
import { BulkActionsToolbar } from "@/components/admin/bulk-actions-toolbar";
import { BulkDeleteButton } from "@/components/admin/bulk-delete-button";
import { BulkExportButton } from "@/components/admin/bulk-export-button";
import { ExportButton } from "@/components/admin/export-button";
import { List } from "@/components/admin/list";
import { ListPagination } from "@/components/admin/list-pagination";
import { cn } from "@/lib/utils";
import { SelectAllButton } from "@/components/admin/select-all-button";
import { SortButton } from "@/components/admin/sort-button";

import type { Company, Contact, Ownership, Tag } from "../types";
import { BulkMergeButton } from "./BulkMergeButton";
import { BulkTagButton } from "./BulkTagButton";
import { ContactEmpty } from "./ContactEmpty";
import { ContactGridToolbar } from "./ContactGridToolbar";
import { ContactSearchField } from "./ContactSearchField";
import { useNarrowContainer } from "./useNarrowContainer";
import { DataImportButton } from "../dataImport/DataImportButton";
import {
  ContactListContent,
  ContactListContentMobile,
} from "./ContactListContent";
import {
  ContactListFilterSummary,
  ContactListFilter,
} from "./ContactListFilter";
import { TopToolbar } from "../layout/TopToolbar";
import { InfinitePagination } from "../misc/InfinitePagination";
import MobileHeader from "../layout/MobileHeader";
import { MobileContent } from "../layout/MobileContent";
import { PreviewProvider } from "../split/PreviewContext";
import { PreviewPane } from "../split/PreviewPane";
import { ResizableSplit } from "../split/ResizableSplit";
import { lazyScreen } from "../root/lazyPreload";
import { PreviewSkeleton } from "../split/PreviewPane";

const HubPage = lazyScreen(() =>
  import("../hub/HubPage").then((m) => ({ default: m.HubPage })),
);

export const ContactList = () => {
  const { identity } = useGetIdentity();
  const translate = useTranslate();

  if (!identity) return null;

  return (
    <List
      title={translate("resources.contacts.name", { smart_count: 2 })}
      disableBreadcrumb
      actions={<ContactListActions />}
      perPage={25}
      sort={{ field: "last_seen", order: "DESC" }}
      exporter={exporter}
      pagination={null}
    >
      <ContactListLayoutDesktop />
    </List>
  );
};

// The h-14 of MobileHeader, in px.
const MOBILE_HEADER_HEIGHT = 56;

// Below this width (px) the list leaves the two-column table layout.
const NARROW_LIST_WIDTH = 768;

const ContactListLayoutDesktop = () => {
  const { data, isPending, error, filterValues } = useListContext();

  const hasFilters = filterValues && Object.keys(filterValues).length > 0;
  const [row, setRow] = useState<HTMLDivElement | null>(null);
  const narrow = useNarrowContainer(row, NARROW_LIST_WIDTH);

  if (isPending) return null;

  if (error) return <ListErrorState />;

  if (!data?.length && !hasFilters) return <ContactEmpty />;

  const listBody = (split: boolean) => (
    <div
      className={cn(
        "flex flex-col",
        // In the split the list pane fills the screen: the footer sits at its bottom.
        split && "min-h-[calc(100dvh-13rem)]",
      )}
    >
      <div ref={setRow} className="flex flex-1 flex-row gap-8 border-t pt-5">
        {narrow ? null : <ContactListFilter />}
        <div className="min-w-0 flex-1 flex flex-col gap-4">
          {narrow ? (
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <ContactSearchField />
              </div>
              <ContactListFilter sheet />
            </div>
          ) : (
            <ContactSearchField />
          )}
          {narrow ? <ContactListFilterSummary /> : null}
          <ContactGridToolbar />
          {narrow ? <ContactListContentMobile /> : <ContactListContent />}
        </div>
        <BulkActionsToolbar>
          <ContactBulkActionButtons withSelectAll={!narrow} />
        </BulkActionsToolbar>
      </div>
      <div className="sticky bottom-0 z-10 mt-auto bg-background/95 py-2 backdrop-blur">
        <ListPagination />
      </div>
    </div>
  );

  return (
    <PreviewProvider>
      {({ enabled, id, select }) =>
        enabled ? (
          <ResizableSplit
            storageKey="cosmo.split.contacts"
            list={listBody(true)}
            detail={
              id ? (
                <PreviewPane
                  openTo={`/contacts/${id}/show`}
                  onClose={() => select(null)}
                >
                  <Suspense fallback={<PreviewSkeleton />}>
                    <HubPage key={id} id={id} />
                  </Suspense>
                </PreviewPane>
              ) : null
            }
          />
        ) : (
          listBody(false)
        )
      }
    </PreviewProvider>
  );
};

// The card list has its own "select all" in the selection row, so the bar skips it.
const ContactBulkActionButtons = ({
  withSelectAll = true,
}: {
  withSelectAll?: boolean;
}) => (
  // Wrapped so the buttons keep a 44 px target under 768 px and wrap on a phone.
  <div className="flex flex-wrap gap-2 [&_button]:min-h-11 md:[&_button]:min-h-0">
    {withSelectAll ? <SelectAllButton /> : null}
    <BulkTagButton />
    <BulkExportButton />
    <BulkMergeButton />
    <BulkDeleteButton />
  </div>
);

const ContactListActions = () => (
  <TopToolbar className="flex-wrap justify-start whitespace-normal">
    <SortButton fields={["first_name", "last_name", "last_seen"]} />
    <DataImportButton resource="contacts" />
    <ExportButton exporter={exporter} />
  </TopToolbar>
);

export const ContactListMobile = () => {
  const { identity } = useGetIdentity();
  if (!identity) return null;

  return (
    <InfiniteListBase
      perPage={25}
      sort={{ field: "last_seen", order: "DESC" }}
      exporter={exporter}
      queryOptions={{
        onError: () => {
          /* Disable error notification as ContactListLayoutMobile handles it */
        },
      }}
    >
      <ContactListLayoutMobile />
    </InfiniteListBase>
  );
};

const ContactListLayoutMobile = () => {
  const translate = useTranslate();
  const { isPending, data, error, filterValues } = useListContext();

  const hasFilters = filterValues && Object.keys(filterValues).length > 0;

  const isEmpty = !isPending && !error && !data?.length && !hasFilters;
  // The title stays on screen once the list has loaded empty: the screen has
  // one h1 whether it is loading, empty or full, not only while it loads.
  const title = (
    <h1 className="text-xl font-semibold">
      {translate("resources.contacts.name", { smart_count: 2 })}
    </h1>
  );

  if (isEmpty)
    return (
      <div>
        <MobileHeader>{title}</MobileHeader>
        <ContactEmpty reservedHeight={MOBILE_HEADER_HEIGHT} />
      </div>
    );

  return (
    <div>
      <MobileHeader>
        <div className="flex flex-1 items-center justify-between">
          {title}
          <ContactListFilter />
        </div>
      </MobileHeader>
      <MobileContent>
        <ContactSearchField />
        <ContactListFilterSummary />
        <ContactGridToolbar />
        {error ? <ListErrorState /> : <ContactListContentMobile />}
        {!error && (
          <div className="flex justify-center">
            <InfinitePagination />
          </div>
        )}
      </MobileContent>
      <BulkActionsToolbar>
        <ContactBulkActionButtons withSelectAll={false} />
      </BulkActionsToolbar>
    </div>
  );
};

const exporter: Exporter<Contact> = async (records, fetchRelatedRecords) => {
  const companies = await fetchRelatedRecords<Company>(
    records,
    "company_id",
    "companies",
  );
  const tags = await fetchRelatedRecords<Tag>(records, "tags", "tags");

  const contacts = records.map((contact) => {
    const exportedContact = {
      ...contact,
      company:
        contact.company_id != null
          ? companies[contact.company_id].name
          : undefined,
      account_manager: (contact as Contact & Ownership).owner_email,
      tags: contact.tags.map((tagId) => tags[tagId].name).join(", "),
      email_work: contact.email_jsonb?.find((email) => email.type === "Work")
        ?.email,
      email_home: contact.email_jsonb?.find((email) => email.type === "Home")
        ?.email,
      email_other: contact.email_jsonb?.find((email) => email.type === "Other")
        ?.email,
      email_jsonb: JSON.stringify(contact.email_jsonb),
      email_fts: undefined,
      phone_work: contact.phone_jsonb?.find((phone) => phone.type === "Work")
        ?.number,
      phone_home: contact.phone_jsonb?.find((phone) => phone.type === "Home")
        ?.number,
      phone_other: contact.phone_jsonb?.find((phone) => phone.type === "Other")
        ?.number,
      phone_jsonb: JSON.stringify(contact.phone_jsonb),
      phone_fts: undefined,
    };
    delete exportedContact.email_fts;
    delete exportedContact.phone_fts;
    return exportedContact;
  });
  return jsonExport(contacts, {}, (_err: any, csv: string) => {
    downloadCSV(csv, "contacts");
  });
};
