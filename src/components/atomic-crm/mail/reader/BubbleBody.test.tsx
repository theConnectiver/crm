import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { describe, expect, it } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import {
  frameScript,
  QUOTE_SELECTOR as SERVER_QUOTE_SELECTOR,
} from "../../../../../server/src/mail/render/frameScript";
import { BubbleBody } from "./BubbleBody";
import { QUOTE_SELECTOR } from "./quoteSplit";

const plain = "<!doctype html><body><p>Hello</p></body>";
const quoted =
  "<!doctype html><body><p>New</p><blockquote>Old</blockquote></body>";
const BASE = "/api/mail/accounts/a%2F1/messages/m%3F1/render";

const show = async (document: string, showImages = false) => {
  await render(
    <StoryWrapper data={{ contacts: [], deals: [], companies: [] }}>
      <BubbleBody
        accountId="a/1"
        messageId="m?1"
        showImages={showImages}
        document={document}
      />
    </StoryWrapper>,
  );
};

const frame = () => page.getByTitle("Message content");
const toggle = (name: string) => page.getByRole("button", { name });

describe("bubble body", () => {
  it("frames the render route, never srcdoc, without the app origin", async () => {
    await show(plain);

    await expect
      .element(frame())
      .toHaveAttribute("src", `${BASE}?images=false&quote=show`);
    const element = frame().element();
    expect(element.getAttribute("srcdoc")).toBeNull();
    expect(element.getAttribute("sandbox")).not.toContain("allow-same-origin");
    expect(element.getAttribute("referrerpolicy")).toBe("no-referrer");
    await expect.element(toggle("Show quoted history")).not.toBeInTheDocument();
  });

  it("asks for the folded page, then the whole one on demand", async () => {
    await show(quoted);
    await expect
      .element(frame())
      .toHaveAttribute("src", `${BASE}?images=false&quote=hide`);

    await toggle("Show quoted history").click();

    await expect
      .element(frame())
      .toHaveAttribute("src", `${BASE}?images=false&quote=show`);
    await toggle("Hide quoted history").click();
    await expect
      .element(frame())
      .toHaveAttribute("src", `${BASE}?images=false&quote=hide`);
  });

  it("asks for the remote images once shown", async () => {
    await show(quoted, true);

    await expect
      .element(frame())
      .toHaveAttribute("src", `${BASE}?images=true&quote=hide`);
  });
});

describe("server quote folder", () => {
  it("uses the same selector as the app", () => {
    expect(SERVER_QUOTE_SELECTOR).toBe(QUOTE_SELECTOR);
  });

  it("removes the quote and all that follows it at every level", async () => {
    const body =
      '<style>blockquote,p{display:block!important}</style><div id="a"><div>New<blockquote>Old</blockquote>tail<p>after</p></div>outer tail<p>later</p></div>last';
    const frameElement = window.document.createElement("iframe");
    // Trusted fixture: same origin here only so the result can be read.
    frameElement.setAttribute("sandbox", "allow-scripts allow-same-origin");
    frameElement.srcdoc = `<!doctype html><body>${body}${frameScript("n", { hideQuote: true })}</body>`;
    const loaded = new Promise((resolve) => (frameElement.onload = resolve));
    window.document.body.append(frameElement);
    await loaded;

    const result = frameElement.contentDocument!.querySelector("#a")!;
    expect(result.parentElement!.querySelector("blockquote")).toBeNull();
    expect(result.textContent).toBe("New");
    expect(result.parentElement!.lastChild).toBe(result);
    frameElement.remove();
  });
});
