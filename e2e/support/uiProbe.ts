import type { Page } from "@playwright/test";

// UI probe (UI-01): measurements shared by the design-system specs. Everything
// runs in the page and returns plain data, so a spec decides what to assert.

/** Below this width the shell is a phone: every target is at least 44 px. */
export const PHONE_MAX_WIDTH = 767;
export const MIN_TARGET_PX = 44;

/** The widths every UI parcel is checked at (docs/PRD.md 16.8). */
export const UI_WIDTHS = [
  { width: 360, height: 740 },
  { width: 390, height: 844 },
  { width: 430, height: 932 },
  { width: 1440, height: 900 },
] as const;

export type SmallTarget = {
  /** A short, stable description: tag, role, name, selector hint; the box is in width/height. */
  label: string;
  width: number;
  height: number;
};

const INTERACTIVE = [
  "a[href]",
  "button",
  "input:not([type=hidden])",
  "select",
  "textarea",
  "summary",
  "[role=button]",
  "[role=link]",
  "[role=tab]",
  "[role=menuitem]",
  "[role=switch]",
  "[role=checkbox]",
  "[role=radio]",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

/**
 * Every visible interactive element whose box is under `min` px in width or
 * height. Rendered (non-zero box, not `visibility: hidden`, not inert) elements
 * only; the skip link, hidden until focused, is off screen and so is not counted.
 * A label that wraps an input is measured as the input would be tapped, so an
 * input is replaced by its label when the label is the larger target.
 */
export async function smallTargets(
  page: Page,
  min: number = MIN_TARGET_PX,
): Promise<SmallTarget[]> {
  return page.evaluate(
    ({ selector, min }) => {
      const visible = (el: Element) => {
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return false;
        if (box.right <= 0 || box.bottom <= 0) return false;
        if (box.left >= window.innerWidth) return false;
        const style = getComputedStyle(el);
        if (style.visibility === "hidden" || style.display === "none")
          return false;
        return !el.closest("[inert], [aria-hidden='true']");
      };
      const name = (el: Element) =>
        (
          el.getAttribute("aria-label") ||
          el.getAttribute("title") ||
          el.textContent ||
          el.getAttribute("name") ||
          el.getAttribute("placeholder") ||
          ""
        )
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 40);
      const found: { label: string; width: number; height: number }[] = [];
      for (const el of document.querySelectorAll(selector)) {
        if (!visible(el)) continue;
        let box = el.getBoundingClientRect();
        const wrapper = el.closest("label");
        if (wrapper && wrapper !== el && el instanceof HTMLInputElement) {
          const outer = wrapper.getBoundingClientRect();
          if (outer.width * outer.height > box.width * box.height) box = outer;
        }
        if (box.width + 0.5 >= min && box.height + 0.5 >= min) continue;
        const role = el.getAttribute("role") ?? "";
        const classes = (el.getAttribute("class") ?? "")
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 4)
          .join(".");
        const href = el.getAttribute("href");
        const parent = el.parentElement;
        const hint = [
          el.id ? `#${el.id}` : "",
          classes ? `.${classes}` : "",
          href ? ` href=${href.slice(0, 40)}` : "",
          parent
            ? ` in ${parent.tagName.toLowerCase()}${parent.id ? `#${parent.id}` : ""}${
                parent.getAttribute("data-slot")
                  ? `[data-slot=${parent.getAttribute("data-slot")}]`
                  : ""
              }`
            : "",
        ].join("");
        found.push({
          label: `${el.tagName.toLowerCase()}${role ? `[${role}]` : ""} "${name(el)}" ${hint}`,
          width: Math.round(box.width),
          height: Math.round(box.height),
        });
      }
      return found;
    },
    { selector: INTERACTIVE, min },
  );
}

export type Edge = {
  borderTopWidth: number;
  borderTopStyle: string;
  boxShadow: string;
  backgroundColor: string;
};

/** The computed edge, shadow and fill of the first element matching `selector`. */
export async function overlayStyle(
  page: Page,
  selector: string,
): Promise<Edge> {
  return page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        borderTopWidth: Number.parseFloat(style.borderTopWidth),
        borderTopStyle: style.borderTopStyle,
        boxShadow: style.boxShadow,
        backgroundColor: style.backgroundColor,
      };
    });
}

/** `true` when an overlay has a 1 px edge and a drawn shadow. */
export const hasEdgeAndShadow = (edge: Edge): boolean =>
  edge.borderTopWidth >= 1 &&
  edge.borderTopStyle === "solid" &&
  edge.boxShadow !== "none" &&
  edge.boxShadow !== "";

/** Resolve a CSS colour (a token such as `var(--brand)`) to `rgb(...)`. */
export async function resolveColour(
  page: Page,
  colour: string,
): Promise<string> {
  return page.evaluate((value) => {
    const probe = document.createElement("span");
    probe.style.color = value;
    document.body.append(probe);
    const resolved = getComputedStyle(probe).color;
    probe.remove();
    return resolved;
  }, colour);
}
