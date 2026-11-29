import { z } from "zod";
import { ENTITIES } from "../records/entities.ts";

export const FIELD_TYPES = [
  "text",
  "number",
  "date",
  "select",
  "boolean",
] as const;

/** Entities whose records carry a custom_data column. */
const CUSTOM_ENTITIES = Object.entries(ENTITIES)
  .filter(([, e]) => "custom_data" in e.columns)
  .map(([name]) => name);

const key = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/, "must be snake_case");
const label = z.string().min(1).max(120);
const entity = z.enum(CUSTOM_ENTITIES as [string, ...string[]]);

export type Resource = {
  /** URL segment under /api/meta/ and audit entity suffix. */
  path: string;
  table: string;
  /** Columns holding JSON; booleans are the ones in `bools`. */
  json: string[];
  bools: string[];
  /** Create schema; an update merges the patch into the row and re-parses it. */
  schema: z.ZodType<Record<string, unknown>>;
  /** Fixed once created (changing a type or key would orphan stored values). */
  immutable: string[];
  orderBy: string;
};

const fieldSchema = z
  .strictObject({
    entity,
    key,
    label,
    type: z.enum(FIELD_TYPES),
    required: z.boolean().default(false),
    options: z
      .array(z.string().min(1).max(120))
      .max(200)
      .nullable()
      .default(null),
  })
  .superRefine((f, ctx) => {
    if (f.type === "select") {
      if (!f.options || f.options.length === 0)
        ctx.addIssue({
          code: "custom",
          path: ["options"],
          message: "required for a select field",
        });
      else if (new Set(f.options).size !== f.options.length)
        ctx.addIssue({
          code: "custom",
          path: ["options"],
          message: "must be unique",
        });
    } else if (f.options !== null) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "only for a select field",
      });
    }
  });

export const RESOURCES: Resource[] = [
  {
    path: "entities",
    table: "entity_defs",
    json: [],
    bools: [],
    schema: z.strictObject({ name: entity, label }),
    immutable: ["name"],
    orderBy: "id",
  },
  {
    path: "fields",
    table: "field_defs",
    json: ["options"],
    bools: ["required"],
    schema: fieldSchema,
    immutable: ["entity", "key", "type"],
    orderBy: "entity, id",
  },
  {
    path: "pipelines",
    table: "pipeline_defs",
    json: [],
    bools: [],
    schema: z.strictObject({ key, label }),
    immutable: ["key"],
    orderBy: "id",
  },
  {
    path: "stages",
    table: "stage_defs",
    json: [],
    bools: [],
    schema: z.strictObject({
      pipeline_id: z.number().int().min(1),
      key,
      label,
      position: z.number().int().min(0).default(0),
      color: z.string().max(32).nullable().default(null),
    }),
    immutable: ["pipeline_id", "key"],
    orderBy: "pipeline_id, position, id",
  },
  {
    path: "views",
    table: "view_defs",
    json: ["filters", "columns"],
    bools: [],
    schema: z.strictObject({
      entity,
      name: label,
      filters: z.record(z.string(), z.string()).default({}),
      sort: z.string().max(200).nullable().default(null),
      columns: z.array(z.string().max(120)).max(100).nullable().default(null),
    }),
    immutable: ["entity"],
    orderBy: "entity, id",
  },
];
