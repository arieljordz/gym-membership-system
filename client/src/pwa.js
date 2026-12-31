// PWA install + service worker registration.
//
// Chrome/Edge/Android fire `beforeinstallprompt` once, often before React has
// mounted, so we capture it here at module load and let components subscribe.
// iOS Safari has no install prompt: we detect it so the UI can show the
// "Share → Add to Home Screen" hint instead.

import serverWatch from "./api/serverWatch.js";

let deferredPrompt = null;
let waitingWorker = null; // a new version of the app, ready to take over
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn());

export const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;

export const isIOS = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1); // iPadOS reports as Mac

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // keep the event so our own button can trigger it
    deferredPrompt = e;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    notify();
  });
}

export const canPromptInstall = () => deferredPrompt !== null;

export function subscribePwa(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Shows the browser's install dialog. Resolves to "accepted" | "dismissed" | "unavailable". */
export async function promptInstall() {
  if (!deferredPrompt) return "unavailable";
  const e = deferredPrompt;
  deferredPrompt = null; // a prompt event can only be used once
  notify();
  await e.prompt();
  const { outcome } = await e.userChoice;
  return outcome;
}

// Offline support (installable app + live QR without signal). Production only,
// so the dev server never serves stale code from the cache.
export function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || !import.meta.env.PROD) return;
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((registration) => {
        const check = () => {
          // Without a controller this is the first install, not an update.
          if (!registration.waiting || !navigator.serviceWorker.controller) return;
          waitingWorker = registration.waiting;
          notify();
        };
        check();
        registration.addEventListener("updatefound", () => {
          registration.installing?.addEventListener("statechange", check);
        });
        // The browser's own check for a new version fails while the server sleeps.
        serverWatch.onServerBack(() => registration.update().catch(() => {}));
      })
      .catch(() => {});
  });
}

// The app opens from the cache, so a new version waits until the visitor
// chooses to reload: a half-filled form is never lost.
export const isUpdateReady = () => waitingWorker !== null;

export function applyUpdate() {
  const reload = () => window.location.reload();
  if (waitingWorker?.state !== "installed") {
    reload(); // another tab already switched to it
    return;
  }
  navigator.serviceWorker.addEventListener("controllerchange", reload, { once: true });
  waitingWorker.postMessage("activate");
}
