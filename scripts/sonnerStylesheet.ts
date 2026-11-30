// Sonner injects its CSS with an unnonced <style> element when the package loads.
// The CSP (`style-src 'self' 'nonce-...'`) blocks it, so toasts rendered unstyled
// and every page logged a violation. The CSP stays strict: this plugin turns the
// injection into a no-op, and `components/ui/sonner.tsx` imports the same CSS
// (`sonner/dist/styles.css`) as a regular stylesheet served from 'self'.

import type { Plugin } from "vite";

const SONNER_ENTRY = /\/node_modules\/sonner\/dist\/index\.m?js(\?.*)?$/;
const INSERT_CSS = "function __insertCSS(code) {";

export const disableSonnerStyleInjection = (code: string): string => {
  if (!code.includes(INSERT_CSS)) {
    throw new Error(
      "sonner no longer defines __insertCSS: review scripts/sonnerStylesheet.ts",
    );
  }
  return code.replace(INSERT_CSS, `${INSERT_CSS} return;`);
};

export const sonnerStylesheet = (): Plugin => ({
  name: "sonner-stylesheet",
  enforce: "pre",
  transform(code, id) {
    if (!SONNER_ENTRY.test(id)) return null;
    return { code: disableSonnerStyleInjection(code), map: null };
  },
});
