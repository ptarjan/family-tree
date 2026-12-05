// Service worker: keeps the family tree working with no network (see "Offline" in tools/site/README.md).
// build.py fills in the version (a hash of every shell file) and the list of shell files to keep, so a new publish
// is a new worker, which fetches the new shell, then deletes every older shell cache.
// Only same-origin GETs are handled; everything cached here is a file the site already serves, still encrypted.
"use strict";
const VERSION = "145d69b1c2";
const SHELL_FILES = [
  "app.js?v=8a0a0a7b46",
  "ask.js?v=6ccce94856",
  "chart.js?v=f321d1b64c",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "index.html",
  "manifest.webmanifest",
  "offline.js?v=4ad826c006",
  "style.css?v=d77766f662",
  "theme.js?v=d4062e2704"
];
const SHELL = "ft-shell-" + VERSION;   // html, js, css, manifest, icons: replaced as a whole by every publish
const DATA = "ft-data";                // encrypted files; p/ i/ data/ are content-addressed, k/ s/ keys.json l/ are replaced in place
const SLOW_MS = 6000;                  // a mutable file whose network answer takes longer than this is served from the saved copy

const BASE = new URL(self.registration.scope).pathname;
const IMMUTABLE = /^(p|i|data)\/[0-9a-f]{16}\.bin$/;     // the name follows the content: a cached copy is never stale
const MUTABLE = /^((k|s)\/[0-9a-f]{16}\.json|keys\.json|n\.json)$/;
const PAGE = /^(|index\.html|l\/[0-9a-f]{16}\.html)$/;    // the shell page and the share-link preview stubs
const ASSET = /\.(js|css|png|webmanifest)$/;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("ft-shell-") && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

// pages show "Offline" only while the worker is answering from saved copies ("saved") and hide it on a live answer ("live")
async function tell(t) {
  for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage({ ft: t });
}
async function keep(cacheName, key, res) {
  if (res && res.ok) await (await caches.open(cacheName)).put(key, res.clone());
  return res;
}
// the saved copy answers at once
async function cacheFirst(cacheName, req) {
  const hit = await (await caches.open(cacheName)).match(req);
  return hit || keep(cacheName, req, await fetch(req));
}
// the saved copy answers at once; a changed file is fetched behind it for next time
async function revalidate(cacheName, req) {
  const hit = await (await caches.open(cacheName)).match(req);
  const net = fetch(req).then((r) => keep(cacheName, req, r));
  if (!hit) return net;
  net.catch(() => {});
  return hit;
}
// the network first, so an update arrives as soon as it exists; the saved copy answers when there is no network
// or the network is slower than SLOW_MS (the late answer is still saved for next time)
async function networkFirst(cacheName, req, key, fallback) {
  const cache = await caches.open(cacheName);
  let done = false, timer;   // done: the network has answered or failed, so the slow timer must say nothing
  const net = fetch(req).then(async (r) => { done = true; clearTimeout(timer); if (r.ok) { await cache.put(key, r.clone()); tell("live"); } return r; });
  net.catch(() => {});
  const late = net.catch(async () => {
    done = true; clearTimeout(timer);
    const s = (await cache.match(key)) || (fallback && (await (await caches.open(SHELL)).match(fallback)));
    if (!s) throw new Error("offline and not saved");
    tell("saved");
    return s;
  });
  const slow = new Promise((ok) => { timer = setTimeout(async () => { if (done) return; const s = await cache.match(key); if (s && !done) { tell("saved"); ok(s); } }, SLOW_MS); });
  return Promise.race([late, slow]);
}

self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;
  const rel = url.pathname.slice(BASE.length);
  if (IMMUTABLE.test(rel)) e.respondWith(cacheFirst(DATA, req));
  else if (MUTABLE.test(rel)) e.respondWith(networkFirst(DATA, req, req, null));
  else if (PAGE.test(rel)) {
    const shell = rel === "" || rel === "index.html";
    const key = shell ? new Request(BASE + "index.html") : req;  // ?r=... and the bare folder URL are the same page
    e.respondWith(networkFirst(shell ? SHELL : DATA, req, key, BASE + "index.html"));
  } else if (ASSET.test(rel)) e.respondWith(url.search ? cacheFirst(SHELL, req) : revalidate(SHELL, req));  // ?v=<hash> names never change
});
