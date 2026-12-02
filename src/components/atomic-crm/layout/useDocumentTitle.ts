import { useTranslate } from "ra-core";
import { useEffect } from "react";
import { useLocation } from "react-router";

import { activeNavItem } from "./navModel";

/**
 * Sets the document title to "<screen> · COSMO CRM" on every route, so the tab
 * and screen readers name the screen. A screen with a menu entry (or the home
 * page) takes that label; any other takes its first-level heading, followed as
 * it renders.
 */
export const useDocumentTitle = () => {
  const translate = useTranslate();
  const { pathname } = useLocation();
  const brand = translate("crm.shell.brand");
  useEffect(() => {
    const set = (screen: string | null | undefined) => {
      const name = screen?.trim();
      document.title = name ? `${name} · ${brand}` : brand;
    };
    const entry = activeNavItem(pathname);
    if (pathname === "/") {
      set(translate("crm.shell.home"));
      return;
    }
    if (entry) {
      set(translate(entry.labelKey));
      return;
    }
    const main = document.getElementById("main-content");
    const read = () => set(main?.querySelector("h1")?.textContent);
    read();
    if (!main) {
      return;
    }
    const observer = new MutationObserver(read);
    observer.observe(main, {
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => observer.disconnect();
  }, [pathname, brand, translate]);
};
