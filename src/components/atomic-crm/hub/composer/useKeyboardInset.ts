import { useEffect, useState } from "react";

/**
 * The height the on-screen keyboard hides at the bottom of the page, in px
 * (0 without a keyboard, on a computer, or while the page is pinch-zoomed).
 * The layout viewport does not shrink on a phone: only `visualViewport` does.
 */
export const useKeyboardInset = (): number => {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () =>
      setInset(
        viewport.scale > 1.01
          ? 0
          : Math.max(
              0,
              Math.round(
                window.innerHeight - viewport.height - viewport.offsetTop,
              ),
            ),
      );
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);
  return inset;
};
