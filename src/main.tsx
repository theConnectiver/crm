import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App.tsx";
import { captureInstallPrompt } from "./components/atomic-crm/pwa/installPrompt";

captureInstallPrompt();

// Libraries that inject a <style> read this global for its nonce (the one the
// server put on the shell's own <style>); without it the style CSP refuses them.
const shellStyle = document.querySelector<HTMLStyleElement>("style[nonce]");
if (shellStyle?.nonce) {
  (globalThis as { __webpack_nonce__?: string }).__webpack_nonce__ =
    shellStyle.nonce;
}

// After a new deploy, the service worker may replace its pre-cache while
// the page still holds old chunk references. A reload picks up the new
// HTML + new SW cache. A sessionStorage guard prevents infinite loops.
// See https://vite.dev/guide/build.html#load-error-handling
window.addEventListener("vite:preloadError", () => {
  const key = "chunk-reload";
  if (!sessionStorage.getItem(key)) {
    sessionStorage.setItem(key, "1");
    window.location.reload();
  }
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
