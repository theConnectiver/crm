import { render } from "vitest-browser-react";
import type { DataProvider } from "ra-core";

import { StoryWrapper } from "@/test/StoryWrapper";
import { useContactImport } from "./useContactImport";

describe("useContactImport", () => {
  it("sends no blank linkedin_url and a boolean has_newsletter for a row with empty cells", async () => {
    // Arrange
    const created: Record<string, unknown>[] = [];
    const dataProvider = {
      create: async (
        _: string,
        { data }: { data: Record<string, unknown> },
      ) => {
        created.push(data);
        return { data: { id: 1, ...data } };
      },
      getList: async () => ({ data: [], total: 0 }),
    } as unknown as DataProvider;
    let importRows: ReturnType<typeof useContactImport> | undefined;
    const Probe = () => {
      importRows = useContactImport();
      return null;
    };
    await render(
      <StoryWrapper dataProvider={dataProvider}>
        <Probe />
      </StoryWrapper>,
    );

    await expect.poll(() => importRows).toBeDefined();

    // Act
    await importRows!([
      {
        first_name: "Louis",
        last_name: "Durand",
        company: "",
        tags: "",
        gender: "",
        title: "",
        email_work: "louis@exemple.fr",
        email_home: "",
        email_other: "",
        phone_work: "",
        phone_home: "",
        phone_other: "",
        background: "",
        first_seen: "",
        last_seen: "",
        has_newsletter: "",
        status: "",
        linkedin_url: "",
        avatar: "",
      },
    ]);

    // Assert
    expect(created).toHaveLength(1);
    expect(created[0].linkedin_url).toBeUndefined();
    expect(created[0].has_newsletter).toBe(false);
  });

  describe("dates", () => {
    const row = (first_seen: string, last_seen = "") => ({
      first_name: "Louis",
      last_name: "Durand",
      company: "",
      tags: "",
      gender: "",
      title: "",
      email_work: "",
      email_home: "",
      email_other: "",
      phone_work: "",
      phone_home: "",
      phone_other: "",
      background: "",
      first_seen,
      last_seen,
      has_newsletter: "",
      status: "",
      linkedin_url: "",
      avatar: "",
    });

    const setup = async () => {
      const created: Record<string, unknown>[] = [];
      const dataProvider = {
        create: async (
          _: string,
          { data }: { data: Record<string, unknown> },
        ) => {
          created.push(data);
          return { data: { id: 1, ...data } };
        },
        getList: async () => ({ data: [], total: 0 }),
      } as unknown as DataProvider;
      let importRows: ReturnType<typeof useContactImport> | undefined;
      const Probe = () => {
        importRows = useContactImport();
        return null;
      };
      await render(
        <StoryWrapper dataProvider={dataProvider}>
          <Probe />
        </StoryWrapper>,
      );
      await expect.poll(() => importRows).toBeDefined();
      return { created, importRows: importRows! };
    };

    it("reads a day-first date as that day, 09/10/2026 being 9 October", async () => {
      const { created, importRows } = await setup();

      await importRows([row("09/10/2026", "30/09/2026")]);

      expect(created[0].first_seen).toBe("2026-10-09T00:00:00.000Z");
      expect(created[0].last_seen).toBe("2026-09-30T00:00:00.000Z");
    });

    it("keeps an ISO date with a time", async () => {
      const { created, importRows } = await setup();

      await importRows([row("2024-07-01T11:54:49.95+00:00")]);

      expect(created[0].first_seen).toBe("2024-07-01T11:54:49.950Z");
    });

    it("writes no contact whose date is invalid and imports the others", async () => {
      const { created, importRows } = await setup();
      const consoleError = vi
        .spyOn(console, "error")
        .mockImplementation(() => {});

      const imported = await importRows([row("31/02/2026"), row("01/02/2026")]);

      expect(imported).toBe(1);
      expect(created).toHaveLength(1);
      expect(created[0].first_seen).toBe("2026-02-01T00:00:00.000Z");
      expect(consoleError).toHaveBeenCalledWith(
        "Failed to import a row",
        expect.objectContaining({
          row: 1,
          column: "first_seen",
          value: "31/02/2026",
          code: "invalid_date",
        }),
      );
      consoleError.mockRestore();
    });
  });
});
