// Makes the app installable and quick to open. It keeps only the app's own files, never data:
// answers from the API (salaries, attendance) go to another address and are not touched here.
const CACHE = "hcm-lite-v1";
const OFFLINE = ["/offline.html", "/icons/icon-192.png"];
const MAX_FILES = 40; // old versions of the app files are dropped after this many

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(OFFLINE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

async function appFile(request) {
  const cache = await caches.open(CACHE);
  const saved = await cache.match(request);
  if (saved) return saved; // the file name changes with its content, so a saved one is never out of date
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    const files = (await cache.keys()).filter((key) => new URL(key.url).pathname.startsWith("/assets/"));
    await Promise.all(files.slice(0, Math.max(0, files.length - MAX_FILES)).map((key) => cache.delete(key)));
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(() => caches.match("/offline.html"))); // always the newest page when online
  } else if (url.pathname.startsWith("/assets/") || OFFLINE.includes(url.pathname)) {
    event.respondWith(appFile(request));
  }
});
