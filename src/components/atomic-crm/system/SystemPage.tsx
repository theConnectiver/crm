import { useState } from "react";
import { useInRouterContext, useSearchParams } from "react-router";
import { AccessDenied } from "../misc/AccessDenied";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { ShieldCheck } from "lucide-react";
import { PageHeader } from "../admin/serverUi";
import { useAdminAccess } from "../admin/useIsSuperAdmin";
import { AntispamPanel } from "./AntispamPanel";
import { CertificatesPanel } from "./CertificatesPanel";
import { useSystemText } from "./hooks";
import { LogsPanel } from "./LogsPanel";
import { ReportsPanel } from "./ReportsPanel";
import { VitalsPanel } from "./VitalsPanel";
import { SystemApiContext, type SystemApi } from "./systemApi";

// Backups are not offered: Stalwart 1.2.1 has no administration object for them
// (see SV-System), and a control the server cannot serve is not drawn.
export const SYSTEM_TABS = [
  "reports",
  "antispam",
  "logs",
  "certificates",
  "vitals",
] as const;
export type SystemTab = (typeof SYSTEM_TABS)[number];

const TAB_LABELS: Record<SystemTab, string> = {
  reports: "Reports",
  antispam: "Antispam",
  logs: "Logs",
  certificates: "Certificates",
  vitals: "Web Vitals",
};

const asTab = (value: string | null): SystemTab =>
  SYSTEM_TABS.find((tab) => tab === value) ?? "reports";

type Props = {
  tab: SystemTab;
  onTab: (tab: SystemTab) => void;
};

const SystemTabs = ({ tab, onTab }: Props) => {
  const t = useSystemText();
  return (
    <div className="flex max-w-[1180px] flex-col gap-6 p-4 md:p-6">
      <PageHeader
        icon={ShieldCheck}
        title={t("title", "Antispam and system")}
        subtitle={t(
          "subtitle",
          "Reports, filtering, logs, certificates and Web Vitals of the mail server.",
        )}
      />
      <Tabs value={tab} onValueChange={(value) => onTab(asTab(String(value)))}>
        <TabsList
          aria-label={t("sections", "Sections")}
          className="w-full justify-start max-md:h-auto! max-md:flex-wrap"
        >
          {SYSTEM_TABS.map((value) => (
            <TabsTrigger
              key={value}
              value={value}
              className="flex-none max-md:flex-auto"
            >
              {t(`tabs.${value}`, TAB_LABELS[value])}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="reports" className="pt-5">
          <ReportsPanel />
        </TabsContent>
        <TabsContent value="antispam" className="pt-5">
          <AntispamPanel />
        </TabsContent>
        <TabsContent value="logs" className="pt-5">
          <LogsPanel />
        </TabsContent>
        <TabsContent value="certificates" className="pt-5">
          <CertificatesPanel />
        </TabsContent>
        <TabsContent value="vitals" className="pt-5">
          <VitalsPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
};

/** The tab lives in the address (`/system?tab=logs`), so it can be linked. */
const RoutedTabs = () => {
  const [params, setParams] = useSearchParams();
  return (
    <SystemTabs
      tab={asTab(params.get("tab"))}
      onTab={(tab) => setParams({ tab }, { replace: true })}
    />
  );
};

const Tabbed = () => {
  const routed = useInRouterContext();
  const [tab, setTab] = useState<SystemTab>("reports");
  return routed ? <RoutedTabs /> : <SystemTabs tab={tab} onTab={setTab} />;
};

/**
 * The Antispam and system module. Only the super-admin sees it; anyone else is
 * sent back to the dashboard (and the server answers 403 to every call anyway).
 */
export const SystemPage = ({ api }: { api?: SystemApi }) => {
  const access = useAdminAccess();
  if (access === "pending") return null;
  if (access === "denied") return <AccessDenied />;
  return (
    <SystemApiContext.Provider value={api}>
      <Tabbed />
    </SystemApiContext.Provider>
  );
};

SystemPage.path = "/system";
