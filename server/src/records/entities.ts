/**
 * Static whitelist of entities and columns. Column and table names that reach
 * SQL come only from here, never from a request. S2 will extend this from
 * metadata; a test checks it against the real schema so it cannot drift.
 */
export type ColumnKind = "integer" | "text" | "json";

export type Column = {
  kind: ColumnKind;
  /** Must be present on create (NOT NULL without a default). */
  required?: boolean;
  /** Set by the database or the server, never by the client. */
  readOnly?: boolean;
};

/** A table whose rows are removed by a foreign key cascade from this entity. */
export type Child = {
  entity: string;
  column: string;
  /** "detach": the column is set to NULL instead of removing the row. */
  onDelete?: "detach";
};

export type Entity = {
  table: string;
  columns: Record<string, Column>;
  /** Contacts are owned by Stalwart: the generic write is closed, contacts/writeThrough.ts opens it. */
  readOnly?: boolean;
  /** Columns a read-only entity still accepts on update (CRM-only fields). */
  writableColumns?: string[];
  /** Column refreshed with the current time on every update. */
  touch?: string;
  /** Text columns the `q` search parameter looks in. No list: `q` is refused. */
  search?: string[];
  /** Column a role scope filters on, when it is not `owner_id` (users: their own id). */
  ownerColumn?: string;
  children?: Child[];
};

const id: Column = { kind: "integer", readOnly: true };
const int: Column = { kind: "integer" };
const text: Column = { kind: "text" };
const json: Column = { kind: "json" };
const createdAt: Column = { kind: "text", readOnly: true };
const req = (column: Column): Column => ({ ...column, required: true });

