import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { useKeyboardInset } from "./useKeyboardInset";

const Probe = () => <output aria-label="inset">{useKeyboardInset()}</output>;

/** A visual viewport that a test can resize, as the keyboard does on a phone. */
function fakeViewport(initial: {
  height: number;
  offsetTop: number;
  scale: number;
}) {
  const target = new EventTarget() as EventTarget & typeof initial;
  Object.assign(target, initial);
  Object.defineProperty(window, "visualViewport", {
    configurable: true,
    value: target,
  });
  return {
    resize: (patch: Partial<typeof initial>) => {
      Object.assign(target, patch);
      target.dispatchEvent(new Event("resize"));
    },
  };
}

describe("useKeyboardInset", () => {
  afterEach(() => {
    Reflect.deleteProperty(window, "visualViewport");
  });

  it("follows the part of the page the keyboard hides", async () => {
    const vv = fakeViewport({
      height: window.innerHeight,
      offsetTop: 0,
      scale: 1,
    });
    await render(<Probe />);
    await expect.element(page.getByLabelText("inset")).toHaveTextContent("0");

    vv.resize({ height: window.innerHeight - 300 });
    await expect.element(page.getByLabelText("inset")).toHaveTextContent("300");

    vv.resize({ height: window.innerHeight });
    await expect.element(page.getByLabelText("inset")).toHaveTextContent("0");
  });

  it("ignores a pinch zoom", async () => {
    const vv = fakeViewport({
      height: window.innerHeight,
      offsetTop: 0,
      scale: 1,
    });
    await render(<Probe />);

    vv.resize({ height: window.innerHeight / 2, scale: 2 });

    await expect.element(page.getByLabelText("inset")).toHaveTextContent("0");
  });
});
