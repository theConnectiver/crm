import { HttpError } from "ra-core";

import { errorKeyForStatus } from "../commons/errors";
import { i18nProvider } from "../commons/i18nProvider";

export type FetchLike = typeof fetch;

/** Default ceiling for a read or a JSON write; a hung request ends here. */
export const REQUEST_TIMEOUT_MS = 20_000;

export type HttpClient = {
  /** Sends the request and decodes the JSON body (null on 204). */
  request: <T = unknown>(
    path: string,
    init?: Omit<RequestInit, "body"> & {
      json?: unknown;
      file?: File;
      /** Overrides the default timeout; 0 disables it (long exports). Uploads have none. */
      timeoutMs?: number;
    },
  ) => Promise<{ data: T; headers: Headers }>;
};

const messageOf = (body: unknown, fallback: string): string => {
  if (body && typeof body === "object" && "message" in body) {
    const { message } = body as { message: unknown };
    if (typeof message === "string" && message !== "") return message;
  }
  return fallback;
};

/**
 * Thin fetch wrapper for the CRM API. The browser sends the session cookie
 * (same-origin) and the Sec-Fetch-Site header the server's CSRF check reads;
 * this code never sees or stores a credential.
 */
export const createHttpClient = ({
  baseUrl = "",
  fetchImpl,
}: {
  baseUrl?: string;
  fetchImpl?: FetchLike;
} = {}): HttpClient => ({
  async request(
    path,
    { json, file, headers, timeoutMs, signal: callerSignal, ...init } = {},
  ) {
    const doFetch = fetchImpl ?? fetch;
    const limit = timeoutMs ?? (file ? 0 : REQUEST_TIMEOUT_MS);
    const controller = new AbortController();
    let timedOut = false;
    const onCallerAbort = () => controller.abort(callerSignal?.reason);
    if (callerSignal?.aborted) onCallerAbort();
    else callerSignal?.addEventListener("abort", onCallerAbort);
    const timer =
      limit > 0
        ? setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, limit)
        : undefined;
    try {
      return await send();
    } catch (error) {
      // Only our own timer makes this a "too slow" error; a caller abort
      // stays the AbortError it is, which React Query ignores silently.
      if (timedOut && !callerSignal?.aborted) {
        throw Object.assign(
          new Error(i18nProvider.translate("crm.errors.timeout")),
          { name: "TimeoutError", key: "crm.errors.timeout" },
        );
      }
      throw error;
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    }

    async function send() {
      const response = await doFetch(`${baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        credentials: "same-origin",
        headers: {
          accept: "application/json",
          ...(json === undefined ? {} : { "content-type": "application/json" }),
          ...(file
            ? { "content-type": file.type || "application/octet-stream" }
            : {}),
          ...headers,
        },
        ...(json !== undefined
          ? { body: JSON.stringify(json) }
          : file
            ? { body: file }
            : {}),
      });
      const text = await response.text();
      let body: unknown = null;
      if (text !== "") {
        try {
          body = JSON.parse(text);
        } catch {
          body = text;
        }
      }
      if (!response.ok) {
        // A server failure never shows its raw text ("Internal Server Error"):
        // the message is already a sentence in the interface language, and the
        // catalogue key stays in `key` for the toasts that translate it. A 4xx
        // keeps the server's own sentence, which callers read to tell causes apart
        // (and which `errorKey` matches against the known validations), so it
        // carries no `key`.
        const key = errorKeyForStatus(response.status);
        if (response.status >= 500) {
          throw Object.assign(
            new HttpError(i18nProvider.translate(key), response.status, body),
            { key },
          );
        }
        const retryAfter = Number(response.headers.get("retry-after"));
        throw Object.assign(
          new HttpError(messageOf(body, key), response.status, body),
          Number.isFinite(retryAfter) && retryAfter > 0
            ? { retryAfterSeconds: retryAfter }
            : {},
        );
      }
      return { data: body as never, headers: response.headers };
    }
  },
});
