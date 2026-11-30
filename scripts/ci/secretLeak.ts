// Secret-leak helper for the CI (parcel CI3). It plants fake secrets, generated
// at run time so that no secret value is ever written in the repository, and
// looks for them on the four surfaces where a leak shows: logs, URLs, headers
// and bodies. A value counts as leaked when it appears raw, URL-encoded,
// JSON-escaped or base64-encoded.

import { randomBytes } from "node:crypto";

type HeaderValue = string | string[] | number | undefined;

export type Surfaces = {
  logs: readonly string[];
  urls: readonly string[];
  headers: readonly Readonly<Record<string, HeaderValue>>[];
  bodies: readonly string[];
};

export type Leak = {
  secret: string;
  surface: keyof Surfaces;
  index: number;
  form: string;
};

/** A synthetic secret: a label plus random hex, different on every run. */
export function fakeSecret(label: string): string {
  return `fake-${label}-${randomBytes(12).toString("hex")}`;
}

/** The forms a secret can take once it is serialized somewhere. */
export function secretForms(secret: string): Record<string, string> {
  return {
    raw: secret,
    "url-encoded": encodeURIComponent(secret),
    "json-escaped": JSON.stringify(secret).slice(1, -1),
    base64: Buffer.from(secret).toString("base64"),
  };
}

function inText(text: string, secret: string): string | undefined {
  for (const [form, value] of Object.entries(secretForms(secret))) {
    if (value.length > 0 && text.includes(value)) return form;
  }
  return undefined;
}

/** Every place where one of the secrets shows up. Empty means clean. */
export function findLeaks(
  secrets: readonly string[],
  surfaces: Surfaces,
): Leak[] {
  const leaks: Leak[] = [];
  const texts: [keyof Surfaces, readonly string[]][] = [
    ["logs", surfaces.logs],
    ["urls", surfaces.urls],
    ["bodies", surfaces.bodies],
    // Header names and values both count.
    [
      "headers",
      surfaces.headers.map((headers) =>
        Object.entries(headers)
          .map(([name, value]) => `${name}: ${[value ?? ""].flat().join(", ")}`)
          .join("\n"),
      ),
    ],
  ];
  for (const secret of secrets) {
    for (const [surface, items] of texts) {
      items.forEach((text, index) => {
        const form = inText(text, secret);
        if (form) leaks.push({ secret, surface, index, form });
      });
    }
  }
  return leaks;
}

/** A readable failure message that never prints the secret itself. */
export function describeLeaks(leaks: readonly Leak[]): string {
  return leaks
    .map((leak) => `${leak.surface}[${leak.index}] (${leak.form})`)
    .join(", ");
}

/** What a recording peer saw, in the shape `findLeaks` reads. */
export function emptySurfaces(): {
  logs: string[];
  urls: string[];
  headers: Record<string, HeaderValue>[];
  bodies: string[];
} {
  return { logs: [], urls: [], headers: [], bodies: [] };
}
