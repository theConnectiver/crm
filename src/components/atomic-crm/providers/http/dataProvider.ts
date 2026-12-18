import {
  HttpError,
  type DataProvider,
  type Identifier,
  type SortPayload,
} from "ra-core";
import type { ConfigurationContextValue } from "../../root/ConfigurationContext";
import type { CrmDataProvider } from "../types";
import type { Deal, SearchResourceName, SearchResult } from "../../types";
import type { MessagingSearch } from "../../search/messagingSearch";
import { filterToParams } from "./filters";
import { createHttpClient, type FetchLike } from "./httpClient";

/** Resources whose list and detail come from a summary view. */
const SUMMARY_VIEWS: Record<string, string> = {
  companies: "companies_summary",
  contacts: "contacts_summary",
  contact_notes: "contact_notes_summary",
  deal_notes: "deal_notes_summary",
};

/**
 * Resources the UI still names the old way. The owner picker and the "Responsable"
 * fields read `sales`; the server only has `users` (Stalwart accounts).
 */
const RESOURCE_ALIASES: Record<string, string> = { sales: "users" };

/** Shape a user like the Sale record the pickers expect: the e-mail is the display name. */
const userAsSale = (user: Record<string, any>) => ({
  ...user,
  first_name: user.email,
  last_name: "",
  administrator: user.role === "admin",
  disabled: false,
});

/** The settings store has no server entity: the app runs on its built-in defaults. */
const DEFAULT_CONFIGURATION_RECORD = { id: 1, config: {} };

const MAX_PAGE = 1000;
const DEFAULT_PAGINATION = { page: 1, perPage: 25 };
const MAX_IN_VALUES = 100;

const notAvailable = (what: string) => async (): Promise<never> => {
  throw new HttpError(`Not available yet: ${what}`, 501);
};

const totalOf = (contentRange: string | null): number | undefined => {
  const total = contentRange?.split("/")[1];
  return total === undefined || total === "*" ? undefined : Number(total);
};

const orderParam = (sort?: SortPayload): [string, string][] =>
  sort?.field
    ? [["order", `${sort.field}.${sort.order === "DESC" ? "desc" : "asc"}`]]
    : [];

const encode = (params: [string, string][]): string =>
  params.length === 0 ? "" : `?${new URLSearchParams(params).toString()}`;

/** Only the keys whose value changed: read-only columns are never resent. */
const changedFields = (
  data: Record<string, any>,
  previous?: Record<string, any>,
) =>
  Object.fromEntries(
    Object.entries(data).filter(
      ([key, value]) =>
        key !== "id" &&
        value !== undefined &&
        (!previous || JSON.stringify(value) !== JSON.stringify(previous[key])),
    ),
  );

/**
 * The server stores `contacts.has_newsletter` as 0/1 and rejects a boolean,
 * while the form's switch produces one: convert on the way out.
 */
const toWire = (resource: string, data: Record<string, any>) =>
  resource === "contacts" && typeof data.has_newsletter === "boolean"
    ? { ...data, has_newsletter: data.has_newsletter ? 1 : 0 }
    : data;

/** Reverse of `toWire`: the screens and the form always receive a boolean. */
const fromWire = (resource: string, row: any) =>
  (resource === "contacts" || resource === "contacts_summary") &&
  row &&
  "has_newsletter" in row
    ? { ...row, has_newsletter: !!row.has_newsletter }
    : row;

