import { useGetIdentity, useGetOne } from "ra-core";
import { useEffect, useState } from "react";
import {
  Bell,
  Bot,
  Clock,
  FileInput,
  Monitor,
  Palette,
  PenTool,
  Plug,
  User,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { Link, useInRouterContext, useSearchParams } from "react-router";

import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

import { IosInstallSheet } from "../pwa/InstallApp";
import { useInstallEntry } from "../pwa/useInstallEntry";
import { PageShell } from "../layout/PageShell";
import { ActionGlyph, IconAction } from "../misc/IconAction";
import { ImportPage } from "../misc/ImportPage";
import { createAiAccessApi } from "../ai-access/aiAccessApi";
import { KillSwitchPanel } from "./KillSwitchPanel";
import { GrantsPanel } from "../ai-access/GrantsPanel";
import { AppearancePanel } from "./AppearancePanel";
import { AssistantPanel } from "./AssistantPanel";
import { createAssistantApi } from "./assistantApi";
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
import { IconChip, ScreenHeader, Tile } from "./Tile";

const defaultApi = createSettingsApi();
const aiApi = createAiAccessApi();
const assistantApi = createAssistantApi();

export const SETTINGS_TABS = [
  "profile",
  "signature",
  "auto_reply",
  "rules",
  "appearance",
  "notifications",
  "sessions",
  "connected_apps",
  "assistant",
] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

const TAB_ICONS: Record<SettingsTab, LucideIcon> = {
  profile: User,
  signature: PenTool,
  auto_reply: Clock,
  rules: Workflow,
  appearance: Palette,
  notifications: Bell,
  sessions: Monitor,
  connected_apps: Plug,
  assistant: Bot,
};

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
  "min-h-11 rounded-xl px-2 font-medium text-muted-foreground transition-colors duration-(--dur-fast) hover:bg-muted hover:text-foreground aria-[current=page]:bg-brand-soft aria-[current=page]:text-brand-strong";
const PHONE_ROW = "min-h-14 gap-3 rounded-xl px-2 text-base hover:bg-muted";

/** The icon alone at rest; the tinted chip marks the open section only. */
const RowGlyph = ({
  icon: Icon,
  active = false,
}: {
  icon: LucideIcon;
  active?: boolean;
}) =>
  active ? (
    <IconChip icon={Icon} className="size-8 rounded-lg [&_svg]:size-4" />
  ) : (
    <span
      aria-hidden="true"
      className="flex size-8 shrink-0 items-center justify-center"
    >
      <Icon className="size-4" />
    </span>
  );

const Screen = ({ api = defaultApi, tab, importTo, onTab }: Props) => {
  const t = useT();
  const isMobile = useIsMobile();
  const install = useInstallEntry();
  const [accounts, setAccounts] = useState<SettingsAccount[]>();
  const [accountId, setAccountId] = useState("");
  const [failed, setFailed] = useState(false);
  const { data: identity } = useGetIdentity();
  const { data: user } = useGetOne(
    "sales",
    { id: identity?.id },
    { enabled: identity?.id !== undefined },
  );
  // The assistant settings are for the super-admin only (the server enforces it too).
  const tabs = SETTINGS_TABS.filter(
    (value) => value !== "assistant" || user?.role === "super-admin",
  );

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
      case "connected_apps":
        return (
          <>
            <GrantsPanel api={aiApi} />
            <KillSwitchPanel api={api} />
          </>
        );
      case "assistant":
        return tabs.includes("assistant") ? (
          <AssistantPanel api={assistantApi} />
        ) : null;
    }
  };

  // A computer always shows a section (the profile by default); a phone shows
  // the list until a section is chosen.
  const current = tab ?? (isMobile ? undefined : "profile");
  const rowClass = isMobile ? PHONE_ROW : DESKTOP_ROW;

  return (
    <PageShell className="flex flex-col gap-6 py-4 md:py-6">
      {isMobile && current ? (
        <header className="flex items-center gap-1">
          <IconAction
            action="back"
            className="-ml-2"
            label={t("back")}
            onClick={() => onTab(undefined, true)}
          />
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">
            {t(`tabs.${current}`)}
          </h1>
        </header>
      ) : (
        <ScreenHeader title={t("title")} />
      )}
      <SaveStatus state={failed ? "failed" : "idle"} />
      {/* 238 px = the 220 px sections list + the tile's 8 px padding and 1 px border on each side. */}
      <div className="grid items-start gap-4 md:grid-cols-[238px_minmax(0,1fr)] md:gap-6">
        {(!isMobile || current === undefined) && (
          <Tile
            className="p-2 md:sticky md:top-4 max-md:p-2"
            data-slot="settings-nav"
          >
            <nav aria-label={t("sections")}>
              <ul className="flex flex-col gap-0.5">
                {tabs.map((value) => (
                  <li key={value}>
                    <button
                      type="button"
                      aria-current={current === value ? "page" : undefined}
                      className={cn(ROW, rowClass)}
                      onClick={() => onTab(value, !isMobile)}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <RowGlyph
                          icon={TAB_ICONS[value]}
                          active={current === value}
                        />
                        {t(`tabs.${value}`)}
                      </span>
                      {isMobile && (
                        <ActionGlyph
                          action="nextPeriod"
                          className="size-5 shrink-0 text-muted-foreground"
                        />
                      )}
                    </button>
                  </li>
                ))}
                {install.available && (
                  <li>
                    <button
                      type="button"
                      className={cn(ROW, rowClass)}
                      onClick={install.run}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <span
                          aria-hidden="true"
                          className="flex size-8 shrink-0 items-center justify-center"
                        >
                          <ActionGlyph action="download" className="size-4" />
                        </span>
                        {t("install")}
                      </span>
                    </button>
                  </li>
                )}
                {importTo && (
                  <li className="mt-1 border-t border-border/60 pt-1">
                    <Link to={importTo} className={cn(ROW, rowClass)}>
                      <span className="flex min-w-0 items-center gap-3">
                        <RowGlyph icon={FileInput} />
                        {t("import")}
                      </span>
                      {isMobile && (
                        <ActionGlyph
                          action="nextPeriod"
                          className="size-5 shrink-0 text-muted-foreground"
                        />
                      )}
                    </Link>
                  </li>
                )}
              </ul>
            </nav>
          </Tile>
        )}
        {current && (
          <Tile
            role="region"
            aria-label={t(`tabs.${current}`)}
            className="min-w-0"
          >
            {renderPanel(current)}
          </Tile>
        )}
      </div>
      <IosInstallSheet
        open={install.sheetOpen}
        onOpenChange={install.setSheetOpen}
      />
    </PageShell>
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
