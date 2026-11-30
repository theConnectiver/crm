import { I18nContextProvider } from "ra-core";
import polyglotI18nProvider from "ra-i18n-polyglot";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { composeFr } from "./composeMessages";
import { RichTextEditor } from "./RichTextEditor";

const i18n = polyglotI18nProvider(
  () => ({ ra: {} as never, crm: { mail_compose: composeFr } }),
  "fr",
);

const HTML_FROM_A_PAGE = '<p>Hello <a href="https://example.test">link</a></p>';

const renderEditor = () =>
  render(
    <I18nContextProvider value={i18n}>
      <RichTextEditor label="Message" initialHtml="" onChange={() => {}} />
    </I18nContextProvider>,
  );

const surfaceElement = (): HTMLElement =>
  document.querySelector<HTMLElement>(
    '[role="textbox"][aria-label="Message"]',
  )!;

const transferOf = (data: Record<string, string>): DataTransfer => {
  const transfer = new DataTransfer();
  for (const [type, value] of Object.entries(data))
    transfer.setData(type, value);
  return transfer;
};

describe("RichTextEditor", () => {
  it("keeps only the text of HTML dropped into the message", async () => {
    renderEditor();
    await page.getByRole("textbox", { name: "Message" }).click();

    surfaceElement().dispatchEvent(
      new DragEvent("drop", {
        dataTransfer: transferOf({
          "text/html": HTML_FROM_A_PAGE,
          "text/plain": "Hello link",
        }),
        bubbles: true,
        cancelable: true,
      }),
    );

    await expect
      .element(page.getByRole("textbox", { name: "Message" }))
      .toHaveTextContent("Hello link");
    expect(surfaceElement().querySelector("*")).toBeNull();
  });

  it("keeps only the text of HTML pasted into the message", async () => {
    renderEditor();
    await page.getByRole("textbox", { name: "Message" }).click();

    surfaceElement().dispatchEvent(
      new InputEvent("beforeinput", {
        inputType: "insertFromPaste",
        dataTransfer: transferOf({
          "text/html": HTML_FROM_A_PAGE,
          "text/plain": "Hello link",
        }),
        bubbles: true,
        cancelable: true,
      }),
    );

    await expect
      .element(page.getByRole("textbox", { name: "Message" }))
      .toHaveTextContent("Hello link");
    expect(surfaceElement().querySelector("*")).toBeNull();
  });

  it("keeps only the text of HTML inserted by a drop the browser reports as input", async () => {
    renderEditor();
    await page.getByRole("textbox", { name: "Message" }).click();

    surfaceElement().dispatchEvent(
      new InputEvent("beforeinput", {
        inputType: "insertFromDrop",
        dataTransfer: transferOf({
          "text/html": HTML_FROM_A_PAGE,
          "text/plain": "Hello link",
        }),
        bubbles: true,
        cancelable: true,
      }),
    );

    await expect
      .element(page.getByRole("textbox", { name: "Message" }))
      .toHaveTextContent("Hello link");
    expect(surfaceElement().querySelector("*")).toBeNull();
  });
});
