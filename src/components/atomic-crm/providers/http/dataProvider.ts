import { HttpError, type DataProvider, type SortPayload } from "ra-core";
import type { ConfigurationContextValue } from "../../root/ConfigurationContext";
import type { CrmDataProvider } from "../types";
import type { Deal, SearchResourceName, SearchResult } from "../../types";
import { filterToParams } from "./filters";
import { createHttpClient, type FetchLike } from "./httpClient";

/** Resources whose list and detail come from a summary view. */
const SUMMARY_VIEWS: Record<string, string> = {
  companies: "companies_summary",
  contacts: "contacts_summary",
};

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
      data,
      total: totalOf(headers.get("Content-Range")) ?? offset + data.length,
    };
  };

  const getList: DataProvider["getList"] = async (resource, params) => {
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
    const target = SUMMARY_VIEWS[resource] ?? resource;
    const { data } = await http.request(`/api/${target}/${id}`);
    return { data: data as any };
  };

  const getMany: DataProvider["getMany"] = async (resource, { ids }) => {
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
      json: changedFields(await withUploads(data)),
    });
    return { data: created };
  };

  const update: DataProvider["update"] = async (
    resource,
    { id, data, previousData },
  ) => {
    const { data: updated } = await http.request<any>(
      `/api/${resource}/${id}`,
      {
        method: "PATCH",
        json: changedFields(await withUploads(data), previousData),
      },
    );
    return { data: updated };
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
      const uploaded = await withUploads(data);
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
    // The settings store is a metadata parcel (S2/U4): until its entity
    // exists the app starts from its built-in defaults.
    async getConfiguration(): Promise<ConfigurationContextValue> {
      try {
        const { data } = await http.request<any>("/api/configuration/1");
        return (data?.config as ConfigurationContextValue) ?? {};
      } catch (error) {
        if (error instanceof HttpError && [400, 404].includes(error.status)) {
          return {} as ConfigurationContextValue;
        }
        throw error;
      }
    },
    updateConfiguration: notAvailable("saving the configuration (S2/U4)"),
    signUp: notAvailable("sign-up (the owner logs in through Stalwart)"),
    salesCreate: notAvailable("user management (removed with Supabase, U2)"),
    salesUpdate: notAvailable("user management (removed with Supabase, U2)"),
    updatePassword: notAvailable("passwords (Stalwart owns the login)"),
    isInitialized: notAvailable("the initialization state"),
    mergeContacts: notAvailable("merging contacts (S6)"),
  };
  return dataProvider as unknown as CrmDataProvider;
};
