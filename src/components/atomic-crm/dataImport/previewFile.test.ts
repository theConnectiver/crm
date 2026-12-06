import { describe, expect, it } from "vitest";
import { readPreview } from "./previewFile";

const file = (name: string, content: string) =>
  new File([content], name, { type: "text/plain" });

describe("readPreview", () => {
  it("returns the first 5 rows, 4 columns and the total of a CSV file", async () => {
    // Arrange
    const lines = ["a,b,c,d,e"];
    for (let i = 1; i <= 8; i++) lines.push(`${i},x${i},y,z,w`);

    // Act
    const preview = await readPreview(file("data.csv", lines.join("\n")));

    // Assert
    expect(preview.kind).toBe("csv");
    expect(preview.columns).toEqual(["a", "b", "c", "d"]);
    expect(preview.rows).toHaveLength(5);
    expect(preview.rows[0]).toEqual(["1", "x1", "y", "z"]);
    expect(preview.total).toBe(8);
  });

  it("counts the records of each entity of a JSON file and previews the first entity", async () => {
    // Arrange
    const json = JSON.stringify({
      companies: [{ id: 1, name: "Acme", tags: ["x"] }],
      contacts: [
        { id: 2, first_name: "Ada" },
        { id: 3, first_name: "Bob" },
      ],
    });

    // Act
    const preview = await readPreview(file("export.json", json));

    // Assert
    expect(preview.kind).toBe("json");
    expect(preview.counts).toEqual({ companies: 1, contacts: 2 });
    expect(preview.total).toBe(3);
    expect(preview.columns).toEqual(["id", "name"]);
    expect(preview.rows).toEqual([["1", "Acme"]]);
  });

  it("rejects a JSON file that holds no record", async () => {
    await expect(readPreview(file("empty.json", "{}"))).rejects.toThrow();
  });

  it("rejects a JSON file that is not valid JSON", async () => {
    await expect(readPreview(file("bad.json", "{oops"))).rejects.toThrow();
  });

  it("rejects an empty CSV file", async () => {
    await expect(readPreview(file("empty.csv", ""))).rejects.toThrow();
  });
});
