import { z } from "zod";

// Custom objects (CRM-8). See adr/ADR-l68-CRM-8-custom-object-storage.md
export const OBJECT_FIELD_TYPES = [
  "text",
  "number",
  "date",
  "choice",
  "link",
] as const;
export const LINK_TARGETS = ["contact", "company", "deal"] as const;
export type LinkTarget = (typeof LINK_TARGETS)[number];

const key = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, "must be snake_case");
const label = z.string().trim().min(1).max(120);

export const objectFieldSchema = z
  .strictObject({
    key,
    label,
    type: z.enum(OBJECT_FIELD_TYPES),
    required: z.boolean().default(false),
    options: z
      .array(z.string().trim().min(1).max(120))
      .max(100)
      .nullable()
      .default(null),
    target: z.enum(LINK_TARGETS).nullable().default(null),
  })
  .superRefine((f, ctx) => {
    const bad = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (f.type === "choice") {
      if (!f.options?.length) bad("options", "required for a choice field");
      else if (new Set(f.options).size !== f.options.length)
        bad("options", "must be unique");
    } else if (f.options !== null) bad("options", "only for a choice field");
    if (f.type === "link") {
      if (!f.target) bad("target", "required for a link field");
    } else if (f.target !== null) bad("target", "only for a link field");
  });
export type ObjectField = z.infer<typeof objectFieldSchema>;

const fieldsSchema = z
  .array(objectFieldSchema)
  .max(60)
  .refine((f) => new Set(f.map((x) => x.key)).size === f.length, {
    message: "field keys must be unique",
  });

export const createObjectBody = z.strictObject({
  key,
  label,
  label_plural: label,
  fields: fieldsSchema.default([]),
});
export const patchObjectBody = z
  .strictObject({ label, label_plural: label, fields: fieldsSchema })
  .partial();

/** Keys that would collide with the record envelope. */
export const RESERVED_KEYS = new Set(["id", "owner_id", "title"]);
