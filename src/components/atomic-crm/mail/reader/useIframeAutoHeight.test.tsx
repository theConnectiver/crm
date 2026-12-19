import { act } from "react";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { expect, it } from "vitest";

import { FRAME_SANDBOX } from "./MessageReader";
import { useIframeAutoHeight } from "./useIframeAutoHeight";

const Frame = () => {
  const { frameRef, height } = useIframeAutoHeight();
  return (
    <iframe
      title="mail"
      ref={frameRef}
      style={{ height, width: 300 }}
      sandbox={FRAME_SANDBOX}
      srcDoc="<!doctype html><body></body>"
    />
  );
};

const frame = async () =>
  (await page.getByTitle("mail").element()) as HTMLIFrameElement;
const frameHeight = async () => (await frame()).getBoundingClientRect().height;

const post = async (
  data: unknown,
  source: MessageEventSource | null = null,
) => {
  const target = source ?? (await frame()).contentWindow;
  await act(async () => {
    window.dispatchEvent(new MessageEvent("message", { data, source: target }));
  });
};

it("gives the frame scripts for the height reporter but never the app's origin", () => {
  expect(FRAME_SANDBOX).toContain("allow-scripts");
  expect(FRAME_SANDBOX).not.toContain("allow-same-origin");
});

it("resizes the frame on a valid height message from the frame", async () => {
  await render(<Frame />);
  await post({ type: "crm-mail-height", height: 1500 });
  await expect.poll(frameHeight).toBe(1500);
});

it("clamps tiny and huge heights", async () => {
  await render(<Frame />);
  await post({ type: "crm-mail-height", height: 5 });
  await expect.poll(frameHeight).toBe(120);
  await post({ type: "crm-mail-height", height: 10_000_000 });
  await expect.poll(frameHeight).toBe(20000);
});

it("ignores foreign sources, other types and non-numeric values", async () => {
  await render(<Frame />);
  await post({ type: "crm-mail-height", height: 900 }, window);
  await post({ type: "other", height: 900 });
  await post({ type: "crm-mail-height", height: "900" });
  await post({ type: "crm-mail-height", height: Number.NaN });
  await post(null);
  expect(await frameHeight()).toBe(120);
});
