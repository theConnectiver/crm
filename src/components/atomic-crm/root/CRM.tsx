import type {
  CoreAdminProps,
  AuthProvider,
  DashboardComponent,
  LayoutComponent,
} from "ra-core";
import { CustomRoutes, localStorageStore, Resource } from "ra-core";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Route } from "react-router";
import { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { Admin } from "@/components/admin/admin";

import { AccessDenied } from "../misc/AccessDenied";
import companies from "../companies";
import contacts from "../contacts";
import deals from "../deals";
import {
  AddressBookRedirect,
  LEGACY_ADDRESS_BOOK_PATH,
} from "../contacts/AddressBookRedirect";
import { Layout } from "../layout/Layout";
import {
  ContactsListScreen,
  SettingsScreen,
} from "../layout/ResponsiveScreens";
import { MAIL_MODULE_PATH } from "../mail/route";
import {
  CONVERSATIONS_PATH,
  ConversationsPage,
} from "../hub/conversations/ConversationsPage";
import { CALENDAR_PATH } from "../calendar/views/route";
import {
  AdministrationPage,
  AiAccessPage,
  ActivityPage,
  ObjectsPage,
  ReportsPage,
  ApprovalsPage,
  SequencesPage,
  NotificationsPage,
  AssistantPage,
  CalendarPage,
  Dashboard,
  DevicesPage,
  BookingPage,
  IcsFeedPage,
  ImportPage,
  MailModulePage,
  MobileDashboard,
  NoteShowPage,
  ProfilePage,
  SystemPage,
  TagsPage,
  TasksPage,
} from "./lazyScreens";
import {
  ADMINISTRATION_PATH,
  AI_ACCESS_PATH,
  ACTIVITY_PATH,
  OBJECTS_PATH,
  REPORTS_PATH,
  APPROVALS_PATH,
  SEQUENCES_PATH,
  NOTIFICATIONS_PATH,
  ASSISTANT_PATH,
  DEVICES_PATH,
  BOOKING_PATH_PREFIX,
  ICS_FEED_PATH,
  IMPORT_PATH,
  PROFILE_PATH,
  SETTINGS_PATH,
  SYSTEM_PATH,
} from "./paths";
import {
  getAuthProvider as defaultAuthProviderBuilder,
  getDataProvider as defaultDataProviderBuilder,
} from "../providers/default";
import {
  CONFIGURATION_STORE_KEY,
  type ConfigurationContextValue,
} from "./ConfigurationContext";
import type { CrmDataProvider } from "../providers/types";
import {
  defaultCompanySectors,
  defaultCurrency,
  defaultDarkModeLogo,
  defaultDealCategories,
  defaultDealPipelineStatuses,
  defaultDealStages,
  defaultLightModeLogo,
  defaultNoteStatuses,
  defaultTaskTypes,
  defaultTitle,
} from "./defaultConfiguration";
import { i18nProvider as defaulti18nProvider } from "../providers/commons/i18nProvider";
import { StartPage } from "../login/StartPage.tsx";
import { useIsMobile } from "@/hooks/use-mobile.ts";

const defaultStore = localStorageStore(undefined, "CRM");

export type CRMProps = {
  dataProvider?: CrmDataProvider;
  authProvider?: AuthProvider;
  i18nProvider?: CoreAdminProps["i18nProvider"];
  store?: CoreAdminProps["store"];
  dashboard?: DashboardComponent;
  layout?: LayoutComponent;
} & Partial<ConfigurationContextValue>;

/**
 * CRM Component
 *
 * This component sets up and renders the main CRM application using `ra-core`. It provides
 * default configurations and themes but allows for customization through props. The component
 * seeds the store with any custom prop values for backwards compatibility.
 *
 * @param {LabeledValue[]} companySectors - The list of company sectors used in the application.
 * @param {string} currency - The ISO 4217 currency code used to format monetary values (e.g. "USD", "EUR", "GBP").
 * @param {RaThemeOptions} darkTheme - The theme to use when the application is in dark mode.
 * @param {LabeledValue[]} dealCategories - The categories of deals used in the application.
 * @param {string[]} dealPipelineStatuses - The statuses of deals in the pipeline used in the application.
 * @param {DealStage[]} dealStages - The stages of deals used in the application.
 * @param {RaThemeOptions} lightTheme - The theme to use when the application is in light mode.
 * @param {string} darkModeLogo - Logo shown in dark mode and on the auth pages. Must be an imported asset, an absolute URL, or a data URI — never a route-relative path like "./logos/x.svg", which breaks on nested routes such as /contacts/1/show (issue #291).
 * @param {string} lightModeLogo - Logo shown in light mode. Same rule as darkModeLogo: imported asset, absolute URL, or data URI only.
 * @param {NoteStatus[]} noteStatuses - The statuses of notes used in the application.
 * @param {LabeledValue[]} taskTypes - The types of tasks used in the application.
 * @param {string} title - The title of the CRM application.
 *
 * @returns {JSX.Element} The rendered CRM application.
 *
 * @example
 * // Basic usage of the CRM component
 * import { CRM } from '@/components/atomic-crm/dashboard/CRM';
 *
 * const App = () => (
 *     <CRM
 *         darkModeLogo="https://example.com/logo-dark.svg"
 *         lightModeLogo="https://example.com/logo-light.svg"
 *         title="My Custom CRM"
 *         lightTheme={{
 *             ...defaultTheme,
 *             palette: {
 *                 primary: { main: '#0000ff' },
 *             },
 *         }}
 *     />
 * );
 *
 * export default App;
 */
export const CRM = ({
  companySectors = defaultCompanySectors,
  currency = defaultCurrency,
  dealCategories = defaultDealCategories,
  dealPipelineStatuses = defaultDealPipelineStatuses,
  dealStages = defaultDealStages,
  darkModeLogo = defaultDarkModeLogo,
  lightModeLogo = defaultLightModeLogo,
  noteStatuses = defaultNoteStatuses,
  taskTypes = defaultTaskTypes,
  title = defaultTitle,
  dataProvider = defaultDataProviderBuilder(),
  authProvider = defaultAuthProviderBuilder(),
  i18nProvider = defaulti18nProvider,
  store = defaultStore,
  ...rest
}: CRMProps) => {
  // Seed the store with CRM prop values if not already stored
  // (backwards compatibility for prop-based config)
  useEffect(() => {
    if (!store.getItem(CONFIGURATION_STORE_KEY)) {
      store.setItem(CONFIGURATION_STORE_KEY, {
        companySectors,
        currency,
        dealCategories,
        dealPipelineStatuses,
        dealStages,
        noteStatuses,
        taskTypes,
        title,
        darkModeLogo,
        lightModeLogo,
      } satisfies ConfigurationContextValue);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store]);

  // on login, pre-fetch the configuration to avoid a flickering
  // when accessing the app for the first time
  const wrappedAuthProvider = useMemo<AuthProvider>(
    () => ({
      ...authProvider,
      login: async (params: any) => {
        const result = await authProvider.login(params);
        try {
          const config = await dataProvider.getConfiguration();
          if (Object.keys(config).length > 0) {
            store.setItem(CONFIGURATION_STORE_KEY, config);
          }
        } catch {
          // Non-critical: config will load via useConfigurationLoader
        }
        return result;
      },
      handleCallback: async (params: any) => {
        if (!authProvider.handleCallback) {
          throw new Error(
            "handleCallback is not implemented in the authProvider",
          );
        }
        const result = await authProvider.handleCallback(params);
        try {
          const config = await dataProvider.getConfiguration();
          if (Object.keys(config).length > 0) {
            store.setItem(CONFIGURATION_STORE_KEY, config);
          }
        } catch {
          // Non-critical: config will load via useConfigurationLoader
        }
        return result;
      },
      logout: async (params: any) => {
        try {
          store.removeItem(CONFIGURATION_STORE_KEY);
        } catch {
          // Ignore
        }
        return authProvider.logout(params);
      },
    }),
    [authProvider, dataProvider, store],
  );

  // The visitor's booking page is public: it never loads the signed-in app.
  if (window.location.pathname.startsWith(BOOKING_PATH_PREFIX)) {
    const token = window.location.pathname
      .slice(BOOKING_PATH_PREFIX.length)
      .split("/")[0];
    return (
      <Suspense fallback={null}>
        <BookingPage token={token} />
      </Suspense>
    );
  }

  return (
    <ResponsiveAdmin
      dataProvider={dataProvider}
      authProvider={wrappedAuthProvider}
      i18nProvider={i18nProvider}
      store={store}
      loginPage={StartPage}
      requireAuth
      {...rest}
      disableTelemetry
    />
  );
};

const createPersistedQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: 1000 * 60 * 60 * 24, // 24 hours
        networkMode: "offlineFirst",
      },
      mutations: {
        networkMode: "offlineFirst",
      },
    },
  });

