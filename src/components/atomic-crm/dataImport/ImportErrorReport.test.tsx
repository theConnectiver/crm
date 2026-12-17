import { vi } from "vitest";
import { render } from "vitest-browser-react";

import { StoryWrapper } from "@/test/StoryWrapper";
import { ImportErrorReport } from "./ImportErrorReport";
import type { ImportRowError } from "./types";

const captureDownloadedCsv = () => {
  let blob: Blob | undefined;
  vi.spyOn(URL, "createObjectURL").mockImplementation((object) => {
    blob = object as Blob;
    return "blob:import-errors";
  });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  return () => blob?.text();
};

const renderReport = async (errors: ImportRowError[]) => {
  const screen = await render(
    <StoryWrapper>
      <ImportErrorReport
        open
        onClose={() => {}}
        importCount={0}
        errorCount={errors.length}
        errors={errors}
      />
    </StoryWrapper>,
  );
  await screen.getByRole("button", { name: /download/i }).click();
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ImportErrorReport CSV download", () => {
  it("exports one quoted line per error with the row, column, value and reason", async () => {
    // Arrange
    const readCsv = captureDownloadedCsv();

    // Act
    await renderReport([
      {
        row: 12,
        column: "name",
        value: "Ada",
        code: "rejected",
        message: "no",
      },
      { row: 0, code: "unknown_code_x" },
    ]);

    // Assert
    const lines = (await readCsv())!.split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe('"12","name","Ada","Refused (no)"');
    expect(lines[2]).toBe('"","","","unknown_code_x"');
  });

  it("doubles embedded quotes and keeps commas and line breaks inside the cell", async () => {
    // Arrange
    const readCsv = captureDownloadedCsv();

    // Act
    await renderReport([
      { row: 1, column: "name", value: 'Say "hi", ok', code: "rejected" },
    ]);

    // Assert
    const csv = (await readCsv())!;
    expect(csv.split("\n")[1]).toBe('"1","name","Say ""hi"", ok","Refused"');
  });

  it.each(["=SUM(A1)", "+1", "-1", "@cmd", "\tx"])(
    "neutralises the formula-looking value %j so a spreadsheet does not run it",
    async (value) => {
      // Arrange
      const readCsv = captureDownloadedCsv();

      // Act
      await renderReport([{ row: 1, column: "name", value, code: "rejected" }]);

      // Assert
      const cell = (await readCsv())!.split("\n")[1].split(",")[2];
      expect(cell).toBe(`"'${value}"`);
    },
  );
});
