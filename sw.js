// Service worker: keeps the family tree working with no network (see "Offline" in tools/site/README.md).
// build.py fills in the version (a hash of every shell file) and the list of shell files to keep, so a new publish
// is a new worker, which fetches the new shell; older shell caches go once it is whole.
// Only same-origin GETs are handled; everything cached here is a file the site already serves, still encrypted.
"use strict";
const VERSION = "26361a6fd3";
const SHELL_FILES = [
  "app.js?v=d33c43f869",
  "ask.js?v=6ccce94856",
  "chart.js?v=ad15df0cb8",
  "charts-menu.css?v=03bef17d62",
  "charts-menu.js?v=edbfe4b4aa",
  "decades.css?v=8d6f5a9a09",
  "decades.js?v=3e97c9663d",
  "dna.css?v=d553d0d888",
  "dna.js?v=56d4262f33",
  "faces.css?v=6330c4577c",
  "faces.js?v=d0687f5736",
  "families.css?v=2555b46d7e",
  "families.js?v=318bad158f",
  "family-size.css?v=1ae24a9423",
  "family-size.js?v=4def3facfc",
  "fan.css?v=d4f5e365ab",
  "fan.js?v=1e7d6588b4",
  "globe-land.js?v=a45338dfbb",
  "globe.css?v=ebe171419f",
  "globe.js?v=d749ebd8f4",
  "icons/icon-180.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "index.html",
  "known.css?v=bd34531a89",
  "known.js?v=7dddfd5907",
  "leaflet.css?v=db05071fdd",
  "leaflet.js?v=ff61147894",
  "lifelines.css?v=b382b3ea44",
  "lifelines.js?v=08176649d2",
  "lifespans.css?v=d06432f91d",
  "lifespans.js?v=79a71330ff",
  "manifest.webmanifest",
  "migration.css?v=db4932c534",
  "migration.js?v=9da47f3af1",
  "minard.css?v=f1504e5e1d",
  "minard.js?v=b3b15009b2",
  "names.css?v=063654587b",
  "names.js?v=d221ef6a7e",
  "offline.js?v=9b4284c819",
  "panzoom.js?v=78f53d84dd",
  "provinces.js?v=2e184371ec",
  "slope.css?v=8303730ee8",
  "slope.js?v=69f551f96a",
  "style.css?v=35bd6895c9",
  "surname-river.css?v=f5cc6807e4",
  "surname-river.js?v=d1dae82e94",
  "theme.js?v=d4062e2704",
  "timeline-history.js?v=6e00cb5f2b",
  "timeline.css?v=d760efe176",
  "timeline.js?v=36c2e35b3c",
  "viz_catalog.js?v=7fda0fbf9b",
  "work.css?v=bb3aef9e11",
  "work.js?v=57fd94d72c",
  "world.js?v=65cc2784fc"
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
const MEDIA = BASE.replace(/\/$/, "-media/");              // the pictures' own site beside this one (site_media.py), outside this scope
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
// (`key`: the name it is saved under, when that is not its own)
async function savedFirst(e, cacheName, req, key = req) {
  const hit = find(cacheName, key);
  const quick = await within(CACHE_MS, hit);
  if (quick) return quick;
  const net = fetch(req).then(async (r) => {
    if (!r.ok) return (await within(SLOW_MS, hit)) || r;
    keep(e, cacheName, key, r, hit);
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
  if (req.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith(MEDIA)) {  // a picture is saved under its i/ name wherever it came from, so one saved before the move is found
    const pic = url.pathname.slice(MEDIA.length);
    if (/^i\/[0-9a-f]{16}\.bin$/.test(pic) && !req.headers.has("x-ft-save")) e.respondWith(savedFirst(e, DATA, req, BASE + pic));
    return;  // x-ft-save: offline.js writes that copy itself
  }
  if (!url.pathname.startsWith(BASE)) return;
  const rel = url.pathname.slice(BASE.length);
  if (IMMUTABLE.test(rel)) e.respondWith((req.headers.has("x-ft-save") ? saveAhead : savedFirst)(e, DATA, req));
  else if (MUTABLE.test(rel)) e.respondWith(networkFirst(e, DATA, req, req, null));
  else if (PAGE.test(rel)) {
    const shell = rel === "" || rel === "index.html";
    const key = shell ? new Request(BASE + "index.html") : req;  // ?r=... and the bare folder URL are the same page
    e.respondWith(networkFirst(e, shell ? SHELL : DATA, req, key, BASE + "index.html"));
  } else if (ASSET.test(rel)) e.respondWith(url.search ? savedFirst(e, SHELL, req) : networkFirst(e, SHELL, req, req, null));  // ?v=<hash> names never change
});
