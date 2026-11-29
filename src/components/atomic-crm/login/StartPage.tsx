import { useQuery } from "@tanstack/react-query";
import { useDataProvider } from "ra-core";
import { Navigate } from "react-router";

import type { CrmDataProvider } from "../providers/types";
import { LoginSkeleton } from "./LoginSkeleton";
import { config } from "../root/config";
import { LoginPage } from "./LoginPage";
import { PasswordLoginPage } from "./PasswordLoginPage";
import { disableEmailPasswordAuthentication } from "./authConfig";

// The HTTP backend has a single login button and no first-run sign-up.
export const StartPage = () =>
  config.backend === "http" ? <LoginPage /> : <SupabaseStartPage />;

const SupabaseStartPage = () => {
  const dataProvider = useDataProvider<CrmDataProvider>();
  const {
    data: isInitialized,
    error,
    isPending,
  } = useQuery({
    queryKey: ["init"],
    queryFn: async () => {
      return dataProvider.isInitialized();
    },
  });

  if (isPending) return <LoginSkeleton />;
  if (error) return <PasswordLoginPage />;
  if (isInitialized) return <PasswordLoginPage />;
  if (disableEmailPasswordAuthentication) return <PasswordLoginPage />;

  return <Navigate to="/sign-up" />;
};
