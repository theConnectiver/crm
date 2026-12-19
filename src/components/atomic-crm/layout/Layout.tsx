import { lazy, Suspense, type ReactNode } from "react";
import { useTranslate } from "ra-core";
import { Notification } from "@/components/admin/notification";
import { useIsMobile } from "@/hooks/use-mobile";

import { DataImportProvider } from "../dataImport/DataImportProvider";
import { useHubEvents } from "../hub/events/useHubEvents";
import { useConfigurationLoader } from "../root/useConfigurationLoader";
import { PageSkeleton } from "../misc/PageSkeleton";
import { InstallBanner } from "../pwa/InstallApp";
import { PullToRefresh } from "./PullToRefresh";
import { MobileTabBar } from "./MobileTabBar";
import { ScreenErrorBoundary } from "./ScreenErrorBoundary";
import { ShortcutsHelp } from "./ShortcutsHelp";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { useDocumentTitle } from "./useDocumentTitle";
import { useNavigationShortcuts } from "./useNavigationShortcuts";

// Loaded on first use: the card is only needed once a call was started.
const CallResultHost = lazy(() => import("../calls/CallResultCard"));

/**
 * The one shell for every screen width: sidebar (a bottom tab bar below
 * 768 px), top bar, page. The routes it wraps are the same on desktop and phone.
 */
export const Layout = ({ children }: { children: ReactNode }) => {
  useConfigurationLoader();
  // The one event stream of the app: every live count and list reads from it.
  useHubEvents();
  useDocumentTitle();
  useNavigationShortcuts();
  const translate = useTranslate();
  const isMobile = useIsMobile();
  return (
    <DataImportProvider>
      {isMobile ? <PullToRefresh /> : null}
      <a
        href="#main-content"
        // The app routes by hash: following the anchor would replace the
        // route. Move the focus to the page instead and leave the URL alone.
        onClick={(event) => {
          event.preventDefault();
          document.getElementById("main-content")?.focus();
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2"
      >
        {translate("crm.shell.skip_to_content")}
      </a>
      <div className="min-h-dvh md:flex [--top-bar-height:0px] md:[--desktop-top-bar-height:3.25rem] max-md:[--top-bar-height:calc(52px+env(safe-area-inset-top))] max-md:[--tab-bar-height:calc(3.5rem+env(safe-area-inset-bottom))]">
        {isMobile ? null : <Sidebar />}
        <div className="flex min-w-0 flex-1 flex-col max-md:pr-[env(safe-area-inset-right)] max-md:pl-[env(safe-area-inset-left)]">
          <TopBar />
          <main
            id="main-content"
            tabIndex={-1}
            className="flex-1 px-6 pt-4 pb-10 outline-none max-md:p-4 max-md:pt-2 max-md:pb-[calc(var(--tab-bar-height)+1rem)]"
          >
            <InstallBanner />
            <ScreenErrorBoundary>
              <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
            </ScreenErrorBoundary>
          </main>
        </div>
        <Notification />
        <Suspense fallback={null}>
          <CallResultHost />
        </Suspense>
      </div>
      {isMobile ? <MobileTabBar /> : null}
      <ShortcutsHelp />
    </DataImportProvider>
  );
};
