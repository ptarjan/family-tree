// Service worker: keeps the family tree working with no network (see "Offline" in tools/site/README.md).
// build.py fills in the version (a hash of every shell file) and the list of shell files to keep, so a new publish
// is a new worker, which fetches the new shell; older shell caches go once it is whole.
// Only same-origin GETs are handled; everything cached here is a file the site already serves, still encrypted.
"use strict";
const VERSION = "fbfa4f8085";
const SHELL_FILES = [
  "app.js?v=c93e850371",
  "ask.js?v=6ccce94856",
  "chart.js?v=ad15df0cb8",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "index.html",
  "manifest.webmanifest",
  "offline.js?v=b0f21e6b8d",
  "panzoom.js?v=78f53d84dd",
  "style.css?v=d9ecf6a919",
  "theme.js?v=d4062e2704"
];
const SHELL = "ft-shell-" + VERSION;   // html, js, css, manifest, icons: replaced as a whole by every publish
const DATA = "ft-data";                // encrypted files; p/ i/ data/ are content-addressed, k/ s/ keys.json l/ are replaced in place
const SLOW_MS = 3000;                  // a mutable file whose network answer takes longer than this is served from the saved copy
const CACHE_MS = 400;                  // a saved copy that takes longer than this to find races the network
const WORK_MS = 8000;                  // Cache Storage work longer than this no longer holds the worker (it may still finish)

const BASE = new URL(self.registration.scope).pathname;
const IMMUTABLE = /^(p|i|data)\/[0-9a-f]{16}\.bin$/;     // the name follows the content: a cached copy is never stale
const MUTABLE = /^((k|s)\/[0-9a-f]{16}\.json|keys\.json|n\.json)$/;
const PAGE = /^(|index\.html|l\/[0-9a-f]{16}\.html)$/;    // the shell page and the share-link preview stubs
const ASSET = /\.(js|css|png|webmanifest)$/;

// Cache Storage can be slow or hang (WebKit, thousands of saved files). No page may wait for it while the network answers,
// and a new worker may not wait for it to take over, so install and activate are bounded: the browser holds every request
// until activate is done, and a worker that never installs can never replace a bad one.
const within = (ms, p) => Promise.race([p, new Promise((ok) => setTimeout(ok, ms))]);

// the shell files this version has not saved yet
async function fillShell() {
  const c = await caches.open(SHELL);
  const have = new Set((await c.keys()).map((r) => r.url));
  const todo = SHELL_FILES.filter((u) => !have.has(new URL(u, self.location).href));
  await c.addAll(todo.map((u) => new Request(u, { cache: "reload" })));
}
self.addEventListener("install", (e) => e.waitUntil(within(WORK_MS, fillShell()).then(() => { self.skipWaiting(); })));
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
// the page asks for this once it is up: older shells go only when this one is whole
async function tidy() {
  await fillShell();
  for (const k of await caches.keys()) if (k.startsWith("ft-shell-") && k !== SHELL) await caches.delete(k);
}
self.addEventListener("message", (e) => { if (e.data && e.data.ft === "tidy") e.waitUntil(within(WORK_MS, tidy()).catch(() => {})); });

// pages show "Offline" only while the worker is answering from saved copies ("saved") and hide it on a live answer ("live")
async function tell(t) {
  for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage({ ft: t });
}
// save a copy behind the answer, unless `saved` (a find() still running) turns one up; call it before the answer is handed
// over (a read body cannot be cloned)
function keep(e, cacheName, key, res, saved) {
  const copy = res.clone();
  const job = Promise.resolve(saved).then((s) => s || caches.open(cacheName).then((c) => c.put(key, copy))).catch(() => {});
  try { e.waitUntil(within(WORK_MS, job)); } catch (_) {}  // the event is over: the write goes on if the worker lives
  return job;
}
// the saved copy, or undefined; a shell file not in this version's cache may be in an older one not yet deleted
async function find(cacheName, key) {
  try {
    const hit = await (await caches.open(cacheName)).match(key);
    if (hit || cacheName !== SHELL) return hit;
    for (const k of await caches.keys()) {
      const old = k.startsWith("ft-shell-") && (await (await caches.open(k)).match(key));
      if (old) return old;
    }
  } catch (_) {}
}
// a file whose name follows its content: the saved copy, or the network when there is none or it is slow to come
async function savedFirst(e, cacheName, req) {
  const hit = find(cacheName, req);
  const quick = await within(CACHE_MS, hit);
  if (quick) return quick;
  const net = fetch(req).then(async (r) => {
    if (!r.ok) return (await within(SLOW_MS, hit)) || r;
    keep(e, cacheName, req, r, hit);
    return r;
  }).catch(async (err) => { const s = await hit; if (s) return s; throw err; });
  return Promise.race([net, hit.then((s) => s || net)]);
}
// the network first, so an update arrives as soon as it exists; the saved copy answers when there is no network
// or the network is slower than SLOW_MS (the late answer is still saved for next time)
function networkFirst(e, cacheName, req, key, fallback) {
  let done = false;   // the network has answered or failed, so the slow timer must say nothing
  const net = fetch(req).then((r) => {
    done = true;
    if (r.ok) { keep(e, cacheName, key, r); tell("live"); }
    return r;
  }, async (err) => {
    done = true;
    const s = (await find(cacheName, key)) || (fallback && (await find(SHELL, fallback)));
    if (!s) throw err;
    tell("saved");
    return s;
  });
  const slow = new Promise((ok) => setTimeout(async () => {
    if (done) return;
    const s = await find(cacheName, key);
    if (s && !done) { tell("saved"); ok(s); }
  }, SLOW_MS));
  return Promise.race([net, slow]);
}
// offline.js saving files ahead: answer only after the write, so the pass goes no faster than the cache does
async function saveAhead(e, cacheName, req) {
  const r = await fetch(req);
  if (r.ok) await keep(e, cacheName, req, r);
  return r;
}

self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return;
  const rel = url.pathname.slice(BASE.length);
  if (IMMUTABLE.test(rel)) e.respondWith((req.headers.has("x-ft-save") ? saveAhead : savedFirst)(e, DATA, req));
  else if (MUTABLE.test(rel)) e.respondWith(networkFirst(e, DATA, req, req, null));
  else if (PAGE.test(rel)) {
    const shell = rel === "" || rel === "index.html";
    const key = shell ? new Request(BASE + "index.html") : req;  // ?r=... and the bare folder URL are the same page
    e.respondWith(networkFirst(e, shell ? SHELL : DATA, req, key, BASE + "index.html"));
  } else if (ASSET.test(rel)) e.respondWith(url.search ? savedFirst(e, SHELL, req) : networkFirst(e, SHELL, req, req, null));  // ?v=<hash> names never change
});
