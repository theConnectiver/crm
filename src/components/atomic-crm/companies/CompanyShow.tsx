import { useState } from "react";
import { Users } from "lucide-react";
import { EmptyState } from "../misc/EmptyState";
import { IconActionLink } from "../misc/IconAction";
import { ReferenceManyField } from "@/components/admin/reference-many-field";
import { SortButton } from "@/components/admin/sort-button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  RecordContextProvider,
  ShowBase,
  type ShowBaseProps,
  useListContext,
  useLocaleState,
  useRecordContext,
  useShowContext,
  useTranslate,
} from "ra-core";
import {
  Link,
  Link as RouterLink,
  useLocation,
  useMatch,
  useNavigate,
} from "react-router";

import { useIsMobile } from "@/hooks/use-mobile";
import { ActivityLog } from "../activity/ActivityLog";
import { Avatar } from "../contacts/Avatar";
import { TagsList } from "../contacts/TagsList";
import { findDealLabel, formatDealCategories } from "../deals/dealUtils";
import { useDealStages } from "../deals/useDealPipeline";
import { MobileContent } from "../layout/MobileContent";
import MobileHeader from "../layout/MobileHeader";
import { MobileBackButton } from "../misc/MobileBackButton";
import { formatRelativeDate } from "../misc/RelativeDate";
import { Status } from "../misc/Status";
import { useSectorLabel } from "./useSectorLabel";
import { useConfigurationContext } from "../root/ConfigurationContext";
import type { Company, Contact, Deal } from "../types";
import {
  AdditionalInfo,
  AddressInfo,
  CompanyAside,
  CompanyInfo,
  ContextInfo,
} from "./CompanyAside";
import { CompanyActions } from "./CompanyActions";
import { CompanyAvatar } from "./CompanyAvatar";
import { CompanyHubPanel } from "./CompanyHubPanel";
import { CompanyContactsMobile } from "./CompanyContactsMobile";

export const CompanyShow = ({
  embedded = false,
  ...props
}: ShowBaseProps & {
  /** Drawn in the side pane of the list: one column, tabs kept in place. */
  embedded?: boolean;
} = {}) => {
  const isMobile = useIsMobile();

  return (
    <ShowBase {...props}>
      {isMobile ? (
        <CompanyShowContentMobile />
      ) : (
        <CompanyShowContent embedded={embedded} />
      )}
    </ShowBase>
  );
};

const CompanyHeader = ({
  record,
  bare = false,
}: {
  record: Company;
  /** Drawn without its own surface, inside a tile that already has one. */
  bare?: boolean;
}) => {
  const { companySectors } = useConfigurationContext();
  const labelOf = useSectorLabel();
  const sector = companySectors.find((s) => s.value === record.sector);
  return (
    <div
      className={
        bare
          ? "flex flex-wrap items-center gap-4"
          : "flex flex-wrap items-center gap-4 rounded-2xl border border-border/60 bg-card p-5 shadow-xs"
      }
    >
      <CompanyAvatar width={56} height={56} />
      <div className="min-w-0 flex-1">
        <h1 className="break-words text-[28px] font-semibold leading-tight tracking-tight max-md:text-[22px]">
          {record.name}
        </h1>
        {sector ? (
          <span className="mt-1.5 inline-flex items-center rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-medium text-brand-strong">
            {labelOf(sector)}
          </span>
        ) : null}
      </div>
      <CompanyActions />
    </div>
  );
};

const CompanyShowContentMobile = () => {
  const translate = useTranslate();
  const { record, isPending } = useShowContext<Company>();
  if (isPending || !record) return null;

  return (
    <>
      <MobileHeader>
        <MobileBackButton to="/" />
        <div className="flex flex-1">
          <Link to="/" className="inline-flex min-h-11 items-center">
            <span className="text-xl font-semibold">
              {translate("resources.companies.forcedCaseName")}
            </span>
          </Link>
        </div>
      </MobileHeader>

      <MobileContent>
        <div className="mb-4">
          <CompanyHeader record={record} />
        </div>
        <div className="flex flex-col gap-4 pb-2">
          <CompanyInfo record={record} />
          <CompanyHubPanel companyId={record.id as number} />
          <CompanyContactsMobile record={record} />
          <AddressInfo record={record} />
          <ContextInfo record={record} />
          <AdditionalInfo record={record} />
        </div>
      </MobileContent>
    </>
  );
};

