import { useState } from "react";
import { useTranslate } from "ra-core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ConfirmDeleteAction } from "../misc/ConfirmDeleteAction";
import { IconAction } from "../misc/IconAction";
import { ErrorState } from "../misc/ErrorState";
import { ChoiceSelect, ErrorLine, TextField } from "./serverUi";
import {
  ROLE_ENTITIES,
  ROLE_OPERATIONS,
  rolesApi,
  type Role,
  type RolePermissions,
} from "./rolesApi";

const KEY = { roles: ["roles"], teams: ["teams"], members: ["members"] };
const NONE = "none";
const NO_TEAM = "0";
const DEFAULT_ROLE = "0";

const toPermissions = (draft: Record<string, string>): RolePermissions => {
  const out: RolePermissions = {};
  for (const [key, scope] of Object.entries(draft)) {
    if (scope === NONE) continue;
    const [entity, op] = key.split(".") as [
      string,
      (typeof ROLE_OPERATIONS)[number],
    ];
    out[entity] = { ...out[entity], [op]: scope as "own" | "team" | "all" };
  }
  return out;
};
const toDraft = (permissions: RolePermissions): Record<string, string> => {
  const draft: Record<string, string> = {};
  for (const entity of ROLE_ENTITIES) {
    for (const op of ROLE_OPERATIONS) {
      const rights = permissions[entity] ?? permissions["*"];
      draft[`${entity}.${op}`] = rights?.[op] ?? NONE;
    }
  }
  return draft;
};

