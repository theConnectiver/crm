import { createPublicKey, verify } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensureLocalSecrets } from "./localSecrets";

describe("ensureLocalSecrets", () => {
  let root: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "local-secrets-"));
    writeFileSync(
      path.join(root, ".env.development"),
      "VITE_SB_PUBLISHABLE_KEY=sb_publishable_test\n",
    );
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const read = (file: string) => readFileSync(path.join(root, file), "utf8");

  it("creates the three local secret files when they are missing", () => {
    const created = ensureLocalSecrets(root);

    expect(created.sort()).toEqual([
      ".env.e2e",
      "supabase/functions/.env",
      "supabase/signing_keys.json",
    ]);
    expect(read("supabase/functions/.env")).toContain(
      "SB_PUBLISHABLE_KEY=sb_publishable_test",
    );
  });

  it("signs the e2e service role token with the generated signing key", () => {
    ensureLocalSecrets(root);
    const [jwk] = JSON.parse(read("supabase/signing_keys.json")) as Record<
      string,
      unknown
    >[];
    const token = /^SERVICE_ROLE_KEY=(.+)$/m.exec(read(".env.e2e"))![1]!;
    const [header, payload, signature] = token.split(".") as [
      string,
      string,
      string,
    ];

    const valid = verify(
      "sha256",
      Buffer.from(`${header}.${payload}`),
      {
        key: createPublicKey({
          key: { ...jwk, d: undefined } as never,
          format: "jwk",
        }),
        dsaEncoding: "ieee-p1363",
      },
      Buffer.from(signature, "base64url"),
    );

    expect(valid).toBe(true);
    expect(JSON.parse(Buffer.from(payload, "base64url").toString()).role).toBe(
      "service_role",
    );
  });

  it("leaves existing files untouched on a second run", () => {
    ensureLocalSecrets(root);
    const before = read(".env.e2e");

    const created = ensureLocalSecrets(root);

    expect(created).toEqual([]);
    expect(read(".env.e2e")).toBe(before);
  });
});
