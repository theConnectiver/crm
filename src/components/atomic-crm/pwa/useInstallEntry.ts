import { useState } from "react";

import { useInstallApp } from "./installPrompt";

/** The install action: the browser prompt, or on iOS Safari a short how-to sheet. */
export const useInstallEntry = () => {
  const { mode, install } = useInstallApp();
  const [sheetOpen, setSheetOpen] = useState(false);
  const run = () => (mode === "ios" ? setSheetOpen(true) : void install());
  return { available: mode !== "hidden", run, sheetOpen, setSheetOpen };
};