const CompanyShowContent = ({ embedded }: { embedded: boolean }) => {
  const translate = useTranslate();
  const { record, isPending } = useShowContext<Company>();
  const navigate = useNavigate();

  // Get tab from URL or default to "activity"
  const tabMatch = useMatch("/companies/:id/show/:tab");
  const [localTab, setLocalTab] = useState("activity");
  const currentTab = embedded ? localTab : tabMatch?.params?.tab || "activity";

  const handleTabChange = (value: string) => {
    if (value === currentTab) return;
    if (embedded) {
      setLocalTab(value);
      return;
    }
    if (value === "activity") {
      navigate(`/companies/${record?.id}/show`);
      return;
    }
    navigate(`/companies/${record?.id}/show/${value}`);
  };

  if (isPending || !record) return null;

  return (
    <div
      className={
        embedded
          ? "flex flex-col gap-6 pb-2"
          : "flex flex-col gap-6 pb-2 lg:flex-row"
      }
    >
      <section className="min-w-0 flex-1">
        <div className="rounded-2xl border border-border/60 bg-card p-5 shadow-xs">
          <div className="mb-4">
            <CompanyHeader record={record} bare />
          </div>
          <Tabs defaultValue={currentTab} onValueChange={handleTabChange}>
            <TabsList className="w-full justify-start rounded-xl [&_[data-slot=tabs-indicator]]:bg-brand">
              <TabsTrigger value="activity" className="flex-none">
                {translate("crm.common.activity")}
              </TabsTrigger>
              <TabsTrigger value="contacts" className="flex-none">
                {record.nb_contacts === 0
                  ? translate("resources.companies.no_contacts")
                  : translate("resources.companies.nb_contacts", {
                      smart_count: record.nb_contacts ?? 0,
                    })}
              </TabsTrigger>
              {record.nb_deals ? (
                <TabsTrigger value="deals" className="flex-none">
                  {translate("resources.companies.nb_deals", {
                    smart_count: record.nb_deals ?? 0,
                  })}
                </TabsTrigger>
              ) : null}
            </TabsList>
            <TabsContent value="activity" className="pt-2">
              <CompanyHubPanel companyId={record.id as number} />
              <ActivityLog companyId={record.id} context="company" />
            </TabsContent>
            <TabsContent value="contacts">
              {record.nb_contacts ? (
                <ReferenceManyField
                  reference="contacts_summary"
                  target="company_id"
                  sort={{ field: "last_name", order: "ASC" }}
                >
                  <div className="flex flex-col gap-4">
                    <div className="mt-1 flex flex-row justify-end space-x-2">
                      {!!record.nb_contacts && (
                        <SortButton
                          fields={["last_name", "first_name", "last_seen"]}
                        />
                      )}
                      <CreateRelatedContactButton />
                    </div>
                    <ContactsIterator />
                  </div>
                </ReferenceManyField>
              ) : (
                <EmptyState
                  icon={Users}
                  title={translate("resources.companies.no_contacts")}
                  action={{
                    action: "newContact",
                    label: translate("resources.contacts.action.add"),
                    onClick: () =>
                      navigate("/contacts/create", {
                        state: { record: { company_id: record.id } },
                      }),
                  }}
                />
              )}
            </TabsContent>
            <TabsContent value="deals">
              {record.nb_deals ? (
                <ReferenceManyField
                  reference="deals"
                  target="company_id"
                  sort={{ field: "name", order: "ASC" }}
                >
                  <DealsIterator />
                </ReferenceManyField>
              ) : null}
            </TabsContent>
          </Tabs>
        </div>
      </section>
      <CompanyAside />
    </div>
  );
};

const ContactsIterator = () => {
  const translate = useTranslate();
  const [locale = "en"] = useLocaleState();
  const location = useLocation();
  const { data: contacts, error, isPending } = useListContext<Contact>();

  if (isPending || error) return null;

  return (
    <div className="pt-0">
      {contacts.map((contact) => (
        <RecordContextProvider key={contact.id} value={contact}>
          <div className="p-0 text-sm">
            <RouterLink
              to={`/contacts/${contact.id}/show`}
              state={{ from: location.pathname }}
              className="flex items-center justify-between rounded-xl px-3 py-2.5 transition-colors hover:bg-muted/60"
            >
              <div className="mr-4">
                <Avatar />
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-medium">
                  {`${contact.first_name} ${contact.last_name}`}
                </div>
                <div className="text-sm text-muted-foreground">
                  {contact.title}
                  {contact.nb_tasks
                    ? ` - ${translate("crm.common.task_count", {
                        smart_count: contact.nb_tasks ?? 0,
                      })}`
                    : ""}
                  &nbsp; &nbsp;
                  <TagsList />
                </div>
              </div>
              {contact.last_seen && (
                <div className="text-right">
                  <div className="text-sm text-muted-foreground">
                    {translate("crm.common.last_activity_with_date", {
                      date: formatRelativeDate(contact.last_seen, locale),
                    })}{" "}
                    <Status status={contact.status} />
                  </div>
                </div>
              )}
            </RouterLink>
          </div>
        </RecordContextProvider>
      ))}
    </div>
  );
};

const CreateRelatedContactButton = () => {
  const translate = useTranslate();
  const company = useRecordContext<Company>();
  return (
    <IconActionLink
      action="newContact"
      variant="outline"
      to="/contacts/create"
      state={company ? { record: { company_id: company.id } } : undefined}
      label={translate("resources.contacts.action.add")}
    />
  );
};

const DealsIterator = () => {
  const translate = useTranslate();
  const [locale = "fr"] = useLocaleState();
  const { data: deals, error, isPending } = useListContext<Deal>();
  const { dealCategories, currency } = useConfigurationContext();
  const { stages: dealStages } = useDealStages();
  if (isPending || error) return null;
  return (
    <div>
      <div>
        {deals.map((deal) => (
          <div key={deal.id} className="p-0 text-sm">
            <RouterLink
              to={`/deals/${deal.id}/show`}
              className="flex items-center justify-between rounded-xl px-3 py-2.5 transition-colors hover:bg-muted/60"
            >
              <div className="flex-1 min-w-0">
                <div className="font-medium">{deal.name}</div>
                <div className="text-sm text-muted-foreground">
                  {findDealLabel(dealStages, deal.stage)},{" "}
                  {deal.amount.toLocaleString(locale, {
                    notation: "compact",
                    style: "currency",
                    currency,
                    currencyDisplay: "narrowSymbol",
                    minimumSignificantDigits: 3,
                  })}
                  {deal.categories?.length
                    ? `, ${formatDealCategories(dealCategories, deal.categories)}`
                    : ""}
                </div>
              </div>
              <div className="text-right">
                <div className="text-sm text-muted-foreground">
                  {translate("crm.common.last_activity_with_date", {
                    date: formatRelativeDate(deal.updated_at, locale),
                  })}{" "}
                </div>
              </div>
            </RouterLink>
          </div>
        ))}
      </div>
    </div>
  );
};
