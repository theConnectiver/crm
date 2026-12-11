import { useMutation } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  InfiniteListBase,
  ShowBase,
  useDataProvider,
  useNotify,
  useRecordContext,
  useRedirect,
  useRefresh,
  useTranslate,
  useUpdate,
} from "ra-core";
import { DeleteButton } from "@/components/admin/delete-button";
import { EditButton } from "@/components/admin/edit-button";
import { ReferenceArrayField } from "@/components/admin/reference-array-field";
import { ReferenceField } from "@/components/admin/reference-field";
import { Badge } from "@/components/ui/badge";
import { IconAction } from "../misc/IconAction";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { TextField } from "@/components/admin/text-field";

import { CompanyAvatar } from "../companies/CompanyAvatar";
import { NoteCreate } from "../notes/NoteCreate";
import { NotesIterator } from "../notes/NotesIterator";
import type { Deal } from "../types";
import { ContactList } from "./ContactList";
import {
  findDealLabel,
  formatDealAmount,
  formatDealCategories,
  formatISODateString,
  isPastISODate,
  toISODateOnly,
} from "./dealUtils";
import {
  useDealCategories,
  useDealMoney,
  useDealStages,
} from "./useDealPipeline";
import { dealDialogClass, useNeutralDialogFocus } from "./dealDialog";
import { Suspense } from "react";
import { DealAppointments } from "./DealAppointments";
import { DealQuotes, SequenceEnrollments } from "../root/lazyScreens";

