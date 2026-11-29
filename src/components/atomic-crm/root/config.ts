/**
 * Deployment settings (Supabase instance, inbound email...), read at runtime
 * so that one build can be deployed to any environment.
 *
 * They come from window._atomicCrmConfig, set by the config.js file that
 * index.html loads before the app, rendered by scripts/renderRuntimeConfig.ts.
 */
export interface RuntimeConfig {
  /** "http": the CRM's own API and OIDC login. Unset: Supabase. */
  backend?: "http" | "supabase";
  supabaseUrl?: string;
  supabasePublishableKey?: string;
  isDemo?: boolean;
  inboundEmail?: string;
  attachmentsBucket?: string;
  googleWorkplaceDomain?: string;
  disableEmailPasswordAuthentication?: boolean;
}

declare global {
  interface Window {
    _atomicCrmConfig?: RuntimeConfig;
  }
}

export const config: RuntimeConfig = window._atomicCrmConfig ?? {};
