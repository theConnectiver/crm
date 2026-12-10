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
});
