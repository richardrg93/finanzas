const CACHE_NAME = "synaux-finanzas-v70";
const ASSETS = ["./index.html", "./styles.css", "./data.js", "./supabase-config.js", "./auth-sync.js", "./datepicker.js", "./app.js", "./manifest.json", "./icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = event.request.url;
  // Always go network-first for API / Apps Script calls
  if (url.includes("/api/") || url.includes("script.google.com") || url.includes("googleapis.com") || url.includes("api.anthropic.com") || url.includes("supabase.co") || url.includes("api.coingecko.com")) {
    return;
  }
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
