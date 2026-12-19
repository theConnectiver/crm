import type { AuthProvider } from "ra-core";
import { canAccess } from "../commons/canAccess";
import { createHttpClient, type FetchLike } from "./httpClient";

export const LOGIN_PATH = "/api/auth/login";

/**
 * Login posts the e-mail, the password and, when the server asked for it, the
 * authenticator code. The server sets the HttpOnly session cookie: nothing
 * about the session is read or stored by this code, so there is no credential
 * in localStorage or sessionStorage. A refusal rejects with the HTTP error
 * (`status`, `body.code`) for the login page to explain.
 */
// Entities the server requires a role to read before it serves /api/activity.
const ACTIVITY_ENTITIES = [
  "contacts",
  "companies",
  "deals",
  "contact_notes",
  "deal_notes",
];

export const createHttpAuthProvider = ({
  baseUrl = "",
  fetchImpl,
}: {
  baseUrl?: string;
  fetchImpl?: FetchLike;
} = {}): AuthProvider => {
  const http = createHttpClient({ baseUrl, fetchImpl });
  const getSession = () =>
    http.request<{ email: string; readable?: string[] }>("/auth/session");

  return {
    login: async ({
      email,
      password,
      totp,
    }: {
      email: string;
      password: string;
      totp?: string;
    }) => {
      await http.request(LOGIN_PATH, {
        method: "POST",
        json: { email, password, ...(totp ? { totp } : {}) },
      });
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
      try {
        await http.request("/auth/logout", { method: "POST" });
      } catch (error) {
        // The server answers 401 when there is no session: the visitor is
        // already logged out, so the redirect to the login page must go on.
        if ((error as { status?: number }).status !== 401) throw error;
      }
      return "/login";
    },
    getIdentity: async () => {
      const { data } = await getSession();
      return { id: data.email, fullName: data.email };
    },
    // Entities the role may read; the server stays the authority (403).
    getPermissions: async () => {
      const { data } = await getSession();
      return { readable: data.readable };
    },
    canAccess: async (params) => {
      if (params.action === "list" || params.action === "show") {
        const { data } = await getSession();
        // The activity feed is not a server entity: /api/activity answers 403
        // unless the role reads every entity it mixes, so require the same.
        const needed =
          params.resource === "activity_log"
            ? ACTIVITY_ENTITIES
            : [params.resource];
        if (data.readable && !needed.every((e) => data.readable!.includes(e))) {
          return false;
        }
      }
      return canAccess("admin", params);
    },
  };
};
