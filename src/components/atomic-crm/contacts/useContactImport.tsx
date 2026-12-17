import { useDataProvider } from "ra-core";
import { useCallback, useMemo } from "react";

import type { Tag } from "../types";
import type { ReportImportError } from "../dataImport/types";
import { createEachRow } from "../dataImport/createEachRow";
import { ImportDateError, parseImportDate } from "../dataImport/parseDate";
import { fetchRecordsWithCache } from "../dataImport/fetchRecordsWithCache";
import { useCompanyResolver } from "../dataImport/useCompanyResolver";

export type ContactImportSchema = {
  first_name: string;
  last_name: string;
  gender: string;
  title: string;
  company: string;
  email_work: string;
  email_home: string;
  email_other: string;
  phone_work: string;
  phone_home: string;
  phone_other: string;
  background: string;
  avatar: string;
  first_seen: string;
  last_seen: string;
  has_newsletter: string;
  status: string;
  tags: string;
  linkedin_url: string;
};

export function useContactImport() {
  const today = new Date().toISOString();
  const dataProvider = useDataProvider();

  const getCompanies = useCompanyResolver();

  // Tags cache to avoid creating the same tag multiple times and costly roundtrips
  // Cache is dependent of dataProvider, so it's safe to use it as a dependency
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const tagsCache = useMemo(() => new Map<string, Tag>(), [dataProvider]);
  const getTags = useCallback(
    async (names: string[]) =>
      fetchRecordsWithCache<Tag>(
        "tags",
        tagsCache,
        names,
        (name) => ({
          name,
          color: "#f9f9f9",
        }),
        dataProvider,
      ),
    [tagsCache, dataProvider],
  );

  const processBatch = useCallback(
    async (batch: ContactImportSchema[], report?: ReportImportError) => {
      const [companies, tags] = await Promise.all([
        getCompanies(
          batch
            .map((contact) => contact.company?.trim())
            .filter((name) => name),
        ),
        getTags(batch.flatMap((batch) => parseTags(batch.tags))),
      ]);

      return createEachRow(
        batch.map(
          async (
            {
              first_name,
              last_name,
              gender,
              title,
              email_work,
              email_home,
              email_other,
              phone_work,
              phone_home,
              phone_other,
              background,
              first_seen,
              last_seen,
              has_newsletter,
              status,
              company: companyName,
              tags: tagNames,
              linkedin_url,
            },
            index,
          ) => {
            const seen = (column: string, value: string | undefined) => {
              const text = value?.trim();
              if (!text) return today;
              const parsed = parseImportDate(text);
              if (!parsed.ok) {
                throw new ImportDateError(index + 1, column, text, parsed.code);
              }
              return parsed.iso;
            };

            const email_jsonb = [
              { email: email_work, type: "Work" },
              { email: email_home, type: "Home" },
              { email: email_other, type: "Other" },
            ].filter(({ email }) => email);
            const phone_jsonb = [
              { number: phone_work, type: "Work" },
              { number: phone_home, type: "Home" },
              { number: phone_other, type: "Other" },
            ].filter(({ number }) => number);
            const company = companyName?.trim()
              ? companies.get(companyName.trim())
              : undefined;
            const tagList = parseTags(tagNames)
              .map((name) => tags.get(name))
              .filter((tag): tag is Tag => !!tag);

            return dataProvider.create("contacts", {
              data: {
                first_name,
                last_name,
                gender,
                title,
                email_jsonb,
                phone_jsonb,
                background,
                first_seen: seen("first_seen", first_seen),
                last_seen: seen("last_seen", last_seen),
                has_newsletter: parseBoolean(has_newsletter),
                status,
                company_id: company?.id,
                tags: tagList.map((tag) => tag.id),
                linkedin_url: linkedin_url?.trim() || undefined,
              },
            });
          },
        ),
        report,
      );
    },
    [dataProvider, getCompanies, getTags, today],
  );

  return processBatch;
}

// An empty cell is "no answer", not false; the server rejects a blank string.
const parseBoolean = (value: unknown) =>
  typeof value === "boolean"
    ? value
    : ["true", "1", "yes", "oui"].includes(
        String(value ?? "")
          .trim()
          .toLowerCase(),
      );

const parseTags = (tags: string) =>
  tags
    ?.split(",")
    ?.map((tag: string) => tag.trim())
    ?.filter((tag: string) => tag) ?? [];
