import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useInRouterContext, useSearchParams } from "react-router";

import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

import { IconAction } from "../misc/IconAction";
import { ImportPage } from "../misc/ImportPage";
import { AppearancePanel } from "./AppearancePanel";
import { AutoReplyPanel } from "./AutoReplyPanel";
import { SaveStatus } from "./common";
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

const asTab = (value: string | null): SettingsTab | undefined =>
  SETTINGS_TABS.find((tab) => tab === value);

type Props = {
  api?: SettingsApi;
  /** The open section. On a phone, none means the list of sections. */
  tab?: SettingsTab;
  /** Where the "Importer" row leads; the row is hidden when unset (no router). */
  importTo?: string;
  /** `replace` is false when a phone opens a section from the list (a new history entry). */
  onTab: (tab: SettingsTab | undefined, replace: boolean) => void;
};

/** Shared by every row of the section list: one focus outline, on the row itself. */
const ROW =
  "flex w-full items-center justify-between gap-2 text-left text-sm outline-0 focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-ring";
const DESKTOP_ROW =
  "min-h-10 rounded-md px-3 hover:bg-muted aria-[current=page]:bg-muted aria-[current=page]:font-semibold";
const PHONE_ROW = "min-h-14 border-b text-base";

const Screen = ({ api = defaultApi, tab, importTo, onTab }: Props) => {
  const t = useT();
  const isMobile = useIsMobile();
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

  const renderPanel = (value: SettingsTab): React.ReactNode => {
    switch (value) {
      case "profile":
        return <ProfilePanel />;
      case "signature":
        return withMailbox(<SignaturePanel {...mailbox} />);
      case "auto_reply":
        return withMailbox(<AutoReplyPanel {...mailbox} />);
      case "rules":
        return (
          <>
            {withMailbox(<RulesPanel {...mailbox} />)}
            <IntakeSwitches api={api} />
          </>
        );
      case "appearance":
        return <AppearancePanel />;
      case "notifications":
        return <NotificationsPanel api={api} />;
      case "sessions":
        return <SessionsPanel api={api} />;
    }
  };

  // A computer always shows a section (the profile by default); a phone shows
  // the list until a section is chosen.
  const current = tab ?? (isMobile ? undefined : "profile");
  const rowClass = isMobile ? PHONE_ROW : DESKTOP_ROW;

  return (
    <div className="flex max-w-[1000px] flex-col gap-5 p-4 md:p-6">
      {isMobile && current ? (
        <header className="flex items-center gap-1">
          <IconAction
            action="back"
            className="-ml-2"
            label={t("back")}
            onClick={() => onTab(undefined, true)}
          />
          <h1 className="text-[22px] font-semibold">{t(`tabs.${current}`)}</h1>
        </header>
      ) : (
        <h1 className="text-[22px] font-semibold">{t("title")}</h1>
      )}
      <SaveStatus state={failed ? "failed" : "idle"} />
      <div className="grid gap-6 md:grid-cols-[220px_minmax(0,1fr)]">
        {(!isMobile || current === undefined) && (
          <nav aria-label={t("sections")}>
            <ul className="flex flex-col gap-0.5 max-md:gap-0">
              {SETTINGS_TABS.map((value) => (
                <li key={value}>
                  <button
                    type="button"
                    aria-current={current === value ? "page" : undefined}
                    className={cn(ROW, rowClass)}
                    onClick={() => onTab(value, !isMobile)}
                  >
                    {t(`tabs.${value}`)}
                    {isMobile && (
                      <ChevronRight
                        aria-hidden="true"
                        className="size-5 shrink-0 text-muted-foreground"
                      />
                    )}
                  </button>
                </li>
              ))}
              {importTo && (
                <li className={isMobile ? "mt-6" : "mt-3 border-t pt-3"}>
                  <Link to={importTo} className={cn(ROW, rowClass)}>
                    {t("import")}
                    {isMobile && (
                      <ChevronRight
                        aria-hidden="true"
                        className="size-5 shrink-0 text-muted-foreground"
                      />
                    )}
                  </Link>
                </li>
              )}
            </ul>
          </nav>
        )}
        {current && (
          <section aria-label={t(`tabs.${current}`)} className="min-w-0">
            {renderPanel(current)}
          </section>
        )}
      </div>
    </div>
  );
};

/** In the app the section lives in the address (`/settings?tab=rules`), so it can be linked. */
const RoutedScreen = (props: Omit<Props, "tab" | "onTab" | "importTo">) => {
  const [params, setParams] = useSearchParams();
  return (
    <Screen
      {...props}
      tab={asTab(params.get("tab"))}
      importTo={ImportPage.path}
      onTab={(tab, replace) => setParams(tab ? { tab } : {}, { replace })}
    />
  );
};

const LocalScreen = (props: Omit<Props, "tab" | "onTab" | "importTo">) => {
  const [tab, setTab] = useState<SettingsTab>();
  return <Screen {...props} tab={tab} onTab={(next) => setTab(next)} />;
};

/** The Réglages screen: profile, signature, auto-reply, rules, appearance, notifications, sessions. */
export const ReglagesPage = (
  props: Omit<Props, "tab" | "onTab" | "importTo">,
) =>
  useInRouterContext() ? (
    <RoutedScreen {...props} />
  ) : (
    <LocalScreen {...props} />
  );

ReglagesPage.path = "/settings";
