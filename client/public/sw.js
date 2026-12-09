/* FitZone service worker.
 *
 * Goal: the app opens and the member's live QR pass keeps working with no
 * signal (gym basements are notorious). The QR code itself is computed on the
 * phone from the pass secret, so all we need offline is the app shell and the
 * last membership response.
 *
 * - Page navigations: network first, fall back to the cached app shell.
 * - Built assets (/assets/*, icons): cache first (file names are hashed).
 * - A few member GET endpoints: network first, fall back to the last good copy.
 *   Everything else from the API goes straight to the network, uncached.
 */
const VERSION = "v2";
const SHELL_CACHE = `fitzone-shell-${VERSION}`;
const API_CACHE = "fitzone-api"; // cleared by the app on logout
const SHELL_URLS = [
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-192.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png",
];

// API paths (suffix match, so it works whether the API is on /api or another host).
const OFFLINE_API = ["/subscriptions/membership", "/users/me", "/attendance/mine"];

// Cache index.html plus the hashed JS/CSS it references, so the app opens
// offline even if the first visit never made a second page load. Fonts and
// other files are picked up by the runtime cache as they are requested.
async function precacheShell() {
  const cache = await caches.open(SHELL_CACHE);
  await cache.addAll(SHELL_URLS);
  const response = await fetch("/", { cache: "no-cache" });
  if (!response.ok) return;
  const html = await response.clone().text();
  await cache.put("/", response);
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  await cache.addAll([...new Set(assets)]);
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("fitzone-shell-") && k !== SHELL_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const isOfflineApi = (url) => OFFLINE_API.some((p) => url.pathname.endsWith(p));

// A cached membership response carries an old serverTime; drop it so the QR
// uses the phone's clock instead of a stale offset, and flag the copy.
async function markOffline(response) {
  try {
    const body = await response.clone().json();
    if (body && body.data && typeof body.data === "object") {
      delete body.data.serverTime;
      body.data.offline = true;
    }
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch {
    return response;
  }
}

async function apiNetworkFirst(request) {
  const cache = await caches.open(API_CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return markOffline(cached);
    throw err;
  }
}

async function navigationNetworkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(SHELL_CACHE);
      cache.put("/", response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match("/");
    return cached || Response.error();
  }
}

async function assetCacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(SHELL_CACHE);
    cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (request.mode === "navigate") {
    event.respondWith(navigationNetworkFirst(request));
    return;
  }
  if (isOfflineApi(url)) {
    event.respondWith(apiNetworkFirst(request));
    return;
  }
  if (url.origin === self.location.origin && (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/"))) {
    event.respondWith(assetCacheFirst(request));
  }
});
