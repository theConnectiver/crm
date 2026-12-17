import type { DataProvider, Identifier } from "ra-core";

import type { ConfigurationContextValue } from "../root/ConfigurationContext";
import type {
  Deal,
  Sale,
  SalesFormData,
  SearchResourceName,
  SearchResult,
  SignUpData,
} from "../types";

/** The standard data provider plus the CRM's custom methods. */
export type CrmDataProvider = DataProvider & {
  /** False while user creation (`salesCreate`, `signUp`) has no backend route: UI entries that need it stay hidden. */
  canManageUsers: boolean;
  signUp(
    data: SignUpData,
  ): Promise<{ id: Identifier; email: string; password: string }>;
  salesCreate(body: SalesFormData): Promise<Sale>;
  salesUpdate(
    id: Identifier,
    data: Partial<Omit<SalesFormData, "password">>,
  ): Promise<Sale>;
  updatePassword(id: Identifier): Promise<boolean>;
  unarchiveDeal(deal: Deal): Promise<unknown>;
  isInitialized(): Promise<boolean>;
  globalSearch(
    query: string,
    resources: readonly SearchResourceName[],
    maxResults: number,
  ): Promise<SearchResult[]>;
  mergeContacts(sourceId: Identifier, targetId: Identifier): Promise<unknown>;
  /** Deletes the contact unless anything references it; resolves to whether it was deleted. */
  deleteContactIfUnused(id: Identifier): Promise<boolean>;
  getConfiguration(): Promise<ConfigurationContextValue>;
  updateConfiguration(
    config: ConfigurationContextValue,
  ): Promise<ConfigurationContextValue>;
};
