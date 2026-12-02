/// <reference lib="webworker" />
import { cleanupOutdatedCaches, precacheAndRoute } from "workbox-precaching";
import { registerRoute } from "workbox-routing";
import { NetworkFirst } from "workbox-strategies";
import { clientsClaim } from "workbox-core";
import { handleNotificationClick, handlePush } from "./sw/pushHandlers";

declare const self: ServiceWorkerGlobalScope;

// Same caching as the former generateSW setup (see vite.config.ts): precache
// js/css/img only (no html, no navigation fallback), config.js never precached.
self.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// config.js blocks the app's startup: on a stalled network, fall back to the
// cached copy instead of waiting for the request to fail.
registerRoute(
  ({ url }) => /\/config\.js$/.test(url.pathname),
  new NetworkFirst({ networkTimeoutSeconds: 3 }),
);

self.addEventListener("push", (event) => {
  event.waitUntil(handlePush(self.registration, event.data?.text()));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    handleNotificationClick(
      self.clients,
      self.location.origin,
      event.notification.data?.url,
    ),
  );
});