export const createHttpDataProvider = ({
  baseUrl = "",
  fetchImpl,
}: { baseUrl?: string; fetchImpl?: FetchLike } = {}): CrmDataProvider => {
  const http = createHttpClient({ baseUrl, fetchImpl });

  /** Sends one picked file to the attachments API and returns the stored reference. */
  const uploadFile = async (fi: Record<string, any>) => {
    const file = fi.rawFile as File;
    const { data } = await http.request<{
      id: string;
      src: string;
      name: string;
      mime: string;
    }>(`/api/attachments?name=${encodeURIComponent(file.name)}`, {
      method: "POST",
      file,
    });
    const { rawFile: _sent, ...rest } = fi;
    return {
      ...rest,
      src: data.src,
      path: data.id,
      title: fi.title ?? data.name,
      type: data.mime,
    };
  };

  /** Uploads every picked file (attachments, logo, avatar) and swaps it for its reference. */
  const withUploads = async (data: Record<string, any>) => {
    const isPicked = (value: any) =>
      value != null &&
      typeof value === "object" &&
      typeof File !== "undefined" &&
      value.rawFile instanceof File;
    const upload = async (value: any): Promise<any> =>
      Array.isArray(value)
        ? Promise.all(value.map(upload))
        : isPicked(value)
          ? uploadFile(value)
          : value;
    const entries = await Promise.all(
      Object.entries(data).map(async ([key, value]) => [
        key,
        await upload(value),
      ]),
    );
    return Object.fromEntries(entries);
  };

  const list = async (
    resource: string,
    filter: Record<string, unknown>,
    sort: SortPayload | undefined,
    limit: number,
    offset: number,
  ) => {
    const { data, headers } = await http.request<any[]>(
      `/api/${resource}${encode([
        ...filterToParams(filter),
        ...orderParam(sort),
        ["limit", String(limit)],
        ["offset", String(offset)],
      ])}`,
    );
    return {
      data: data.map((row) => fromWire(resource, row)),
      total: totalOf(headers.get("Content-Range")) ?? offset + data.length,
    };
  };

  /** `users` has no `disabled` or name columns: drop that filter, sort names by e-mail. */
  const salesQuery = (
    filter: Record<string, unknown> = {},
    sort?: SortPayload,
  ) => ({
    filter: Object.fromEntries(
      Object.entries(filter).filter(([key]) => key !== "disabled@neq"),
    ),
    sort:
      sort?.field === "first_name" || sort?.field === "last_name"
        ? { ...sort, field: "email" }
        : sort,
  });

  const getList: DataProvider["getList"] = async (resource, params) => {
    if (resource === "sales") {
      const { page, perPage } = params.pagination ?? DEFAULT_PAGINATION;
      const { filter, sort } = salesQuery(params.filter, params.sort);
      const { data, total } = await list(
        RESOURCE_ALIASES.sales,
        filter,
        sort,
        perPage,
        (page - 1) * perPage,
      );
      return { data: data.map(userAsSale), total };
    }
    if (resource === "activity_log") {
      const { page, perPage } = params.pagination ?? DEFAULT_PAGINATION;
      const offset = (page - 1) * perPage;
      const { data } = await http.request<any[]>(
        `/api/activity${encode([
          ...(params.filter?.company_id === undefined
            ? []
            : ([["company_id", String(params.filter.company_id)]] as [
                string,
                string,
              ][])),
          ["limit", String(perPage)],
          ["offset", String(offset)],
        ])}`,
      );
      return {
        // Snake_case view columns become camelCase, as the Activity type expects.
        data: data.map(({ contact_note, deal_note, ...row }) => ({
          ...row,
          contactNote: contact_note ?? undefined,
          dealNote: deal_note ?? undefined,
        })),
        // The endpoint sends no total: a full page means there may be more.
        total: offset + data.length + (data.length === perPage ? 1 : 0),
      };
    }
    const target = SUMMARY_VIEWS[resource] ?? resource;
    const { page, perPage } = params.pagination ?? DEFAULT_PAGINATION;
    return list(
      target,
      params.filter ?? {},
      params.sort,
      perPage,
      (page - 1) * perPage,
    );
  };

  const getOne: DataProvider["getOne"] = async (resource, { id }) => {
    if (resource === "configuration") {
      return { data: { ...DEFAULT_CONFIGURATION_RECORD, id } as any };
    }
    if (resource === "sales") {
      // The signed-in identity id is the session e-mail, not a numeric user id.
      if (!/^\d+$/.test(String(id))) {
        const { data } = await list(
          RESOURCE_ALIASES.sales,
          { "email@eq": String(id) },
          undefined,
          1,
          0,
        );
        if (data.length === 0) {
          throw new HttpError("Not found", 404);
        }
        return { data: userAsSale(data[0]) as any };
      }
      const { data } = await http.request<any>(
        `/api/${RESOURCE_ALIASES.sales}/${id}`,
      );
      return { data: userAsSale(data) as any };
    }
    const target = SUMMARY_VIEWS[resource] ?? resource;
    const { data } = await http.request(`/api/${target}/${id}`);
    return { data: fromWire(resource, data) as any };
  };

  const getMany: DataProvider["getMany"] = async (resource, { ids }) => {
    if (resource === "sales") {
      // Ids are numeric user ids or session e-mails (the identity id).
      const key = (id: unknown) => (/^\d+$/.test(String(id)) ? "id" : "email");
      const { data } = await getMany("users", {
        ids: ids.filter((id) => key(id) === "id"),
      });
      const emails = ids.filter((id) => key(id) === "email").map(String);
      const { data: byEmail } =
        emails.length === 0
          ? { data: [] }
          : await list(
              RESOURCE_ALIASES.sales,
              { "email@in": emails.join(",") },
              undefined,
              MAX_PAGE,
              0,
            );
      return { data: [...data, ...byEmail].map(userAsSale) };
    }
    const rows: any[] = [];
    for (let i = 0; i < ids.length; i += MAX_IN_VALUES) {
      const chunk = ids.slice(i, i + MAX_IN_VALUES);
      const { data } = await list(
        resource,
        { "id@in": chunk.join(",") },
        undefined,
        MAX_PAGE,
        0,
      );
      rows.push(...data);
    }
    return { data: rows };
  };

  const getManyReference: DataProvider["getManyReference"] = async (
    resource,
    { target, id, filter, sort, pagination = DEFAULT_PAGINATION },
  ) => {
    const { page, perPage } = pagination;
    return list(
      resource,
      { ...filter, [`${target}@eq`]: id },
      sort,
      perPage,
      (page - 1) * perPage,
    );
  };

  const create: DataProvider["create"] = async (resource, { data }) => {
    const { data: created } = await http.request<any>(`/api/${resource}`, {
      method: "POST",
      json: changedFields(toWire(resource, await withUploads(data))),
    });
    return { data: fromWire(resource, created) };
  };

  const update: DataProvider["update"] = async (
    resource,
    { id, data, previousData },
  ) => {
    if (resource === "configuration") {
      return notAvailable("saving the configuration (S2/U4)")();
    }
    const changes = changedFields(
      toWire(resource, await withUploads(data)),
      previousData,
    );
    // Nothing changed: no request. An empty PATCH on a read-only entity such
    // as contacts is refused with a 405 (a console error on every note added).
    if (previousData && Object.keys(changes).length === 0) {
      return { data: fromWire(resource, previousData) };
    }
    const { data: updated } = await http.request<any>(
      `/api/${resource}/${id}`,
      { method: "PATCH", json: changes },
    );
    return { data: fromWire(resource, updated) };
  };

  const remove: DataProvider["delete"] = async (resource, { id }) => {
    const { data } = await http.request<any>(`/api/${resource}/${id}`, {
      method: "DELETE",
    });
    return { data };
  };

  const dataProvider = {
    getList,
    getOne,
    getMany,
    getManyReference,
    create,
    update,
    delete: remove,
    updateMany: (async (resource, { ids, data }) => {
      const uploaded = toWire(resource, await withUploads(data));
      await Promise.all(
        ids.map((id) =>
          http.request(`/api/${resource}/${id}`, {
            method: "PATCH",
            json: changedFields(uploaded),
          }),
        ),
      );
      return { data: ids };
    }) as DataProvider["updateMany"],
    deleteMany: (async (resource, { ids }) => {
      await Promise.all(
        ids.map((id) =>
          http.request(`/api/${resource}/${id}`, { method: "DELETE" }),
        ),
      );
      return { data: ids };
    }) as DataProvider["deleteMany"],

    async unarchiveDeal(deal: Deal) {
      const { data: deals } = await list(
        "deals",
        { stage: deal.stage },
        { field: "index", order: "ASC" },
        MAX_PAGE,
        0,
      );
      // Re-index the stage from 1; the unarchived deal goes to the top.
      return Promise.all(
        deals.map((d: Deal, index: number) =>
          update("deals", {
            id: d.id,
            data: {
              ...d,
              index: d.id === deal.id ? 0 : index + 1,
              archived_at: d.id === deal.id ? null : d.archived_at,
            },
            previousData: d,
          }),
        ),
      );
    },
    async globalSearch(
      query: string,
      resources: readonly SearchResourceName[],
      maxResults: number,
    ): Promise<SearchResult[]> {
      const { data } = await http.request<SearchResult[]>(
        `/api/search${encode([
          ["q", query],
          ["resources", resources.join(",")],
          ["max_results", String(maxResults)],
        ])}`,
      );
      return data ?? [];
    },
    async searchMessaging(
      query: string,
      limit: number,
    ): Promise<MessagingSearch> {
      const { data } = await http.request<MessagingSearch>(
        `/api/search/messaging${encode([
          ["q", query],
          ["limit", String(limit)],
        ])}`,
      );
      return data ?? { mails: [], events: [], unavailable: [] };
    },
    // The settings store is a metadata parcel (S2/U4): until its entity
    // exists the app starts from its built-in defaults, with no request.
    async getConfiguration(): Promise<ConfigurationContextValue> {
      return {} as ConfigurationContextValue;
    },
    canManageUsers: false,
    updateConfiguration: notAvailable("saving the configuration (S2/U4)"),
    signUp: notAvailable("sign-up (the owner logs in through Stalwart)"),
    salesCreate: notAvailable(
      "user management (not supported by the HTTP backend)",
    ),
    salesUpdate: notAvailable(
      "user management (not supported by the HTTP backend)",
    ),
    updatePassword: notAvailable("passwords (Stalwart owns the login)"),
    isInitialized: notAvailable("the initialization state"),
    deleteContactIfUnused: async (id: Identifier) => {
      try {
        await http.request(`/api/contacts/${id}?ifUnused=1`, {
          method: "DELETE",
        });
        return true;
      } catch (error) {
        // 409: something references the contact, so it is kept.
        if ((error as { status?: number }).status === 409) return false;
        throw error;
      }
    },
    mergeContacts: async (loserId: Identifier, winnerId: Identifier) => {
      const { data } = await http.request<any>("/api/contacts/merge", {
        method: "POST",
        json: { loser_id: Number(loserId), winner_id: Number(winnerId) },
      });
      return data;
    },
  };
  return dataProvider as unknown as CrmDataProvider;
};
