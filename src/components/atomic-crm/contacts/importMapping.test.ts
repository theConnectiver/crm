import { describe, expect, it } from "vitest";
import {
  applyMapping,
  CONTACT_IMPORT_FIELDS,
  autoMap,
  buildImportFile,
  findDuplicates,
  parseCsvRows,
} from "./importMapping";

const csv = [
  "Prénom,Nom,Société,Courriel",
  "Camille,Martin,Exemple,camille.martin@exemple.fr",
  "Camille,Martin,Exemple,",
  "Louis,Durand,Autre,louis.durand@exemple.fr",
].join("\n");

describe("contact import mapping", () => {
  it("pre-selects French and English spellings of the obvious headers", () => {
    expect(autoMap(["Prénom", "Nom", "Courriel"])).toMatchObject({
      first_name: "Prénom",
      last_name: "Nom",
      email_work: "Courriel",
    });
    expect(autoMap(["First Name", "Last-Name", "E-mail"])).toMatchObject({
      first_name: "First Name",
      last_name: "Last-Name",
      email_work: "E-mail",
    });
  });

  it("maps renamed columns by the owner's choice", () => {
    const { headers, rows } = parseCsvRows(csv);
    const mapping = {
      ...autoMap(headers),
      first_name: "Prénom",
      last_name: "Nom",
      company: "Société",
      email_work: "Courriel",
    };
    const mapped = applyMapping(rows, mapping);
    expect(mapped[0]).toMatchObject({
      first_name: "Camille",
      company: "Exemple",
      email_work: "camille.martin@exemple.fr",
    });
  });

  it("flags same email and same full name with company, never merging", () => {
    const mapped = [
      {
        first_name: "Camille",
        last_name: "Martin",
        company: "Exemple",
        email_work: "camille.martin@exemple.fr",
      },
      {
        first_name: " camille",
        last_name: "MARTIN",
        company: "exemple",
        email_work: "",
      },
      {
        first_name: "Louis",
        last_name: "Durand",
        company: "Autre",
        email_work: "LOUIS.durand@exemple.fr",
      },
      {
        first_name: "Nina",
        last_name: "Roux",
        company: "Autre",
        email_work: "",
      },
    ];
    const matches = findDuplicates(mapped, [
      { email_jsonb: [{ email: "louis.durand@exemple.fr" }] },
    ]);
    expect(matches).toEqual([
      { index: 1, reason: "name_company", against: "file" },
      { index: 2, reason: "email", against: "existing" },
    ]);
  });

  it("drops only the rows the owner chose to skip", async () => {
    const mapped = [
      { first_name: "A", last_name: "B" },
      { first_name: "C", last_name: "D" },
    ];
    const file = buildImportFile(mapped, { 1: "skip" }, "x.csv");
    const { headers, rows } = parseCsvRows(await file.text());
    expect(headers).toEqual([...CONTACT_IMPORT_FIELDS]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      first_name: "A",
      last_name: "B",
      company: "",
    });
  });
});

describe("findDuplicates email equality", () => {
  it("flags only the row whose email equals an existing contact's email", () => {
    const matches = findDuplicates(
      [
        { first_name: "Camille", last_name: "x", email_work: " X@exemple.fr " },
        {
          first_name: "Louis",
          last_name: "x",
          email_work: "autre-x@exemple.fr",
        },
      ],
      [{ email_jsonb: [{ email: "x@exemple.fr" }] }],
    );
    expect(matches).toEqual([
      { index: 0, reason: "email", against: "existing" },
    ]);
  });
});
