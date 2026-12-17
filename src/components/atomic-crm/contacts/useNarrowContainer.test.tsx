import { createRoot } from "react-dom/client";

import { useNarrowContainer } from "./useNarrowContainer";

const globals = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };

describe("useNarrowContainer", () => {
  it("settles to narrow in the same task as the first commit, so the wide layout is never painted in a narrow box", async () => {
    // What the browser could paint right after the first commit: nothing
    // scheduled for a later task has run yet when a microtask fires.
    let layoutAfterFirstCommit: string | undefined;
    // The measured box already exists when the component first renders.
    const box = document.createElement("div");
    box.style.width = "520px";
    document.body.appendChild(box);
    const Probe = () => {
      const narrow = useNarrowContainer(box, 768);
      return (
        <span
          data-layout={narrow ? "narrow" : "wide"}
          ref={(node) => {
            if (node) {
              // Hold the thread so a frame is due before any deferred effect.
              const start = performance.now();
              while (performance.now() - start < 50) {
                /* busy wait */
              }
              requestAnimationFrame(() => {
                layoutAfterFirstCommit = node.dataset.layout;
              });
            }
          }}
        />
      );
    };
    // A raw root, outside act(): act would flush deferred effects at once and
    // hide the gap a real browser can paint in.
    const container = document.createElement("div");
    document.body.appendChild(container);
    const previousActEnvironment = globals.IS_REACT_ACT_ENVIRONMENT;
    globals.IS_REACT_ACT_ENVIRONMENT = false;
    const root = createRoot(container);

    root.render(<Probe />);
    await vi.waitFor(() => expect(layoutAfterFirstCommit).toBeDefined());
    root.unmount();
    container.remove();
    box.remove();
    globals.IS_REACT_ACT_ENVIRONMENT = previousActEnvironment;

    expect(layoutAfterFirstCommit).toBe("narrow");
  });
});
