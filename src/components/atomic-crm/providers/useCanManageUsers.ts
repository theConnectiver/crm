import { useContext } from "react";
import { DataProviderContext } from "ra-core";

import type { CrmDataProvider } from "./types";

/**
 * Whether the backend can create users. Reads the raw provider because
 * `useDataProvider` only proxies methods. UI entries that need user creation
 * render only when this is true.
 */
export const useCanManageUsers = (): boolean =>
  (useContext(DataProviderContext) as CrmDataProvider | null)
    ?.canManageUsers === true;
