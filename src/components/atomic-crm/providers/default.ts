import type { AuthProvider } from "ra-core";

import * as http from "./http";
import type { CrmDataProvider } from "./types";

// The CRM's own API and login are the only real backend.
export const getDataProvider = (): CrmDataProvider => http.getDataProvider();

export const getAuthProvider = (): AuthProvider => http.getAuthProvider();
