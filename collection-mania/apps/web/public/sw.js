/**
 * Collection Mania static-shell-only Service Worker.
 *
 * STRICT RULES:
 * - Caches ONLY same-origin static app shell assets (HTML, JS, CSS, icons, manifest).
 * - NEVER touches IndexedDB, NEVER caches user photos / Blobs, NEVER caches `.collectbox` archives.
 * - Uses network-first for navigation / HTML so deployments never stay stuck on an old shell.
 */
const SHELL_CACHE_PREFIX = "collection-mania-shell-";
const SHELL_CACHE_NAME = `${SHELL_CACHE_PREFIX}v1`;

const PRECACHE_URLS = [
  "/",
  "/manifest.webmanifest",
  "/icons/icon-192.svg",
  "/icons/icon-512.svg"
];

function isCacheableStaticShellPath(pathname) {
  if (
    pathname === "/" ||
    pathname === "/index.html" ||
    pathname === "/manifest.webmanifest"
  ) {
    return true;
  }
  if (pathname.startsWith("/_next/static/")) {
    return true;
  }
  if (pathname.startsWith("/icons/")) {
    return true;
  }
  return /\.(js|css|svg|ico|woff2?)$/i.test(pathname);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith(SHELL_CACHE_PREFIX) && key !== SHELL_CACHE_NAME
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return;
  }

  // Navigation / HTML: network-first with offline fallback to cached shell
  if (
    request.mode === "navigate" ||
    url.pathname === "/" ||
    url.pathname === "/index.html"
  ) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === "basic") {
            const copy = response.clone();
            caches
              .open(SHELL_CACHE_NAME)
              .then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() =>
          caches
            .match(request)
            .then((cached) => cached || caches.match("/") || caches.match("/index.html"))
        )
    );
    return;
  }

  // Static shell assets only (JS/CSS/icons/manifest) — NEVER cache user photos or backup files
  if (!isCacheableStaticShellPath(url.pathname)) {
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const networkFetch = fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === "basic") {
            const copy = response.clone();
            caches
              .open(SHELL_CACHE_NAME)
              .then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
