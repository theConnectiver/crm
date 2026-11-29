import type { AuthProvider } from "ra-core";

import { config } from "../root/config";
import * as http from "./http";
import * as supabase from "./supabase";
import type { CrmDataProvider } from "./types";

// The runtime config picks the backend: `backend: "http"` is the CRM's own
// API; anything else keeps the Supabase provider.
export const getDataProvider = (): CrmDataProvider =>
  config.backend === "http"
    ? http.getDataProvider()
    : supabase.getDataProvider();

export const getAuthProvider = (): AuthProvider =>
  config.backend === "http"
    ? http.getAuthProvider()
    : supabase.getAuthProvider();
