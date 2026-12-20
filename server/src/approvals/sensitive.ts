// The one table of API actions that a Bearer caller may not run alone.
// A match is stored as a pending action and runs only when a person approves.
// See adr/ADR-021-approval-queue-idempotency-undo.md

export type Risk = "high" | "medium";

export type SensitiveRule = {
  /** Risk label of the action type, shown to the approver. */
  risk: Risk;
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  /** Route pattern as registered (`routeOptions.url`), anchored. */
  pattern: RegExp;
  /** Extra condition on the validated body (e.g. a destructive action name). */
  when?: (body: unknown) => boolean;
  /** French sentence shown to the approver. */
  summary: (ctx: SummaryContext) => string;
};

export type SummaryContext = {
  params: Record<string, string>;
  body: Record<string, unknown>;
};

const str = (value: unknown, max = 80): string => {
  const text = typeof value === "string" ? value.trim() : "";
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

type Address = { email?: unknown; address?: unknown };
const firstRecipient = (body: Record<string, unknown>): string => {
  const to = body["to"];
  if (!Array.isArray(to) || to.length === 0) return "";
  const first = to[0] as unknown;
  if (typeof first === "string") return first;
  if (isRecord(first)) {
    const a = first as Address;
    return str(a.email ?? a.address, 120);
  }
  return "";
};

const REPLY_WORDS: Record<string, string> = {
  accepted: "accepter",
  declined: "refuser",
  tentative: "accepter sous réserve",
  accept: "accepter",
  decline: "refuser",
  tentativelyaccept: "accepter sous réserve",
};

const replyWord = (body: Record<string, unknown>): string => {
  const raw = str(body["status"] ?? body["answer"] ?? body["reply"], 40);
  return REPLY_WORDS[raw.toLowerCase()] ?? (raw || "répondre à");
};

// Singular French label (with its article) of each record entity, for the summary.
const ENTITY_LABELS: Record<string, string> = {
  companies: "l'entreprise",
  contacts: "le contact",
  deals: "l'affaire",
  tasks: "la tâche",
  contact_notes: "la note de contact",
  company_notes: "la note d'entreprise",
  deal_notes: "la note d'affaire",
  tags: "l'étiquette",
  organizations: "l'organisation",
};

const ADMIN = /^\/api\/admin\//;

export const SENSITIVE: readonly SensitiveRule[] = [
  {
    risk: "high",
    method: "POST",
    pattern: /^\/api\/mail\/accounts\/:accountId\/send$/,
    summary: ({ body }) => {
      const to = firstRecipient(body);
      const subject = str(body["subject"], 120);
      return `Envoyer un mail${to ? ` à ${to}` : ""}${subject ? ` : ${subject}` : ""}`;
    },
  },
  {
    risk: "high",
    method: "POST",
    pattern: /^\/api\/contacts\/:id\/messages$/,
    summary: ({ params, body }) => {
      const subject = str(body["subject"], 120);
      return `Envoyer un mail au contact n° ${params["id"] ?? "?"}${subject ? ` : ${subject}` : ""}`;
    },
  },
  {
    risk: "high",
    method: "POST",
    pattern: /^\/api\/contacts\/merge$/,
    summary: ({ body }) =>
      `Fusionner le contact n° ${String(body["loser_id"])} dans le contact n° ${String(body["winner_id"])}`,
  },
  {
    risk: "high",
    method: "POST",
    pattern:
      /^\/api\/mail\/accounts\/:accountId\/messages\/:messageId\/invitation\/answer$/,
    summary: ({ body }) =>
      `Répondre à une invitation de calendrier : ${replyWord(body)}`,
  },
  {
    risk: "high",
    method: "POST",
    pattern: /^\/api\/calendar\/accounts\/:accountId\/events\/:eventId\/reply$/,
    summary: ({ body }) =>
      `Répondre à une invitation de calendrier : ${replyWord(body)}`,
  },
  {
    risk: "high",
    method: "POST",
    pattern: /^\/api\/mail\/accounts\/:accountId\/messages\/actions$/,
    when: (body) => isRecord(body) && body["action"] === "destroy",
    summary: ({ body }) =>
      `Supprimer définitivement ${Array.isArray(body["ids"]) ? body["ids"].length : "des"} mail(s)`,
  },
  {
    // An undo can delete (undoing a create) or overwrite a record: held like the
    // writes it reverses, whatever the entry is.
    risk: "medium",
    method: "POST",
    pattern: /^\/api\/undo\/:auditId$/,
    summary: ({ params }) =>
      `Annuler la modification enregistrée n° ${params["auditId"] ?? "?"}`,
  },
  {
    // A rule sends CRM data to an outside host: held for a person.
    risk: "high",
    method: "POST",
    pattern: /^\/api\/automations$/,
    summary: ({ body }) =>
      `Créer une automatisation « ${str(body["name"])} » (${body["action"] === "webhook" ? "appel signé vers un site externe" : "création de tâche"})`,
  },
  {
    risk: "medium",
    method: "PATCH",
    pattern: /^\/api\/automations\/:id$/,
    when: (body) => isRecord(body) && body["enabled"] === true,
    summary: ({ params }) =>
      `Activer l'automatisation n° ${params["id"] ?? "?"}`,
  },
  // Mailbox access in disguise: app passwords, forwarding filters, auto-reply.
  ...(["POST", "PATCH", "PUT", "DELETE"] as const).flatMap(
    (method): SensitiveRule[] => [
      {
        risk: "high",
        method,
        pattern: /^\/api\/phones\/app-passwords\//,
        summary: () =>
          method === "DELETE"
            ? "Révoquer un mot de passe d'application"
            : "Créer un mot de passe d'application (accès IMAP/SMTP à la messagerie)",
      },
      {
        risk: "high",
        method,
        pattern: /^\/api\/settings\/accounts\/:accountId\/filters/,
        summary: () =>
          "Modifier les filtres de la messagerie (redirections possibles)",
      },
      {
        risk: "high",
        method,
        pattern: /^\/api\/settings\/accounts\/:accountId\/auto-reply$/,
        summary: () => "Modifier la réponse automatique de la messagerie",
      },
    ],
  ),
  ...(["POST", "PATCH", "PUT", "DELETE"] as const).map(
    (method): SensitiveRule => ({
      risk: "high",
      method,
      pattern: ADMIN,
      summary: ({ params }) =>
        `Modifier l'administration (${method} ${Object.values(params).join("/") || "configuration"})`,
    }),
  ),
  {
    risk: "high",
    method: "DELETE",
    pattern: /^\/api\//,
    summary: ({ params }) =>
      params["entity"]
        ? `Supprimer ${ENTITY_LABELS[params["entity"]] ?? "l'élément"} n° ${params["id"] ?? "?"}`
        : "Supprimer un élément",
  },
];

/** The first rule that matches the route and body, or undefined. */
export function findSensitive(
  method: string,
  routePattern: string,
  body: unknown,
): SensitiveRule | undefined {
  return SENSITIVE.find(
    (rule) =>
      rule.method === method &&
      rule.pattern.test(routePattern) &&
      (rule.when?.(body) ?? true),
  );
}
