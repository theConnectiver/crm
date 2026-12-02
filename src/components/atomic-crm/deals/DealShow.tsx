import { useMutation } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Archive, ArchiveRestore } from "lucide-react";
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
import { Button } from "@/components/ui/button";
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
  isISODateString,
} from "./dealUtils";
import {
  useDealCategories,
  useDealMoney,
  useDealStages,
} from "./useDealPipeline";
import { dealDialogClass } from "./dealDialog";

export const DealShow = ({ open, id }: { open: boolean; id?: string }) => {
  const redirect = useRedirect();
  const handleClose = () => {
    redirect("list", "deals");
  };

  return (
    <Dialog open={open} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className={dealDialogClass}>
        {id ? (
          <ShowBase id={id}>
            <DealShowContent />
          </ShowBase>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

// One label above one value; the grid of facts has no frame.
const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex min-w-0 flex-col gap-0.5">
    <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
    <dd className="min-w-0 text-sm">{children}</dd>
  </div>
);

const DealShowContent = () => {
  const translate = useTranslate();
  const { stages } = useDealStages();
  const categories = useDealCategories();
  const { currency, locale } = useDealMoney();
  const record = useRecordContext<Deal>();
  if (!record) return null;
  const closingDate = record.expected_closing_date;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2 pr-10">
        <div className="flex min-w-0 items-center gap-3 max-md:[&_a]:inline-flex max-md:[&_a]:min-h-[44px] max-md:[&_a]:min-w-[44px] max-md:[&_a]:items-center max-md:[&_a]:justify-center">
          <ReferenceField
            source="company_id"
            reference="companies"
            link="show"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center"
          >
            <CompanyAvatar />
          </ReferenceField>
          <DialogTitle className="min-w-0 text-[22px] font-semibold">
            {record.name}
          </DialogTitle>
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
        <Fact label={translate("resources.deals.fields.stage")}>
          {findDealLabel(stages, record.stage) ?? record.stage}
        </Fact>
        <Fact label={translate("resources.deals.fields.amount")}>
          {formatDealAmount(record.amount, currency, locale)}
        </Fact>
        <Fact label={translate("resources.deals.fields.expected_closing_date")}>
          <span className="flex items-center gap-2">
            <span>
              {closingDate == null
                ? translate("resources.deals.no_closing_date")
                : (formatISODateString(closingDate, locale) ??
                  translate("resources.deals.invalid_date"))}
            </span>
            {isISODateString(closingDate) &&
            new Date(closingDate) < new Date() ? (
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
    <Button
      onClick={handleClick}
      size="sm"
      variant="outline"
      className="flex h-[44px] items-center gap-2 md:h-10"
    >
      <Archive className="w-4 h-4" />
      {translate("resources.deals.archived.action")}
    </Button>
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
    <Button
      onClick={handleClick}
      size="sm"
      variant="outline"
      className="flex h-[44px] items-center gap-2 md:h-10"
    >
      <ArchiveRestore className="w-4 h-4" />
      {translate("resources.deals.unarchived.action")}
    </Button>
  );
};
