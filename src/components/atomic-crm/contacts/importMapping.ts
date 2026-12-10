import * as Papa from "papaparse";

/** Contact fields a CSV column can be mapped to, in the order the mapping step lists them. */
export const CONTACT_IMPORT_FIELDS = [
  "first_name",
  "last_name",
  "company",
  "title",
  "email_work",
  "email_home",
  "email_other",
  "phone_work",
  "phone_home",
  "phone_other",
  "gender",
  "background",
  "first_seen",
  "last_seen",
  "has_newsletter",
  "status",
  "tags",
  "linkedin_url",
] as const;

export type ContactImportField = (typeof CONTACT_IMPORT_FIELDS)[number];

/** Target field to the CSV column feeding it ("" when no column is chosen). */
export type ColumnMapping = Record<ContactImportField, string>;

export type CsvRow = Record<string, string>;

export type ExistingContact = {
  first_name?: string | null;
  last_name?: string | null;
  company_name?: string | null;
  email_jsonb?: { email?: string | null }[] | null;
};

const normalize = (value: string | null | undefined) =>
  (value ?? "").trim().toLowerCase();

/** Header spellings (lowercased, accents and separators removed) recognised per field. */
const HEADER_ALIASES: Partial<Record<ContactImportField, string[]>> = {
  first_name: ["firstname", "prenom", "givenname"],
  last_name: ["lastname", "nom", "surname", "familyname", "nomdefamille"],
  email_work: ["email", "courriel", "mail", "emailwork", "emailprofessionnel"],
};

const headerKey = (value: string) =>
  normalize(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");

/** Pre-selects the column whose header is the field name or a common French/English spelling of it; the owner can change it. */
export const autoMap = (headers: string[]): ColumnMapping => {
  const byKey = new Map<string, string>();
  for (const header of headers) {
    if (!byKey.has(headerKey(header))) byKey.set(headerKey(header), header);
  }
  return Object.fromEntries(
    CONTACT_IMPORT_FIELDS.map((field) => [
      field,
      [field, ...(HEADER_ALIASES[field] ?? [])]
        .map((name) => byKey.get(headerKey(name)))
        .find(Boolean) ?? "",
    ]),
  ) as ColumnMapping;
};

const MAIL_FIELDS = ["email_work", "email_home", "email_other"] as const;

/** Rows keyed by target field, reading each field from the column the owner chose. */
export const applyMapping = (
  rows: CsvRow[],
  mapping: ColumnMapping,
): CsvRow[] =>
  rows.map((row) =>
    Object.fromEntries(
      CONTACT_IMPORT_FIELDS.flatMap((field) =>
        mapping[field] ? [[field, row[mapping[field]] ?? ""]] : [],
      ),
    ),
  );

const nameKey = (first: string, last: string, company: string) =>
  normalize(`${first} ${last}`).replace(/\s+/g, " ") && company
    ? `${normalize(first)} ${normalize(last)}|${normalize(company)}`
    : null;

export type DuplicateMatch = {
  /** Index of the mapped row */
  index: number;
  reason: "email" | "name_company";
  /** "existing" when it matches a saved contact, "file" when an earlier row of the file */
  against: "existing" | "file";
};

/**
 * Flags the rows that look like a contact already saved or already earlier in
 * the file: same email, or same full name and company. Nothing is merged here.
 */
export const findDuplicates = (
  mapped: CsvRow[],
  existing: ExistingContact[],
): DuplicateMatch[] => {
  const emails = new Set<string>();
  const names = new Set<string>();
  for (const contact of existing) {
    for (const { email } of contact.email_jsonb ?? []) {
      if (normalize(email)) emails.add(normalize(email));
    }
    const key = nameKey(
      contact.first_name ?? "",
      contact.last_name ?? "",
      normalize(contact.company_name),
    );
    if (key) names.add(key);
  }
  const seenEmails = new Set<string>();
  const seenNames = new Set<string>();
  const matches: DuplicateMatch[] = [];
  mapped.forEach((row, index) => {
    const rowEmails = MAIL_FIELDS.map((f) => normalize(row[f])).filter(Boolean);
    const key = nameKey(
      row.first_name ?? "",
      row.last_name ?? "",
      normalize(row.company),
    );
    const emailHit = rowEmails.find((e) => emails.has(e) || seenEmails.has(e));
    const nameHit = key && (names.has(key) || seenNames.has(key));
    if (emailHit || nameHit) {
      const reason = emailHit ? "email" : "name_company";
      const against =
        emailHit && emails.has(emailHit)
          ? "existing"
          : !emailHit && key && names.has(key)
            ? "existing"
            : "file";
      matches.push({ index, reason, against });
    }
    rowEmails.forEach((e) => seenEmails.add(e));
    if (key) seenNames.add(key);
  });
  return matches;
};

export type RowDecision = "skip" | "create";

/** The CSV the existing import path reads: mapped columns, flagged rows the owner skipped removed. */
export const buildImportFile = (
  mapped: CsvRow[],
  decisions: Record<number, RowDecision>,
  name: string,
): File => {
  const kept = mapped.filter((_, index) => decisions[index] !== "skip");
  return new File(
    [
      Papa.unparse({
        fields: [...CONTACT_IMPORT_FIELDS],
        data: kept.map((row) =>
          Object.fromEntries(
            CONTACT_IMPORT_FIELDS.map((field) => [field, row[field] ?? ""]),
          ),
        ),
      }),
    ],
    name,
    { type: "text/csv" },
  );
};

export const parseCsvRows = (text: string) => {
  const parsed = Papa.parse<CsvRow>(text, {
    header: true,
    skipEmptyLines: true,
    dynamicTyping: false,
  });
  return { headers: parsed.meta.fields ?? [], rows: parsed.data };
};
