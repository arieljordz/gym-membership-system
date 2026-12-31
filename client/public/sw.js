/* FitZone service worker.
 *
 * Goal: the app opens and the member's live QR pass keeps working with no
 * signal (gym basements are notorious). The QR code itself is computed on the
 * phone from the pass secret, so all we need offline is the app shell and the
 * last membership response.
 *
 * It also opens the app at once while the server, which serves these pages
 * too, is still waking up.
 *
 * - Page navigations: the cached app shell. A new build is cached next to it
 *   and takes over when the visitor chooses to reload (see src/pwa.js).
 * - Built assets (/assets/*, icons): cache first (file names are hashed).
 * - A few member GET endpoints: network first, fall back to the last good copy.
 *   Everything else from the API goes straight to the network, uncached.
 */
// Filled in by the build (vite.config.js): the version changes with every build
// that differs, `files` are the built files to cache.
const BUILD = { version: "dev", files: [] };
const SHELL_CACHE = `fitzone-shell-${BUILD.version}`;
const API_CACHE = "fitzone-api"; // cleared by the app on logout

// API paths (suffix match, so it works whether the API is on /api or another host).
const OFFLINE_API = ["/subscriptions/membership", "/users/me", "/attendance/mine"];

const isHtml = (response) => (response.headers.get("Content-Type") || "").includes("text/html");

// Cache the complete build, or nothing: if any file is missing or replaced by a
// page of the hosting, the install fails and the browser tries again later.
async function precacheShell() {
  const cache = await caches.open(SHELL_CACHE);
  const response = await fetch("/", { cache: "no-cache" });
  const html = await response.clone().text();
  const used = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  if (!response.ok || !html.includes('id="root"') || !used.every((file) => BUILD.files.includes(file))) {
    throw new Error("This is not the page of this build");
  }
  await Promise.all(
    BUILD.files.map(async (file) => {
      const res = await fetch(file, { cache: "no-cache" });
      if (!res.ok || isHtml(res)) throw new Error(`Couldn't load ${file}`);
      await cache.put(file, res);
    })
  );
  await cache.put("/", response);
}

self.addEventListener("install", (event) => {
  event.waitUntil(precacheShell());
});

// Sent by the page when the visitor chooses to reload into the new version.
self.addEventListener("message", (event) => {
  if (event.data === "activate") self.skipWaiting();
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

// 502 and up come from the host or a proxy while the server is down or
// restarting, never from the app itself. Neither does a page instead of data.
const isServerDown = (response) => response.status >= 502 || isHtml(response);

// A cached membership response carries an old serverTime; drop it so the QR
// uses the phone's clock instead of a stale offset, and flag the copy. The
// header tells src/api/serverWatch.js that the server itself hasn't answered.
async function markOffline(response) {
  try {
    const body = await response.clone().json();
    if (body && body.data && typeof body.data === "object") {
      delete body.data.serverTime;
      body.data.offline = true;
    }
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json", "X-Saved-Copy": "1" },
    });
  } catch {
    return response;
  }
}

async function apiNetworkFirst(request) {
  const cache = await caches.open(API_CACHE);
  try {
    const response = await fetch(request);
    if (isServerDown(response)) {
      const cached = await cache.match(request);
      if (cached) return markOffline(cached);
    } else if (response.ok) {
      cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return markOffline(cached);
    throw err;
  }
}

async function pageCacheFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  return (await cache.match("/")) || fetch(request);
}

async function assetCacheFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok && !isHtml(response)) cache.put(request, response.clone());
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (request.mode === "navigate") {
    // The API may share this address; its responses are not app pages.
    if (/^\/api(\/|$)/i.test(url.pathname)) return;
    // Neither is a file opened in its own tab.
    if (/\.[^/]*$/.test(url.pathname)) return;
    event.respondWith(pageCacheFirst(request));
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
