import { useEffect, useState } from "react";
import { useInRouterContext, useSearchParams } from "react-router";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { AppearancePanel } from "./AppearancePanel";
import { AutoReplyPanel } from "./AutoReplyPanel";
import { IntakeSwitches } from "./IntakeSwitches";
import { NotificationsPanel } from "./NotificationsPanel";
import { useT } from "./text";
import { ProfilePanel } from "./ProfilePanel";
import { RulesPanel } from "./RulesPanel";
import { SessionsPanel } from "./SessionsPanel";
import {
  createSettingsApi,
  type SettingsAccount,
  type SettingsApi,
} from "./settingsApi";
import { SignaturePanel } from "./SignaturePanel";

const defaultApi = createSettingsApi();

export const SETTINGS_TABS = [
  "profile",
  "signature",
  "auto_reply",
  "rules",
  "appearance",
  "notifications",
  "sessions",
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

const asTab = (value: string | null): SettingsTab =>
  SETTINGS_TABS.find((tab) => tab === value) ?? "profile";

type Props = {
  api?: SettingsApi;
  tab: SettingsTab;
  onTab: (t: SettingsTab) => void;
};

const Screen = ({ api = defaultApi, tab, onTab }: Props) => {
  const t = useT();
  const [accounts, setAccounts] = useState<SettingsAccount[]>();
  const [accountId, setAccountId] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .accounts()
      .then((list) => {
        if (!live) return;
        setAccounts(list);
        setAccountId(list[0]?.accountId ?? "");
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [api]);

  const mailbox = {
    api,
    accounts: accounts ?? [],
    accountId,
    onAccount: setAccountId,
  };
  const withMailbox = (panel: React.ReactNode) =>
    accountId !== "" ? (
      panel
    ) : accounts?.length === 0 ? (
      <p className="py-10 text-center text-[13px] text-muted-foreground">
        {t("no_mailbox")}
      </p>
    ) : null;

  return (
    <div className="flex max-w-[1000px] flex-col gap-5 p-4 md:p-6">
      <h1 className="text-[22px] font-semibold">{t("title")}</h1>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          {t("failed")}
        </p>
      )}
      <Tabs value={tab} onValueChange={(value) => onTab(asTab(String(value)))}>
        <TabsList
          aria-label={t("sections")}
          className="w-full justify-start overflow-x-auto"
        >
          {SETTINGS_TABS.map((value) => (
            <TabsTrigger key={value} value={value} className="flex-none">
              {t(`tabs.${value}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="profile" className="pt-5">
          <ProfilePanel />
        </TabsContent>
        <TabsContent value="signature" className="pt-5">
          {withMailbox(<SignaturePanel {...mailbox} />)}
        </TabsContent>
        <TabsContent value="auto_reply" className="pt-5">
          {withMailbox(<AutoReplyPanel {...mailbox} />)}
        </TabsContent>
        <TabsContent value="rules" className="pt-5">
          {withMailbox(<RulesPanel {...mailbox} />)}
          <IntakeSwitches api={api} />
        </TabsContent>
        <TabsContent value="appearance" className="pt-5">
          <AppearancePanel />
        </TabsContent>
        <TabsContent value="notifications" className="pt-5">
          <NotificationsPanel api={api} />
        </TabsContent>
        <TabsContent value="sessions" className="pt-5">
          <SessionsPanel api={api} />
        </TabsContent>
      </Tabs>
    </div>
  );
};

/** In the app the tab lives in the address (`/settings?tab=rules`), so it can be linked. */
const RoutedScreen = (props: Omit<Props, "tab" | "onTab">) => {
  const [params, setParams] = useSearchParams();
  return (
    <Screen
      {...props}
      tab={asTab(params.get("tab"))}
      onTab={(tab) => setParams({ tab }, { replace: true })}
    />
  );
};

const LocalScreen = (props: Omit<Props, "tab" | "onTab">) => {
  const [tab, setTab] = useState<SettingsTab>("profile");
  return <Screen {...props} tab={tab} onTab={setTab} />;
};

/** The Réglages screen: profile, signature, auto-reply, rules, appearance, sessions. */
export const ReglagesPage = (props: Omit<Props, "tab" | "onTab">) =>
  useInRouterContext() ? (
    <RoutedScreen {...props} />
  ) : (
    <LocalScreen {...props} />
  );

ReglagesPage.path = "/settings";
