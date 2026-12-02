import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { useIsMobile } from "./use-mobile";

const Probe = ({ seen }: { seen: boolean[] }) => {
  seen.push(useIsMobile());
  return null;
};

describe("useIsMobile", () => {
  it("is already true on the first render at phone width", async () => {
    await page.viewport(390, 844);
    const seen: boolean[] = [];

    await render(<Probe seen={seen} />);

    // A false first render made the app build a different query client and
    // remount, leaving lists on the persisted copy after a reload.
    expect(seen[0]).toBe(true);
  });

  it("is false on the first render at desktop width", async () => {
    await page.viewport(1440, 900);
    const seen: boolean[] = [];

    await render(<Probe seen={seen} />);

    expect(seen[0]).toBe(false);
  });
});
