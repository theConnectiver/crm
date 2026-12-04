/**
 * Deployment settings (inbound email, attachments...), read at runtime
 * so that one build can be deployed to any environment.
 *
 * They come from window._atomicCrmConfig, set by the config.js file that
 * index.html loads before the app, rendered by scripts/renderRuntimeConfig.ts.
 */
export interface RuntimeConfig {
  /** "http": the CRM's own API and login. */
  backend?: "http";
  isDemo?: boolean;
  inboundEmail?: string;
  attachmentsBucket?: string;
}

declare global {
  interface Window {
    _atomicCrmConfig?: RuntimeConfig;
  }
}

export const config: RuntimeConfig = window._atomicCrmConfig ?? {};
