import { HttpError } from "ra-core";

import { errorKeyForStatus } from "../commons/errors";

export type FetchLike = typeof fetch;

export type HttpClient = {
  /** Sends the request and decodes the JSON body (null on 204). */
  request: <T = unknown>(
    path: string,
    init?: Omit<RequestInit, "body"> & { json?: unknown; file?: File },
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
  async request(path, { json, file, headers, ...init } = {}) {
    const doFetch = fetchImpl ?? fetch;
    const response = await doFetch(`${baseUrl}${path}`, {
      ...init,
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
      // The message is a catalogue key a toast translates: a server failure
      // never shows its raw text ("Internal Server Error"). A 4xx keeps the
      // server's own sentence, which callers read to tell causes apart.
      const key = errorKeyForStatus(response.status);
      throw new HttpError(
        response.status >= 500 ? key : messageOf(body, key),
        response.status,
        body,
      );
    }
    return { data: body as never, headers: response.headers };
  },
});
