// OAuth scopes and the ONE table that maps a route to the scope it needs.
// The guard (auth/guard.ts) is the only caller of `scopeFor`: a route that
// accepts an OAuth token but has no row here answers 403 insufficient_scope
// (fail closed), and test/oauth-scopes.test.ts pins that every such route has one.

export const OAUTH_SCOPES = [
  "contacts:read",
  "contacts:write",
  "companies:read",
  "companies:write",
  "deals:read",
  "deals:write",
  "tasks:read",
  "tasks:write",
  "notes:read",
  "notes:write",
  "tags:read",
  "tags:write",
  "mail:read",
  "mail:send",
  "calendar:read",
  "calendar:write",
  "settings:read",
  "settings:write",
  "admin:read",
  "admin:write",
  "delete",
] as const;
export type OAuthScope = (typeof OAUTH_SCOPES)[number];

export const isOAuthScope = (value: string): value is OAuthScope =>
  (OAUTH_SCOPES as readonly string[]).includes(value);

/** Scopes only the super-admin may grant (and only the super-admin user can use). */
export const SUPER_ADMIN_SCOPES: readonly OAuthScope[] = [
  "admin:read",
  "admin:write",
];

/** French label of each scope, for the consent page. */
export const SCOPE_LABELS: Record<OAuthScope, string> = {
  "contacts:read": "Consulter les contacts",
  "contacts:write": "Créer et modifier les contacts",
  "companies:read": "Consulter les entreprises",
  "companies:write": "Créer et modifier les entreprises",
  "deals:read": "Consulter les affaires",
  "deals:write": "Créer et modifier les affaires",
  "tasks:read": "Consulter les tâches",
  "tasks:write": "Créer et modifier les tâches",
  "notes:read": "Consulter les notes et les pièces jointes",
  "notes:write": "Créer et modifier les notes et les pièces jointes",
  "tags:read": "Consulter les étiquettes",
  "tags:write": "Créer et modifier les étiquettes",
  "mail:read": "Lire votre messagerie",
  "mail:send": "Envoyer des e-mails et gérer votre messagerie",
  "calendar:read": "Consulter votre agenda",
  "calendar:write": "Créer et modifier les événements de votre agenda",
  "settings:read": "Consulter les réglages et le schéma du CRM",
  "settings:write": "Modifier les réglages et le schéma du CRM",
  "admin:read": "Consulter l'administration (administrateur uniquement)",
  "admin:write": "Modifier l'administration (administrateur uniquement)",
  delete: "Supprimer ou fusionner des éléments",
};

/** A scope string as stored and sent: unique values, space separated. */
export const formatScopes = (scopes: readonly string[]): string =>
  [...new Set(scopes)].join(" ");

/** Space separated scopes → the known ones; `unknown` lists what was not understood. */
export function parseScopes(raw: string | undefined): {
  scopes: OAuthScope[];
  unknown: string[];
} {
  const scopes: OAuthScope[] = [];
  const unknown: string[] = [];
  for (const word of (raw ?? "").split(/\s+/).filter(Boolean)) {
    if (isOAuthScope(word)) {
      if (!scopes.includes(word)) scopes.push(word);
    } else unknown.push(word);
  }
  return { scopes, unknown };
}

type Area =
  | "contacts"
  | "companies"
  | "deals"
  | "tasks"
  | "notes"
  | "tags"
  | "mail"
  | "calendar"
  | "settings"
  | "admin";

/** Entity of /api/:entity (and its summary views) → area. Unlisted entities are refused. */
const ENTITY_AREA: Record<string, Area> = {
  contacts: "contacts",
  contacts_summary: "contacts",
  companies: "companies",
  companies_summary: "companies",
  organizations: "companies",
  deals: "deals",
  deal_notes: "deals",
  deal_notes_summary: "deals",
  tasks: "tasks",
  contact_notes: "notes",
  contact_notes_summary: "notes",
  tags: "tags",
  users: "settings",
};

type Need = {
  area: Area;
  /** Needs a write scope whatever the method. */ write?: boolean;
};

/**
 * Route pattern (Fastify `routeOptions.url`) → what it needs. First match wins.
 * `method: "*"` matches any method. A GET needs `<area>:read`, any other method
 * `<area>:write` (mail: `mail:send`). `write` implies `read` (see `satisfies`).
 */