const PermissionGrid = ({
  draft,
  onChange,
}: {
  draft: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}) => {
  const translate = useTranslate();
  const scopes = [
    { value: NONE, label: translate("crm.roles.scope.none") },
    { value: "own", label: translate("crm.roles.scope.own") },
    { value: "team", label: translate("crm.roles.scope.team") },
    { value: "all", label: translate("crm.roles.scope.all") },
  ];
  return (
    <div className="flex flex-col gap-3">
      {ROLE_ENTITIES.map((entity) => (
        <fieldset key={entity} className="flex flex-col gap-1">
          <legend className="text-sm font-medium">
            {translate(`crm.roles.entity.${entity}`)}
          </legend>
          <div className="grid gap-2 md:grid-cols-3">
            {ROLE_OPERATIONS.map((op) => (
              <ChoiceSelect
                key={op}
                label={`${translate(`crm.roles.entity.${entity}`)} : ${translate(`crm.roles.op.${op}`)}`}
                value={draft[`${entity}.${op}`] ?? NONE}
                options={
                  // Tags have no owner: only everyone or no one.
                  entity === "tags"
                    ? scopes.filter(
                        (s) => s.value === NONE || s.value === "all",
                      )
                    : scopes
                }
                onValueChange={(value) =>
                  onChange({ ...draft, [`${entity}.${op}`]: value })
                }
              />
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
};

const RoleCard = ({ role, onDone }: { role: Role; onDone: () => void }) => {
  const translate = useTranslate();
  const [draft, setDraft] = useState(() => toDraft(role.permissions));
  const save = useMutation({
    mutationFn: () =>
      rolesApi.updateRole(role.id, { permissions: toPermissions(draft) }),
    onSuccess: onDone,
  });
  const remove = useMutation({
    mutationFn: () => rolesApi.deleteRole(role.id),
    onSuccess: onDone,
  });
  return (
    <section
      aria-label={role.name}
      className="flex flex-col gap-3 rounded-xl border p-4"
    >
      <header className="flex items-center justify-between gap-2">
        <h3 className="font-medium">
          {role.name}
          {role.is_default ? ` (${translate("crm.roles.default")})` : ""}
          <span className="ml-2 text-sm text-muted-foreground">
            {translate("crm.roles.members", { smart_count: role.members })}
          </span>
        </h3>
        <div className="flex gap-1">
          <IconAction
            action="save"
            label={translate("crm.roles.save_named", { name: role.name })}
            type="button"
            onClick={() => save.mutate()}
          />
          {role.is_default ? null : (
            <ConfirmDeleteAction
              label={translate("crm.roles.delete_named", { name: role.name })}
              onConfirm={() => remove.mutate()}
            />
          )}
        </div>
      </header>
      <PermissionGrid draft={draft} onChange={setDraft} />
      {save.isError || remove.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {translate("crm.roles.error")}
        </p>
      ) : null}
    </section>
  );
};

/** Teams, roles and who holds what (CRM-7). The super-admin always has every right. */
export const RolesPanel = () => {
  const translate = useTranslate();
  const queryClient = useQueryClient();
  const roles = useQuery({ queryKey: KEY.roles, queryFn: rolesApi.roles });
  const teams = useQuery({ queryKey: KEY.teams, queryFn: rolesApi.teams });
  const members = useQuery({
    queryKey: KEY.members,
    queryFn: rolesApi.members,
  });
  const [teamName, setTeamName] = useState("");
  const [roleName, setRoleName] = useState("");
  const refresh = () =>
    Promise.all(
      Object.values(KEY).map((queryKey) =>
        queryClient.invalidateQueries({ queryKey }),
      ),
    );
  const addTeam = useMutation({
    mutationFn: () => rolesApi.createTeam({ name: teamName.trim() }),
    onSuccess: () => {
      setTeamName("");
      return refresh();
    },
  });
  const addRole = useMutation({
    mutationFn: () =>
      rolesApi.createRole({ name: roleName.trim(), permissions: {} }),
    onSuccess: () => {
      setRoleName("");
      return refresh();
    },
  });
  const removeTeam = useMutation({
    mutationFn: (id: number) => rolesApi.deleteTeam(id),
    onSuccess: refresh,
  });
  const assign = useMutation({
    mutationFn: (v: {
      id: number;
      role_id: number | null;
      team_id: number | null;
    }) => rolesApi.assign(v.id, { role_id: v.role_id, team_id: v.team_id }),
    onSuccess: refresh,
  });
  const roleOptions = [
    { value: DEFAULT_ROLE, label: translate("crm.roles.default_role") },
    ...(roles.data ?? [])
      .filter((r) => !r.is_default)
      .map((r) => ({ value: String(r.id), label: r.name })),
  ];
  const teamOptions = [
    { value: NO_TEAM, label: translate("crm.roles.no_team") },
    ...(teams.data ?? []).map((t) => ({ value: String(t.id), label: t.name })),
  ];

  const loadError = roles.error ?? teams.error ?? members.error;
  if (loadError) {
    return (
      <ErrorState
        error={loadError}
        onRetry={() => {
          void refresh();
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-8">
      <ErrorLine
        error={
          addTeam.error ?? addRole.error ?? removeTeam.error ?? assign.error
        }
      />
      <section aria-labelledby="roles-teams" className="flex flex-col gap-3">
        <h2 id="roles-teams" className="text-lg font-medium">
          {translate("crm.roles.teams")}
        </h2>
        <div className="flex items-end gap-2">
          <TextField
            aria-label={translate("crm.roles.team_name")}
            value={teamName}
            onChange={(e) => setTeamName(e.target.value)}
            className="max-w-xs"
          />
          <IconAction
            action="add"
            label={translate("crm.roles.add_team")}
            type="button"
            disabled={teamName.trim() === ""}
            onClick={() => addTeam.mutate()}
          />
        </div>
        <ul className="flex flex-col gap-1">
          {(teams.data ?? []).map((team) => (
            <li key={team.id} className="flex items-center gap-2">
              <span>{team.name}</span>
              <span className="text-sm text-muted-foreground">
                {translate("crm.roles.members", { smart_count: team.members })}
              </span>
              <ConfirmDeleteAction
                label={translate("crm.roles.delete_named", { name: team.name })}
                onConfirm={() => removeTeam.mutate(team.id)}
              />
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="roles-roles" className="flex flex-col gap-3">
        <h2 id="roles-roles" className="text-lg font-medium">
          {translate("crm.roles.roles")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {translate("crm.roles.help")}
        </p>
        <div className="flex items-end gap-2">
          <TextField
            aria-label={translate("crm.roles.role_name")}
            value={roleName}
            onChange={(e) => setRoleName(e.target.value)}
            className="max-w-xs"
          />
          <IconAction
            action="add"
            label={translate("crm.roles.add_role")}
            type="button"
            disabled={roleName.trim() === ""}
            onClick={() => addRole.mutate()}
          />
        </div>
        {(roles.data ?? []).map((role) => (
          <RoleCard
            key={`${role.id}-${JSON.stringify(role.permissions)}`}
            role={role}
            onDone={refresh}
          />
        ))}
      </section>

      <section aria-labelledby="roles-members" className="flex flex-col gap-3">
        <h2 id="roles-members" className="text-lg font-medium">
          {translate("crm.roles.assignments")}
        </h2>
        {(members.data ?? []).map((m) => (
          <div key={m.id} className="grid items-end gap-2 md:grid-cols-3">
            <span className="break-all">{m.email}</span>
            <ChoiceSelect
              label={translate("crm.roles.role_of", { name: m.email })}
              showLabel={false}
              value={m.role_id === null ? DEFAULT_ROLE : String(m.role_id)}
              options={roleOptions}
              onValueChange={(value) =>
                assign.mutate({
                  id: m.id,
                  role_id: value === DEFAULT_ROLE ? null : Number(value),
                  team_id: m.team_id,
                })
              }
            />
            <ChoiceSelect
              label={translate("crm.roles.team_of", { name: m.email })}
              showLabel={false}
              value={m.team_id === null ? NO_TEAM : String(m.team_id)}
              options={teamOptions}
              onValueChange={(value) =>
                assign.mutate({
                  id: m.id,
                  role_id: m.role_id,
                  team_id: value === NO_TEAM ? null : Number(value),
                })
              }
            />
          </div>
        ))}
      </section>
    </div>
  );
};
