import { z } from "zod";
import { HttpError } from "../errors.ts";
import type { MirrorInput } from "../stalwart/mapping.ts";

// Which contact fields Stalwart owns (they go to the card first) and which
// belong to the CRM (they are written locally). ADR-004.

export const STALWART_FIELDS = [
  "first_name",
  "last_name",
  "title",
  "background",
  "linkedin_url",
  "avatar",
  "email_jsonb",
  "phone_jsonb",
] as const;

const kind = z.enum(["Work", "Home", "Other"]).nullish();
const text = (max: number) => z.string().max(max).nullable();

const isLinkedinUrl = (value: string): boolean => {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      (url.hostname === "linkedin.com" ||
        url.hostname.endsWith(".linkedin.com"))
    );
  } catch {
    return false;
  }
};
const isAvatarSrc = (value: string): boolean =>
  value.startsWith("https://") ||
  /^data:image\/(png|jpeg|gif|webp);base64,/.test(value);

const schema = z.strictObject({
  first_name: text(200),
  last_name: text(200),
  title: text(300),
  background: text(20_000),
  linkedin_url: z
    .string()
    .max(2048)
    .refine(isLinkedinUrl, "expected an https://linkedin.com URL")
    .nullable(),
  avatar: z
    .object({
      src: z
        .string()
        .min(1)
        .max(2048)
        .refine(isAvatarSrc, "expected an https: or data:image URL"),
    })
    .nullable(),
  email_jsonb: z
    .array(
      z.object({
        email: z
          .string()
          .trim()
          .max(320)
          .regex(/^[^\s@]+@[^\s@]+$/, "not an e-mail address"),
        type: kind,
      }),
    )
    .max(50)
    .nullable(),
  phone_jsonb: z
    .array(z.object({ number: z.string().trim().min(1).max(64), type: kind }))
    .max(50)
    .nullable(),
});

export const hasStalwartFields = (body: Record<string, unknown>): boolean =>
  STALWART_FIELDS.some((name) => name in body);

/** Split a request body: the Stalwart-owned part and everything else. */
export function splitBody(body: unknown): {
  stalwart: Record<string, unknown>;
  local: Record<string, unknown>;
} {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new HttpError(400, "body: expected an object");
  }
  const stalwart: Record<string, unknown> = {};
  const local: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(body)) {
    if ((STALWART_FIELDS as readonly string[]).includes(key)) {
      stalwart[key] = value;
    } else {
      local[key] = value;
    }
  }
  return { stalwart, local };
}

/** Validate the Stalwart-owned part and turn it into a mirror input (`null` clears). */
export function parseStalwartFields(
  stalwart: Record<string, unknown>,
): MirrorInput {
  const result = schema.partial().safeParse(stalwart);
  if (!result.success) {
    // Paths and codes only: never echo submitted values.
    throw new HttpError(
      400,
      result.error.issues
        .map((i) => `${i.path.join(".") || "body"}: ${i.message}`)
        .join("; "),
    );
  }
  const v = result.data;
  const input: MirrorInput = {};
  for (const name of [
    "first_name",
    "last_name",
    "title",
    "background",
    "linkedin_url",
    "avatar",
  ] as const) {
    if (v[name] !== undefined) Object.assign(input, { [name]: v[name] });
  }
  if (v.email_jsonb !== undefined) {
    input.email_jsonb = (v.email_jsonb ?? []).map((e) => ({
      email: e.email,
      type: e.type ?? "Other",
    }));
  }
  if (v.phone_jsonb !== undefined) {
    input.phone_jsonb = (v.phone_jsonb ?? []).map((p) => ({
      number: p.number,
      type: p.type ?? "Other",
    }));
  }
  return input;
}
