import type { ReactNode } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { PersistQueryClientProvider } from "@tanstack/react-query-persist-client";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";

/**
 * Keeps the queries in `localStorage` for offline use. Once the saved copy is
 * restored, every active query is refetched, so a list never stays on the
 * persisted copy without showing the fresh data.
 */
export const PersistedQueryProvider = ({
  client,
  children,
}: {
  client: QueryClient;
  children: ReactNode;
}) => (
  <PersistQueryClientProvider
    client={client}
    onSuccess={() => {
      void client.invalidateQueries();
    }}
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
    {children}
  </PersistQueryClientProvider>
);
