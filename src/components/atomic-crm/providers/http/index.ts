import type { AuthProvider } from "ra-core";
import { createHttpAuthProvider } from "./authProvider";
import { createHttpDataProvider } from "./dataProvider";
import type { CrmDataProvider } from "../types";

export const getDataProvider = (): CrmDataProvider => createHttpDataProvider();
export const getAuthProvider = (): AuthProvider => createHttpAuthProvider();
