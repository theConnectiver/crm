import { Server } from "lucide-react";
import { useTranslate } from "ra-core";
import { useSearchParams } from "react-router";
import { AccessDenied } from "../misc/AccessDenied";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { AccountsPanel } from "./AccountsPanel";
import { AliasesSection } from "./AliasesSection";
import { asDomainTab } from "./domainTabs";
import { DomainsTab } from "./DomainsTab";
import { GroupsSection } from "./GroupsSection";
import { ListsSection } from "./ListsSection";
import { OverviewTab } from "./OverviewTab";
import { QueueTab } from "./QueueTab";
import { RolesPanel } from "./RolesPanel";
import { PageHeader, WRAPPING_TABS } from "./serverUi";
import { useAdminAccess } from "./useIsSuperAdmin";

export const SERVER_TABS = [
  "overview",
  "domains",
  "accounts",
  "aliases",
  "queue",
  "roles",
] as const;
export type ServerTab = (typeof SERVER_TABS)[number];
const asTab = (value: string | null): ServerTab =>
  SERVER_TABS.find((tab) => tab === value) ?? "overview";

/**
 * The Serveur screen (Domaines et comptes). Only the super-admin sees it;
 * anyone else is sent back to the dashboard (and the server would answer 403 to
 * every call anyway). The tab, the domain and the domain tab live in the
 * address, so "Ouvrir" in "À traiter" can link to the exact place.
 */
export const AdministrationPage = () => {
  const translate = useTranslate();
  const access = useAdminAccess();
  const [params, setParams] = useSearchParams();
  if (access === "pending") return null;
  if (access === "denied") return <AccessDenied />;

  const tab = asTab(params.get("tab"));
  const go = (next: Record<string, string | null>) => {
    const merged = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value === null) merged.delete(key);
      else merged.set(key, value);
    }
    setParams(merged, { replace: true });
  };

  return (
    <div className="flex max-w-[1180px] flex-col gap-6">
      <PageHeader
        icon={Server}
        title={translate("crm.server.title")}
        subtitle={translate("crm.server.subtitle")}
      />
      <Tabs value={tab} onValueChange={(value) => go({ tab: String(value) })}>
        <TabsList
          aria-label={translate("crm.server.sections")}
          className={WRAPPING_TABS}
        >
          {SERVER_TABS.map((value) => (
            <TabsTrigger key={value} value={value} className="flex-none">
              {translate(`crm.server.tabs.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="overview" className="pt-5">
          <OverviewTab
            onOpen={(target) =>
              target.tab === "domains"
                ? go({
                    tab: "domains",
                    domain: target.domain,
                    dtab: target.dtab,
                  })
                : go({ tab: "queue" })
            }
          />
        </TabsContent>
        <TabsContent value="domains" className="pt-5">
          <DomainsTab
            selected={params.get("domain")}
            tab={asDomainTab(params.get("dtab"))}
            onSelect={(domain) => go({ domain, dtab: null })}
            onTab={(dtab) => go({ dtab })}
          />
        </TabsContent>
        <TabsContent value="accounts" className="pt-5">
          <AccountsPanel />
        </TabsContent>
        <TabsContent value="aliases" className="flex flex-col gap-4 pt-5">
          <AliasesSection />
          <GroupsSection />
          <ListsSection />
        </TabsContent>
        <TabsContent value="queue" className="pt-5">
          <QueueTab />
        </TabsContent>
        <TabsContent value="roles" className="pt-5">
          <RolesPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
};

AdministrationPage.path = "/administration";
