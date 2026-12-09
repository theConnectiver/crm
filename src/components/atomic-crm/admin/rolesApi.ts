import { createHttpClient } from "../providers/http/httpClient";

export const ROLE_ENTITIES = [
  "contacts",
  "companies",
  "deals",
  "tasks",
  "contact_notes",
  "deal_notes",
  "tags",
] as const;
export const ROLE_OPERATIONS = ["read", "write", "delete"] as const;
export type RoleScope = "own" | "team" | "all";
export type RolePermissions = Record<
  string,
  Partial<Record<(typeof ROLE_OPERATIONS)[number], RoleScope>>
>;
export type Role = {
  id: number;
  name: string;
  is_default: boolean;
  permissions: RolePermissions;
  members: number;
};
export type Team = { id: number; name: string; members: number };
export type Member = {
  id: number;
  email: string;
  role: string;
  role_id: number | null;
  team_id: number | null;
};

const http = createHttpClient({ baseUrl: "" });
const call = async <T>(
  path: string,
  init?: Parameters<typeof http.request>[1],
): Promise<T> => (await http.request<T>(`/api/admin${path}`, init)).data;

/** Teams, roles and assignments (CRM-7): `/api/admin/{roles,teams,members}`, super-admin only. */
export const rolesApi = {
  roles: () => call<Role[]>("/roles"),
  createRole: (json: { name: string; permissions: RolePermissions }) =>
    call<Role>("/roles", { method: "POST", json }),
  updateRole: (
    id: number,
    json: { name?: string; permissions?: RolePermissions },
  ) => call<Role>(`/roles/${id}`, { method: "PATCH", json }),
  deleteRole: (id: number) => call<Role>(`/roles/${id}`, { method: "DELETE" }),
  teams: () => call<Team[]>("/teams"),
  createTeam: (json: { name: string }) =>
    call<Team>("/teams", { method: "POST", json }),
  deleteTeam: (id: number) => call<Team>(`/teams/${id}`, { method: "DELETE" }),
  members: () => call<Member[]>("/members"),
  assign: (
    id: number,
    json: { role_id: number | null; team_id: number | null },
  ) => call<Member>(`/members/${id}`, { method: "PUT", json }),
};