/**
 * One route set for every screen width. Only the shell adapts (the sidebar
 * becomes a row below 768 px), so no address answers "Page manquante" on a phone
 * that works on a desktop. On a phone the queries are also kept in
 * `localStorage` for offline use.
 */
const ResponsiveAdmin = (
  props: CoreAdminProps & {
    dashboard?: DashboardComponent;
    layout?: LayoutComponent;
  },
) => {
  const isMobile = useIsMobile();
  // Decided once at mount: recreating the client (or swapping providers) when
  // the viewport crosses 768 px would remount the routes and drop local state.
  const [persisted] = useState(() =>
    isMobile ? createPersistedQueryClient() : undefined,
  );

  const admin = (
    <Admin
      queryClient={persisted}
      layout={props.layout ?? Layout}
      dashboard={props.dashboard ?? (isMobile ? MobileDashboard : Dashboard)}
      accessDenied={AccessDenied}
      {...props}
    >
      <CustomRoutes>
        <Route path={PROFILE_PATH} element={<ProfilePage />} />
        <Route path={DEVICES_PATH} element={<DevicesPage />} />
        <Route path={ICS_FEED_PATH} element={<IcsFeedPage />} />
        <Route path={SETTINGS_PATH} element={<SettingsScreen />} />
        <Route path={IMPORT_PATH} element={<ImportPage />} />
        <Route
          path={LEGACY_ADDRESS_BOOK_PATH}
          element={<AddressBookRedirect />}
        />
        <Route path={MAIL_MODULE_PATH} element={<MailModulePage />} />
        <Route path={CONVERSATIONS_PATH} element={<ConversationsPage />} />
        <Route path={CALENDAR_PATH} element={<CalendarPage />} />
        <Route path={ADMINISTRATION_PATH} element={<AdministrationPage />} />
        <Route path={SYSTEM_PATH} element={<SystemPage />} />
        <Route path={AI_ACCESS_PATH} element={<AiAccessPage />} />
        <Route path={APPROVALS_PATH} element={<ApprovalsPage />} />
        <Route path={SEQUENCES_PATH} element={<SequencesPage />} />
        <Route path={NOTIFICATIONS_PATH} element={<NotificationsPage />} />
        <Route path={ASSISTANT_PATH} element={<AssistantPage />} />
        <Route path={ACTIVITY_PATH} element={<ActivityPage />} />
        <Route path={REPORTS_PATH} element={<ReportsPage />} />
        <Route path={`${OBJECTS_PATH}/*`} element={<ObjectsPage />} />
      </CustomRoutes>
      <Resource name="deals" {...deals} />
      <Resource name="contacts" {...contacts} list={ContactsListScreen}>
        <Route path=":id/notes/:noteId" element={<NoteShowPage />} />
      </Resource>
      <Resource name="companies" {...companies} />
      <Resource name="contact_notes" />
      <Resource name="deal_notes" />
      <Resource name="tasks" list={TasksPage} />
      <Resource name="tags" list={TagsPage} />
    </Admin>
  );

  if (!persisted) return admin;
  return (
    <PersistQueryClientProvider
      client={persisted}
      persistOptions={{
        persister: createAsyncStoragePersister({ storage: localStorage }),
        dehydrateOptions: {
          // Picks the queries saved to localStorage for offline use: successful
          // ones (react-query's default rule, inlined because the persister
          // types its own copy of query-core), except those flagged with
          // `meta: { persist: false }`, like the global search, which caches one
          // query per typed term.
          shouldDehydrateQuery: (query) =>
            query.state.status === "success" && query.meta?.persist !== false,
        },
      }}
    >
      {admin}
    </PersistQueryClientProvider>
  );
};
