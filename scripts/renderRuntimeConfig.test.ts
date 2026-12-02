import { describe, expect, it } from "vitest";
import { renderRuntimeConfig } from "./renderRuntimeConfig.ts";

// Runs the rendered config.js the way the browser does, against a fake window.
const loadConfig = (env: Record<string, string | undefined>) => {
  const fakeWindow: { _atomicCrmConfig?: unknown } = {};
  new Function("window", renderRuntimeConfig(env))(fakeWindow);
  return fakeWindow._atomicCrmConfig;
};

describe("renderRuntimeConfig", () => {
  it("exposes the deployment settings to the app", () => {
    expect(
      loadConfig({
        VITE_SUPABASE_URL: "https://acme.supabase.co",
        VITE_SB_PUBLISHABLE_KEY: "sb_publishable_acme",
        VITE_INBOUND_EMAIL: "crm@inbound.acme.com",
        VITE_ATTACHMENTS_BUCKET: "files",
      }),
    ).toEqual({
      supabaseUrl: "https://acme.supabase.co",
      supabasePublishableKey: "sb_publishable_acme",
      inboundEmail: "crm@inbound.acme.com",
      attachmentsBucket: "files",
    });
  });

  it("never writes other environment variables, which may be secrets", () => {
    const script = renderRuntimeConfig({
      VITE_SUPABASE_URL: "https://acme.supabase.co",
      SERVICE_ROLE_KEY: "secret-service-role-key",
      SUPABASE_DB_PASSWORD: "secret-db-password",
    });

    expect(script).not.toContain("secret");
  });

  it("never writes the VAPID private key", () => {
    const script = renderRuntimeConfig({
      VITE_SUPABASE_URL: "https://acme.supabase.co",
      VAPID_PRIVATE_KEY: "vapid-private-value",
      VITE_VAPID_PRIVATE_KEY: "vapid-private-value",
    });

    expect(script).not.toContain("vapid-private-value");
  });

  it("leaves out unset and empty settings", () => {
    expect(
      loadConfig({
        VITE_SUPABASE_URL: "https://acme.supabase.co",
        VITE_INBOUND_EMAIL: "",
      }),
    ).toEqual({ supabaseUrl: "https://acme.supabase.co" });
  });

  it("turns the flags into booleans", () => {
    expect(loadConfig({ VITE_IS_DEMO: "true" })).toEqual({ isDemo: true });
    expect(loadConfig({ VITE_IS_DEMO: "false" })).toEqual({ isDemo: false });
  });
});