const ROUTES: readonly { method: string; pattern: RegExp; need: Need }[] = [
  // Specific rows first.
  {
    method: "POST",
    pattern: /^\/api\/contacts\/merge$/,
    need: { area: "contacts", write: true },
  },
  {
    method: "GET",
    pattern: /^\/api\/contacts\/:id\/(timeline|compose-context)$/,
    need: { area: "mail" },
  },
  {
    method: "POST",
    pattern: /^\/api\/contacts\/:id\/messages$/,
    need: { area: "mail" },
  },
  { method: "GET", pattern: /^\/api\/activity$/, need: { area: "contacts" } },
  { method: "GET", pattern: /^\/api\/search$/, need: { area: "contacts" } },
  {
    method: "*",
    pattern: /^\/api\/attachments(\/:id)?$/,
    need: { area: "notes" },
  },
  { method: "*", pattern: /^\/api\/meta\//, need: { area: "settings" } },
  { method: "*", pattern: /^\/api\/sync\//, need: { area: "settings" } },
  // Mail (own account). Calendar-flavoured mail routes first.
  {
    method: "*",
    pattern:
      /^\/api\/mail\/accounts\/:accountId\/messages\/:messageId\/(appointments|invitation)/,
    need: { area: "calendar" },
  },
  {
    method: "GET",
    pattern: /^\/api\/mail\/(accounts|conversations|messaging)/,
    need: { area: "mail" },
  },
  {
    method: "GET",
    pattern: /^\/api\/search\/messaging$/,
    need: { area: "mail" },
  },
  { method: "GET", pattern: /^\/api\/people$/, need: { area: "mail" } },
  { method: "*", pattern: /^\/api\/mail\//, need: { area: "mail" } },
  // Calendar. The ICS feed URL is a secret that reads the whole calendar: write only.
  {
    method: "*",
    pattern: /^\/api\/calendar\/accounts\/:accountId\/ics-feed$/,
    need: { area: "calendar", write: true },
  },
  { method: "*", pattern: /^\/api\/calendar\//, need: { area: "calendar" } },
  // Settings.
  {
    method: "*",
    pattern: /^\/api\/settings\/accounts\//,
    need: { area: "settings" },
  },
  {
    method: "*",
    pattern: /^\/api\/phones\//,
    need: { area: "settings", write: true },
  },
  {
    method: "*",
    pattern: /^\/api\/intake\/prefs$/,
    need: { area: "settings" },
  },
  {
    method: "POST",
    pattern: /^\/api\/intake\/:id\/undo$/,
    need: { area: "calendar", write: true },
  },
  // Administration (the policy also requires the super-admin user).
  { method: "*", pattern: /^\/api\/admin\//, need: { area: "admin" } },
  // Generic records.
  {
    method: "*",
    pattern: /^\/api\/:entity(\/:id)?$/,
    need: { area: "contacts" },
  },
];

const READ_METHODS = new Set(["GET", "HEAD"]);

/**
 * Scopes a request needs: the area scope, plus `delete` for any DELETE and for
 * the contact merge. `undefined` means no row maps the route: refuse.
 */
export function scopeFor(
  method: string,
  url: string,
  entity: string | undefined,
): { all: OAuthScope[] } | undefined {
  const row = ROUTES.find(
    (r) => (r.method === "*" || r.method === method) && r.pattern.test(url),
  );
  if (!row) return undefined;
  let { area } = row.need;
  if (/^\/api\/:entity/.test(url)) {
    const mapped = entity === undefined ? undefined : ENTITY_AREA[entity];
    if (!mapped) return undefined;
    area = mapped;
  }
  const reading = READ_METHODS.has(method) && row.need.write !== true;
  const suffix = reading ? "read" : area === "mail" ? "send" : "write";
  const all: OAuthScope[] = [`${area}:${suffix}` as OAuthScope];
  if (method === "DELETE" || url === "/api/contacts/merge") all.push("delete");
  return { all };
}

/** `x:write` (and `mail:send`) cover `x:read`; `admin:write` covers `admin:read`. */
export function satisfies(
  granted: readonly string[],
  needed: OAuthScope,
): boolean {
  if (granted.includes(needed)) return true;
  if (needed.endsWith(":read")) {
    const area = needed.slice(0, -5);
    return (
      granted.includes(`${area}:write`) || granted.includes(`${area}:send`)
    );
  }
  return false;
}
