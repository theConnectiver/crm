import { expect, test } from "@playwright/test";
import { buildDocument } from "../../server/src/mail/render/document.ts";
import { sanitizeMessageHtml } from "../../server/src/mail/render/sanitize.ts";

// Table-based newsletter: fixed-width spacer cells beside a text cell must not
// squeeze the text into a one-character column.
const NEWSLETTER = `
<table width="600" style="width:600px"><tr>
  <td width="100" style="width:100px"></td>
  <td id="text">Camille Martin, confirm your address with this code:
    <b id="code">048213</b></td>
  <td width="100" style="width:100px"></td>
</tr></table>
<p id="long">https://exemple.fr/${"a".repeat(300)}</p>`;

test("table newsletter text keeps a readable width and long URLs wrap", async ({
  page,
}) => {
  const { html } = sanitizeMessageHtml(NEWSLETTER);
  await page.setViewportSize({ width: 800, height: 600 });
  await page.setContent(buildDocument(html, { allowRemoteImages: false }));

  const cell = await page.locator("td", { hasText: "confirm" }).boundingBox();
  expect(cell!.width).toBeGreaterThan(200);

  const code = await page.locator("b").boundingBox();
  expect(code!.height).toBeLessThan(2 * 21);

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
