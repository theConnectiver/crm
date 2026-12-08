import { Suspense, useEffect, type ReactNode } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { useTranslate } from "ra-core";
import { Notification } from "@/components/admin/notification";
import { Error } from "@/components/admin/error";
import { useIsMobile } from "@/hooks/use-mobile";

import { DataImportProvider } from "../dataImport/DataImportProvider";
import { useConfigurationLoader } from "../root/useConfigurationLoader";
import { preloadScreens } from "../root/lazyPreload";
import { PageSkeleton } from "../misc/PageSkeleton";
import { PullToRefresh } from "./PullToRefresh";
import { MobileTabBar } from "./MobileTabBar";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { useDocumentTitle } from "./useDocumentTitle";

/**
 * The one shell for every screen width: sidebar (a bottom tab bar below
 * 768 px), top bar, page. The routes it wraps are the same on desktop and phone.
 */
export const Layout = ({ children }: { children: ReactNode }) => {
  useConfigurationLoader();
  useDocumentTitle();
  useEffect(() => {
    const idle =
      window.requestIdleCallback ??
      ((cb: () => void) => window.setTimeout(cb, 200));
    idle(preloadScreens);
  }, []);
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
      <div className="min-h-dvh md:flex max-md:[--tab-bar-height:calc(3.5rem+env(safe-area-inset-bottom))]">
        {isMobile ? null : <Sidebar />}
        <div className="flex min-w-0 flex-1 flex-col max-md:pr-[env(safe-area-inset-right)] max-md:pl-[env(safe-area-inset-left)]">
          <TopBar />
          <main
            id="main-content"
            tabIndex={-1}
            className="flex-1 px-6 pt-4 pb-10 outline-none max-md:p-4 max-md:pt-2 max-md:pb-[calc(var(--tab-bar-height)+1rem)]"
          >
            <ErrorBoundary FallbackComponent={Error}>
              <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
            </ErrorBoundary>
          </main>
        </div>
        <Notification />
      </div>
      {isMobile ? <MobileTabBar /> : null}
    </DataImportProvider>
  );
};
