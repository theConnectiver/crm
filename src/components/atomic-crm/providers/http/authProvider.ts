import type { AuthProvider } from "ra-core";
import { canAccess } from "../commons/canAccess";
import { createHttpClient, type FetchLike } from "./httpClient";

export const LOGIN_PATH = "/auth/login";

/**
 * Login is a full-page redirect to the server, which starts the OIDC flow
 * with Stalwart and sets the HttpOnly session cookie. The browser keeps the
 * cookie: nothing about the session is read or stored by this code, so there
 * is no credential in localStorage or sessionStorage.
 */
export const createHttpAuthProvider = ({
  baseUrl = "",
  fetchImpl,
  navigate = (url) => window.location.assign(url),
}: {
  baseUrl?: string;
  fetchImpl?: FetchLike;
  navigate?: (url: string) => void;
} = {}): AuthProvider => {
  const http = createHttpClient({ baseUrl, fetchImpl });
  const getSession = () => http.request<{ email: string }>("/auth/session");

  return {
    login: async () => {
      navigate(`${baseUrl}${LOGIN_PATH}`);
      // The page is leaving: do not let ra-core navigate in the meantime.
      return { redirectTo: false };
    },
    checkAuth: async () => {
      try {
        await getSession();
      } catch (error) {
        if ((error as { status?: number }).status === 401) {
          throw { redirectTo: "/login", message: false };
        }
        throw error;
      }
    },
    checkError: async (error) => {
      if ((error as { status?: number })?.status === 401) {
        throw { redirectTo: "/login", message: false };
      }
    },
    logout: async () => {
      await http.request("/auth/logout", { method: "POST" });
      return "/login";
    },
    getIdentity: async () => {
      const { data } = await getSession();
      return { id: data.email, fullName: data.email };
    },
    // The single user is the owner: administrator.
    canAccess: async (params) => canAccess("admin", params),
  };
};