export const DealShow = ({ open, id }: { open: boolean; id?: string }) => {
  const redirect = useRedirect();
  const { ref, initialFocus } = useNeutralDialogFocus();
  const handleClose = () => {
    redirect("list", "deals");
  };

  return (
    <Dialog open={open} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent
        ref={ref}
        initialFocus={initialFocus}
        className={dealDialogClass}
      >
        {id ? (
          <ShowBase id={id}>
            <DealShowContent />
          </ShowBase>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

/** The same record, drawn in the side pane of the board (no dialog around it). */
export const DealShowPanel = ({ id }: { id: string }) => (
  <ShowBase id={id}>
    <DealShowContent asPanel />
  </ShowBase>
);

// One label above one value; the grid of facts has no frame.
const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-0.5">
    <dt className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
      {label}
    </dt>
    <dd className="min-w-0 text-sm">{children}</dd>
  </div>
);

const DealShowContent = ({ asPanel = false }: { asPanel?: boolean }) => {
  const translate = useTranslate();
  const { stages } = useDealStages();
  const categories = useDealCategories();
  const { currency, locale } = useDealMoney();
  const record = useRecordContext<Deal>();
  if (!record) return null;
  const closingDate = record.expected_closing_date;
  const closingDay = toISODateOnly(closingDate);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2 pr-14">
        <div className="flex min-w-0 items-center gap-3 max-md:[&_a]:inline-flex max-md:[&_a]:min-h-[44px] max-md:[&_a]:min-w-[44px] max-md:[&_a]:items-center max-md:[&_a]:justify-center">
          <ReferenceField
            source="company_id"
            reference="companies"
            link="show"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center"
          >
            <CompanyAvatar />
          </ReferenceField>
          <div className="flex min-w-0 flex-col gap-0.5">
            {asPanel ? (
              <h2 className="min-w-0 text-[22px] leading-7 font-semibold tracking-tight">
                {record.name}
              </h2>
            ) : (
              <DialogTitle className="min-w-0 text-[22px] leading-7 font-semibold tracking-tight">
                {record.name}
              </DialogTitle>
            )}
            <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <span className="font-semibold text-foreground tabular-nums">
                {formatDealAmount(record.amount, currency, locale)}
              </span>
              <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand-strong">
                {findDealLabel(stages, record.stage) ?? record.stage}
              </span>
            </p>
          </div>
        </div>
        <div className="flex gap-2 max-md:[&_a]:min-h-[44px] max-md:[&_button]:min-h-[44px]">
          {record.archived_at ? (
            <>
              <UnarchiveButton record={record} />
              <DeleteButton />
            </>
          ) : (
            <>
              <ArchiveButton record={record} />
              <EditButton />
            </>
          )}
        </div>
      </div>

      {record.archived_at ? (
        <p className="text-sm font-semibold text-muted-foreground">
          {translate("resources.deals.archived.title")}
        </p>
      ) : null}

      <dl className="grid grid-cols-1 gap-x-8 gap-y-4 border-t border-border pt-5 sm:grid-cols-2">
        <Fact label={translate("resources.deals.fields.expected_closing_date")}>
          <span className="flex items-center gap-2">
            <span>
              {closingDate == null
                ? translate("resources.deals.no_closing_date")
                : ((closingDay && formatISODateString(closingDay, locale)) ??
                  translate("resources.deals.invalid_date"))}
            </span>
            {isPastISODate(closingDay) ? (
              <Badge variant="destructive">
                {translate("crm.common.past")}
              </Badge>
            ) : null}
          </span>
        </Fact>
        {record.owner_id != null && (
          <Fact label={translate("crm.ownership.owner")}>
            <ReferenceField
              source="owner_id"
              reference="users"
              link={false}
              empty={null}
            >
              <TextField source="email" />
            </ReferenceField>
          </Fact>
        )}
        {record.organization_id != null && (
          <Fact label={translate("crm.ownership.organization")}>
            <ReferenceField
              source="organization_id"
              reference="organizations"
              link={false}
              empty={null}
            />
          </Fact>
        )}
        {!!record.categories?.length && (
          <Fact label={translate("resources.deals.fields.categories")}>
            {formatDealCategories(categories, record.categories)}
          </Fact>
        )}
      </dl>

      {!!record.contact_ids?.length && (
        <section className="flex flex-col gap-1 border-t border-border pt-5">
          <h2 className="text-xs font-semibold text-muted-foreground">
            {translate("resources.deals.fields.contact_ids")}
          </h2>
          <ReferenceArrayField
            source="contact_ids"
            reference="contacts_summary"
          >
            <ContactList />
          </ReferenceArrayField>
        </section>
      )}

      {record.description && (
        <section className="flex flex-col gap-1 border-t border-border pt-5 whitespace-pre-line">
          <h2 className="text-xs font-semibold text-muted-foreground">
            {translate("resources.deals.fields.description")}
          </h2>
          <p className="text-sm leading-6">{record.description}</p>
        </section>
      )}

      <DealAppointments dealId={Number(record.id)} />

      <Suspense fallback={null}>
        <DealQuotes dealId={Number(record.id)} />
      </Suspense>

      <Suspense fallback={null}>
        <SequenceEnrollments target={{ dealId: Number(record.id) }} />
      </Suspense>

      <section className="border-t border-border pt-5 max-md:[&_button]:min-h-[44px] max-md:[&_a:has([data-slot=avatar])]:inline-flex max-md:[&_a:has([data-slot=avatar])]:min-h-[44px] max-md:[&_a:has([data-slot=avatar])]:min-w-[44px] max-md:[&_a:has([data-slot=avatar])]:items-center max-md:[&_a:has([data-slot=avatar])]:justify-center">
        <InfiniteListBase
          resource="deal_notes"
          filter={{ deal_id: record.id }}
          sort={{ field: "date", order: "DESC" }}
          perPage={25}
          disableSyncWithLocation
          storeKey={false}
          empty={<NoteCreate reference={"deals"} />}
        >
          <NotesIterator reference="deals" />
        </InfiniteListBase>
      </section>
    </div>
  );
};

const ArchiveButton = ({ record }: { record: Deal }) => {
  const translate = useTranslate();
  const [update] = useUpdate();
  const redirect = useRedirect();
  const notify = useNotify();
  const refresh = useRefresh();
  const handleClick = () => {
    update(
      "deals",
      {
        id: record.id,
        data: { archived_at: new Date().toISOString() },
        previousData: record,
      },
      {
        onSuccess: () => {
          redirect("list", "deals");
          notify("resources.deals.archived.success", {
            type: "info",
            undoable: false,
          });
          refresh();
        },
        onError: () => {
          notify("resources.deals.archived.error", {
            type: "error",
          });
        },
      },
    );
  };

  return (
    <IconAction
      action="archive"
      variant="outline"
      label={translate("resources.deals.archived.action")}
      onClick={handleClick}
    />
  );
};

const UnarchiveButton = ({ record }: { record: Deal }) => {
  const translate = useTranslate();
  const dataProvider = useDataProvider();
  const redirect = useRedirect();
  const notify = useNotify();
  const refresh = useRefresh();

  const { mutate } = useMutation({
    mutationFn: () => dataProvider.unarchiveDeal(record),
    onSuccess: () => {
      redirect("list", "deals");
      notify("resources.deals.unarchived.success", {
        type: "info",
        undoable: false,
      });
      refresh();
    },
    onError: () => {
      notify("resources.deals.unarchived.error", {
        type: "error",
      });
    },
  });

  const handleClick = () => {
    mutate();
  };

  return (
    <IconAction
      action="unarchive"
      variant="outline"
      label={translate("resources.deals.unarchived.action")}
      onClick={handleClick}
    />
  );
};
