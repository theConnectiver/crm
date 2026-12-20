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
  "mail:send":
    "Envoyer des e-mails et gérer votre messagerie (filtres, réponse automatique, mots de passe d'application)",
  "calendar:read": "Consulter votre agenda",
  "calendar:write": "Créer et modifier les événements de votre agenda",
  "settings:read": "Consulter les réglages et le schéma du CRM",
  "settings:write":
    "Modifier les réglages du CRM (signature, préférences, schéma), sans accès à la messagerie",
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
  company_notes: "notes",
  tags: "tags",
  users: "settings",
};

type Need = {
  area: Area;
  /** Needs a write scope whatever the method. */ write?: boolean;
  /**
   * Needs no particular scope, but at least one granted scope: the guard
   * refuses a token holding none (403 insufficient_scope), before the route
   * runs — so a long-poll route never waits on a scope-less token.
   */
  any?: boolean;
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
    pattern:
      /^\/api\/(contacts\/:id\/(timeline|compose-context)|companies\/:id\/hub)$/,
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
    method: "GET",
    pattern: /^\/api\/reports\//,
    need: { area: "deals" },
  },
  {
    method: "*",
    pattern: /^\/api\/attachments(\/:id)?$/,
    need: { area: "notes" },
  },
  { method: "*", pattern: /^\/api\/meta\//, need: { area: "settings" } },
  // Custom objects: definitions are settings, their records are CRM data.
  {
    method: "*",
    pattern: /^\/api\/objects\/:key\/records(\/:id)?$/,
    need: { area: "contacts" },
  },
  { method: "*", pattern: /^\/api\/objects/, need: { area: "settings" } },
  {
    method: "*",
    pattern: /^\/api\/(quotes|products)/,
    need: { area: "deals" },
  },
  { method: "*", pattern: /^\/api\/automations/, need: { area: "settings" } },
  { method: "*", pattern: /^\/api\/sequences/, need: { area: "tasks" } },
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
  // Filters can forward mail, auto-reply sends it, app passwords open IMAP/SMTP:
  // all of them are mailbox access, so they need the mail scopes, not settings.
  {
    method: "*",
    pattern: /^\/api\/settings\/accounts\/:accountId\/(filters|auto-reply)/,
    need: { area: "mail" },
  },
  {
    method: "*",
    pattern: /^\/api\/settings\/accounts\//,
    need: { area: "settings" },
  },
  {
    method: "*",
    pattern: /^\/api\/phones\//,
    need: { area: "mail", write: true },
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
  // Approval queue: reading your own held actions needs no particular scope
  // (any granted scope set). Approve and reject are session-only routes.
  {
    method: "GET",
    pattern: /^\/api\/approvals(\/:id)?$/,
    need: { area: "contacts", any: true },
  },
  // Agent events feed (AI-1): like the approval queue, the route names no
  // particular scope — an agent holding any granted scope may long-poll, and
  // the guard refuses only a token with an empty scope set (403
  // insufficient_scope), before any wait. Each event is then filtered by the
  // caller's own role and scopes inside (feed.ts).
  {
    method: "GET",
    pattern: /^\/api\/agent-events$/,
    need: { area: "contacts", any: true },
  },
  // Undo: the write scope of the entity the audit entry concerns (see scopeFor).
  {
    method: "POST",
    pattern: /^\/api\/undo\/:auditId$/,
    need: { area: "contacts", write: true },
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
 * the contact merge. `undefined` means no row maps the route: refuse. A row
 * with `any` returns `{ all: [], any: true }`: no particular scope, but the
 * guard still refuses a token that holds no granted scope at all.
 */
export function scopeFor(
  method: string,
  url: string,
  entity: string | undefined,
  /** Action of the audit entry an undo reverses (an undone create is a delete). */
  undoAction?: string,
): { all: OAuthScope[]; any?: boolean } | undefined {
  const row = ROUTES.find(
    (r) => (r.method === "*" || r.method === method) && r.pattern.test(url),
  );
  if (!row) return undefined;
  if (row.need.any) return { all: [], any: true };
  let { area } = row.need;
  if (/^\/api\/(:entity|undo\/)/.test(url)) {
    const mapped = entity === undefined ? undefined : ENTITY_AREA[entity];
    if (!mapped) return undefined;
    area = mapped;
  }
  const reading = READ_METHODS.has(method) && row.need.write !== true;
  const suffix = reading ? "read" : area === "mail" ? "send" : "write";
  const all: OAuthScope[] = [`${area}:${suffix}` as OAuthScope];
  if (
    method === "DELETE" ||
    url === "/api/contacts/merge" ||
    undoAction === "create"
  ) {
    all.push("delete");
  }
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

/**
 * The read scope that covers an entity's records, or undefined when no scope
 * maps the entity (the caller must be refused: fail closed). Used by the agent
 * events feed to filter each record event by the caller's scopes (AI-1).
 */
export function readScopeForEntity(entity: string): OAuthScope | undefined {
  const area = ENTITY_AREA[entity];
  return area === undefined ? undefined : (`${area}:read` as OAuthScope);
}

/**
 * Routes that no scope row maps because they do not take an OAuth token
 * themselves. `/mcp` is public: it passes the caller's Bearer to the real
 * route behind each tool, and that route is scope-checked above.
 */
export const UNSCOPED_ROUTES: ReadonlyMap<string, string> = new Map([
  [
    "POST /mcp",
    "public entry point; every tool call is scope-checked on its own route",
  ],
  ["GET /mcp", "stateless endpoint, answers 405"],
  ["DELETE /mcp", "stateless endpoint, answers 405"],
]);