export const ENTITIES = {
  companies: {
    table: "companies",
    search: [
      "name",
      "phone_number",
      "website",
      "zipcode",
      "city",
      "state_abbr",
    ],
    children: [
      { entity: "contacts", column: "company_id", onDelete: "detach" },
      { entity: "deals", column: "company_id" },
      { entity: "company_notes", column: "company_id" },
    ],
    columns: {
      id,
      created_at: createdAt,
      name: req(text),
      sector: text,
      size: int,
      linkedin_url: text,
      website: text,
      phone_number: text,
      address: text,
      zipcode: text,
      city: text,
      state_abbr: text,
      sales_id: int,
      context_links: json,
      country: text,
      description: text,
      revenue: text,
      tax_identifier: text,
      logo: json,
      owner_id: int,
      organization_id: int,
      custom_data: json,
    },
  },
  contacts: {
    table: "contact_refs",
    readOnly: true,
    // CRM-only columns: written locally. The Stalwart-owned ones (names, e-mails,
    // phones, ...) go through contacts/writeThrough.ts.
    writableColumns: [
      "gender",
      "first_seen",
      "last_seen",
      "has_newsletter",
      "status",
      "tags",
      "sales_id",
      "owner_id",
      "organization_id",
      "custom_data",
    ],
    children: [
      { entity: "contact_notes", column: "contact_id" },
      { entity: "tasks", column: "contact_id" },
    ],
    columns: {
      id,
      stalwart_id: req(text),
      address_book_id: text,
      state: text,
      first_name: text,
      last_name: text,
      gender: text,
      title: text,
      background: text,
      avatar: json,
      first_seen: text,
      last_seen: text,
      has_newsletter: int,
      status: text,
      tags: json,
      company_id: int,
      sales_id: int,
      linkedin_url: text,
      email_jsonb: json,
      phone_jsonb: json,
      synced_at: text,
      owner_id: int,
      organization_id: int,
      custom_data: json,
    },
  },
  contact_notes: {
    table: "contact_notes",
    columns: {
      id,
      contact_id: req(int),
      text,
      date: text,
      sales_id: int,
      status: text,
      attachments: json,
      owner_id: int,
      custom_data: json,
    },
  },
  company_notes: {
    table: "company_notes",
    columns: {
      id,
      company_id: req(int),
      text,
      date: text,
      sales_id: int,
      owner_id: int,
      custom_data: json,
    },
  },
  deals: {
    table: "deals",
    search: ["name", "description"],
    touch: "updated_at",
    children: [{ entity: "deal_notes", column: "deal_id" }],
    columns: {
      id,
      name: req(text),
      company_id: int,
      contact_ids: json,
      categories: json,
      stage: req(text),
      description: text,
      amount: int,
      created_at: createdAt,
      updated_at: { kind: "text", readOnly: true },
      archived_at: text,
      expected_closing_date: text,
      sales_id: int,
      index: int,
      owner_id: int,
      organization_id: int,
      custom_data: json,
    },
  },
  deal_notes: {
    table: "deal_notes",
    columns: {
      id,
      deal_id: req(int),
      type: text,
      text,
      date: text,
      sales_id: int,
      attachments: json,
      owner_id: int,
      custom_data: json,
    },
  },
  tags: {
    table: "tags",
    columns: { id, name: req(text), color: req(text), custom_data: json },
  },
  tasks: {
    table: "tasks",
    columns: {
      id,
      contact_id: req(int),
      type: text,
      text,
      due_date: text,
      done_date: text,
      sales_id: int,
      created_at: createdAt,
      owner_id: int,
      custom_data: json,
    },
  },
  organizations: {
    table: "organizations",
    search: ["name"],
    children: [
      { entity: "contacts", column: "organization_id", onDelete: "detach" },
      { entity: "companies", column: "organization_id", onDelete: "detach" },
      { entity: "deals", column: "organization_id", onDelete: "detach" },
    ],
    columns: { id, name: req(text), created_at: createdAt },
  },
  /** CRM users, for the owner picker. Managed in Administration, never here. */
  users: {
    table: "crm_users",
    readOnly: true,
    ownerColumn: "id",
    columns: { id, email: text, role: text },
  },
  /** Notes with the author's email, for display. */
  contact_notes_summary: {
    table: "contact_notes_summary",
    readOnly: true,
    columns: {
      id,
      contact_id: int,
      text,
      date: text,
      sales_id: int,
      status: text,
      attachments: json,
      custom_data: json,
      owner_id: int,
      owner_email: text,
    },
  },
  deal_notes_summary: {
    table: "deal_notes_summary",
    readOnly: true,
    columns: {
      id,
      deal_id: int,
      type: text,
      text,
      date: text,
      sales_id: int,
      attachments: json,
      custom_data: json,
      owner_id: int,
      owner_email: text,
    },
  },
  companies_summary: {
    table: "companies_summary",
    search: [
      "name",
      "phone_number",
      "website",
      "zipcode",
      "city",
      "state_abbr",
    ],
    readOnly: true,
    columns: {
      id,
      created_at: createdAt,
      name: text,
      sector: text,
      size: int,
      linkedin_url: text,
      website: text,
      phone_number: text,
      address: text,
      zipcode: text,
      city: text,
      state_abbr: text,
      sales_id: int,
      context_links: json,
      country: text,
      description: text,
      revenue: text,
      tax_identifier: text,
      logo: json,
      owner_id: int,
      organization_id: int,
      owner_email: text,
      organization_name: text,
      nb_deals: int,
      nb_contacts: int,
    },
  },
  contacts_summary: {
    table: "contacts_summary",
    search: [
      "first_name",
      "last_name",
      "company_name",
      "title",
      "email_fts",
      "phone_fts",
      "background",
    ],
    readOnly: true,
    columns: {
      id,
      first_name: text,
      last_name: text,
      gender: text,
      title: text,
      background: text,
      avatar: json,
      first_seen: text,
      last_seen: text,
      has_newsletter: int,
      status: text,
      tags: json,
      company_id: int,
      sales_id: int,
      linkedin_url: text,
      email_jsonb: json,
      phone_jsonb: json,
      email_fts: text,
      phone_fts: text,
      company_name: text,
      nb_tasks: int,
      owner_id: int,
      organization_id: int,
      owner_email: text,
      organization_name: text,
      is_draft: int,
    },
  },
} satisfies Record<string, Entity>;

export type EntityName = keyof typeof ENTITIES;

export const ENTITY_NAMES = Object.keys(ENTITIES) as [
  EntityName,
  ...EntityName[],
];

export function entityOf(name: string): Entity & { name: string } {
  if (!Object.hasOwn(ENTITIES, name)) throw new Error(`Unknown entity ${name}`);
  return { name, ...(ENTITIES as Record<string, Entity>)[name]! };
}

export function columnOf(entity: Entity, name: string): Column | undefined {
  return Object.hasOwn(entity.columns, name) ? entity.columns[name] : undefined;
}
