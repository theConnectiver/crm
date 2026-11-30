import { describe, expect, it } from "vitest";
import crmSource from "../root/CRM.tsx?raw";

const loginFiles = Object.keys(
  import.meta.glob("./*.{ts,tsx}", { eager: false }),
);
const supabasePages = Object.keys(
  import.meta.glob("../../supabase/*.{ts,tsx}", { eager: false }),
);

describe("login routes", () => {
  it("keeps no sign-up, recovery, confirmation or OAuth consent page", () => {
    expect(loginFiles.filter((f) => /Signup|Confirmation/i.test(f))).toEqual(
      [],
    );
    expect(supabasePages).toEqual([]);
  });

  it("registers no route for sign-up, password recovery or OAuth consent", () => {
    for (const path of [
      "sign-up",
      "forgot-password",
      "set-password",
      "oauth/consent",
      "signup-confirmation",
    ]) {
      expect(crmSource).not.toContain(path);
    }
    expect(crmSource).not.toMatch(
      /SignupPage|ForgotPasswordPage|OAuthConsentPage/,
    );
  });
});
