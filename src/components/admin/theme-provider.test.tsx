import { CoreAdminContext, memoryStore } from "ra-core";
import { beforeEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { ThemeProvider } from "./theme-provider";
import { useTheme } from "./use-theme";

const Switch = () => {
  const { setTheme } = useTheme();
  return (
    <>
      <button aria-label="dark" onClick={() => setTheme("dark")} />
      <button aria-label="light" onClick={() => setTheme("light")} />
    </>
  );
};

const metas = () =>
  Array.from(document.querySelectorAll('meta[name="theme-color"]')).map((m) =>
    m.getAttribute("content"),
  );

describe("ThemeProvider", () => {
  beforeEach(() => {
    document.head.innerHTML =
      '<meta name="theme-color" content="#f6f6fa" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#0b0b10" media="(prefers-color-scheme: dark)">';
  });

  it("switches theme-color metas and colorScheme when the theme is toggled", async () => {
    const screen = await render(
      <CoreAdminContext store={memoryStore()}>
        <ThemeProvider defaultTheme="light">
          <Switch />
        </ThemeProvider>
      </CoreAdminContext>,
    );
    expect(document.documentElement.style.colorScheme).toBe("light");
    expect(metas()).toEqual(["#f6f6fa", "#f6f6fa"]);

    await screen.getByRole("button", { name: "dark" }).click();
    await expect
      .poll(() => document.documentElement.style.colorScheme)
      .toBe("dark");
    expect(metas()).toEqual(["#0b0b10", "#0b0b10"]);
    expect(document.documentElement.classList.contains("dark")).toBe(true);

    await screen.getByRole("button", { name: "light" }).click();
    await expect
      .poll(() => document.documentElement.style.colorScheme)
      .toBe("light");
    expect(metas()).toEqual(["#f6f6fa", "#f6f6fa"]);
  });
});
