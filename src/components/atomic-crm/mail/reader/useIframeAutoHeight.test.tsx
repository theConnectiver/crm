import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { expect, it } from "vitest";

import { FRAME_SANDBOX } from "./MessageReader";
import { useIframeAutoHeight } from "./useIframeAutoHeight";

const Frame = ({ doc }: { doc: string }) => {
  const { frameRef, height, onLoad } = useIframeAutoHeight();
  return (
    <iframe
      title="mail"
      ref={frameRef}
      onLoad={onLoad}
      style={{ height, width: 300 }}
      sandbox={FRAME_SANDBOX}
      srcDoc={doc}
    />
  );
};

const frameHeight = async () =>
  (
    (await page.getByTitle("mail").element()) as HTMLIFrameElement
  ).getBoundingClientRect().height;

it("never grants script rights to the frame", () => {
  expect(FRAME_SANDBOX).not.toContain("allow-scripts");
});

it("grows the frame to a long document so only the page scrolls", async () => {
  await render(
    <Frame doc='<!doctype html><body style="margin:0"><div style="height:1500px"></div></body>' />,
  );
  await expect.poll(frameHeight).toBeGreaterThanOrEqual(1500);
});

it("keeps a minimum height for a tiny document", async () => {
  await render(<Frame doc="<!doctype html><body><p>hi</p></body>" />);
  await expect.poll(frameHeight).toBeGreaterThanOrEqual(120);
});

it("follows the document when its content grows after load", async () => {
  await render(
    <Frame doc='<!doctype html><body style="margin:0"><div id="a" style="height:200px"></div></body>' />,
  );
  await expect.poll(frameHeight).toBeGreaterThanOrEqual(200);
  const frame = (await page.getByTitle("mail").element()) as HTMLIFrameElement;
  frame.contentDocument!.getElementById("a")!.style.height = "900px";
  await expect.poll(frameHeight).toBeGreaterThanOrEqual(900);
});
