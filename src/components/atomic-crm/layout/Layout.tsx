import { Suspense, type ReactNode } from "react";
import { ErrorBoundary } from "react-error-boundary";
import { useTranslate } from "ra-core";
import { Notification } from "@/components/admin/notification";
import { Error } from "@/components/admin/error";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";

import { DataImportProvider } from "../dataImport/DataImportProvider";
import { useConfigurationLoader } from "../root/useConfigurationLoader";
import { PullToRefresh } from "./PullToRefresh";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";

/**
 * The one shell for every screen width: sidebar (a horizontal row below
 * 760 px), top bar, page. The routes it wraps are the same on desktop and phone.
 */
export const Layout = ({ children }: { children: ReactNode }) => {
  useConfigurationLoader();
  const translate = useTranslate();
  const isMobile = useIsMobile();
  return (
    <DataImportProvider>
      {isMobile ? <PullToRefresh /> : null}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2"
      >
        {translate("crm.shell.skip_to_content")}
      </a>
      <div className="min-h-screen min-[760px]:flex">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          <main id="main-content" className="flex-1 p-6 max-[759px]:p-4">
            <ErrorBoundary FallbackComponent={Error}>
              <Suspense
                fallback={<Skeleton className="h-12 w-12 rounded-full" />}
              >
                {children}
              </Suspense>
            </ErrorBoundary>
          </main>
        </div>
      </div>
      <Notification />
    </DataImportProvider>
  );
};
