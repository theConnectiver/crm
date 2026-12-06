import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  DataProviderContext,
  I18nContextProvider,
  type DataProvider,
} from "ra-core";
import { useState, type ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";

import { testI18nProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";

/** Shows the current address, so a test reads where a click led. */
const Where = () => {
  const { pathname, search } = useLocation();
  return <output data-testid="where">{`${pathname}${search}`}</output>;
};

/**
 * A router at `entry`, a data provider whose `getList` is the contact lookup,
 * the English test catalogue and a probe of the current address.
 */
export const PersonHarness = ({
  getList,
  entry = "/mail?message=m1",
  children,
}: {
  getList: DataProvider["getList"];
  entry?: string;
  children: ReactNode;
}) => {
  const [client] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  return (
    <QueryClientProvider client={client}>
      <DataProviderContext.Provider
        value={{ getList } as unknown as DataProvider}
      >
        <MemoryRouter initialEntries={[entry]}>
          <I18nContextProvider value={testI18nProvider}>
            {children}
            <Where />
          </I18nContextProvider>
        </MemoryRouter>
      </DataProviderContext.Provider>
    </QueryClientProvider>
  );
};
