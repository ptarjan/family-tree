// Offline use (see "Offline" in tools/site/README.md). Registers the service worker (sw.js), shows a quiet notice while
// the page is answering from saved copies, and after unlock saves the encrypted files of this reader's own set: every
// person file in state.idx, plus (a toggle) their photos and record scans. The worker stores only files the site already
// serves, still encrypted; the keys stay where app.js keeps them and nothing decrypted is ever stored.
"use strict";
const OFF_PHOTOS = "familytree.offlinePhotos"; // "1" once the reader asked for photos to be saved (a flag, no content)
const OFF_DATA = "ft-data";                     // the worker's cache of encrypted files (same name as in sw.js)
const offState = { saved: false, total: 0, done: 0, failed: 0, photos: { done: 0, total: 0, failed: 0, running: false }, running: false };

const offlineOK = () => "serviceWorker" in navigator && "caches" in window && (location.protocol === "https:" || location.hostname === "localhost");
const personPath = async (k) => "p/" + hex(await sha("familytree-file:" + k), 8) + ".bin";
const photoPath = async (k) => "i/" + hex(await sha("familytree-photo:" + k), 8) + ".bin";
const wantsPhotos = () => { try { return localStorage.getItem(OFF_PHOTOS) === "1"; } catch (_) { return false; } };
const offlineNow = () => !navigator.onLine || offState.saved;

function offlineNotice() {
  let el = document.getElementById("offnote");
  if (!el) {
    el = document.createElement("div");
    el.id = "offnote"; el.setAttribute("role", "status"); el.hidden = true;
    el.textContent = "Offline — showing saved copy";
    document.body.appendChild(el);
  }
  el.hidden = !offlineNow();
  for (const b of document.querySelectorAll("#askbtn")) b.title = offlineNow() ? "Asking needs a connection" : "";
}
addEventListener("online", () => { offState.saved = false; offlineNotice(); offlineStart(); });
addEventListener("offline", offlineNotice);
if (offlineOK()) {
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (!e.data || !e.data.ft) return;
    offState.saved = e.data.ft === "saved";
    offlineNotice();
  });
}

// the worker is only useful once it controls this page; on a first visit that follows a moment after registering
async function workerReady() {
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise((ok) => navigator.serviceWorker.addEventListener("controllerchange", ok, { once: true }));
}
async function pool(items, n, job) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) await job(items[i++]); }));
}
async function grab(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(path + " " + res.status);
  await res.arrayBuffer(); // the worker keeps its own copy
}

// everyone this reader may see, nearest the home person first, so a stopped save has the closest family
function nearestFirst() {
  const seen = new Set(), order = [];
  const home = homeId();
  const queue = home ? [home] : [];
  const visit = (id) => { if (id && id !== "?" && state.idx[id] && !seen.has(id)) { seen.add(id); queue.push(id); } };
  if (home) seen.add(home);
  while (queue.length) {
    const id = queue.shift(), c = state.idx[id];
    order.push(id);
    visit(c.fa); visit(c.mo);
    for (const [sp, kids] of c.fams) { visit(sp); kids.forEach(visit); }
  }
  for (const id of Object.keys(state.idx)) if (!seen.has(id)) order.push(id);
  return order;
}

function offlineBar() {
  let el = document.getElementById("offsave");
  if (!el) {
    el = document.createElement("span");
    el.id = "offsave";
    document.querySelector(".foot").prepend(el);
    el.addEventListener("click", (e) => {
      if (!e.target.closest("button")) return;
      try { if (wantsPhotos()) localStorage.removeItem(OFF_PHOTOS); else localStorage.setItem(OFF_PHOTOS, "1"); } catch (_) {}
      offlineStart(); offlineBar();
    });
  }
  const p = offState.photos, n = Object.keys(state.idx).length;
  const people = offState.running ? "Saving " + n + " people for offline: " + offState.done + " done…"
    : offState.failed ? offState.done + " of " + n + " people saved for offline (" + offState.failed + " could not be fetched; will retry)"
    : offState.done >= n && n ? "All " + n + " people saved for offline" : "";
  let photos = "";
  if (wantsPhotos()) photos = p.running ? " Saving photos… " + p.done + " of " + p.total + "."
    : p.failed ? " Photos: " + p.done + " of " + p.total + " saved (" + p.failed + " failed; will retry)." : p.total ? " " + p.total + " photos and scans saved." : "";
  el.innerHTML = (people ? "<span>" + esc(people) + esc(photos) + "</span> " : "") +
    '<button type="button" title="Photos and record scans take much more room than the family pages">' +
    (wantsPhotos() ? "Stop saving photos" : "Save photos for offline") + "</button>";
}

// one save pass: people first, then (if asked) photos; files already saved come straight from the cache and cost no network
async function offlineStart() {
  if (!offlineOK() || offState.running || offState.photos.running || !navigator.onLine || !Object.keys(state.idx).length) return;
  await workerReady();
  offState.running = true; offState.done = 0; offState.failed = 0; offlineBar();
  const ids = nearestFirst();
  try {
    for (const path of [...(state.gate || [])]) await grab(path).catch(() => {}); // what opened this reader's index (a first visit missed the worker)
    const wanted = [];
    let tick = 0;
    await pool(ids, 4, async (id) => {
      const path = await personPath(state.idx[id].k);
      wanted.push(path);
      try { await grab(path); offState.done++; } catch (_) { offState.failed++; }
      if (++tick % 25 === 0) offlineBar();
    });
    if (!offState.failed) await offlinePrune(["p/"], wanted);
    const index = [...(state.gate || [])].filter((x) => x.startsWith("data/"));
    if (index.length && !offState.failed) await offlinePrune(["data/"], index); // the master's index files of older publishes
  } finally { offState.running = false; offlineBar(); }
  if (wantsPhotos() && !offState.failed) await offlinePhotos(ids);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // ask the browser not to evict what was saved
}

// photo and scan keys live only inside each person's page: read each page once, keep the keys' file names, drop the page
async function offlinePhotos(ids) {
  const P = offState.photos;
  P.running = true; P.done = 0; P.failed = 0; P.total = 0; offlineBar();
  try {
    const paths = new Set();
    await pool(ids, 4, async (id) => {
      try {
        const buf = await fetchBin(await personPath(state.idx[id].k));
        const page = await gunzipJSON(await decrypt(b64(state.idx[id].k), buf.slice(0, 12), buf.slice(12)));
        for (const row of [...(page.ph || []), ...(page.rc || [])]) paths.add(await photoPath(row[0]));
      } catch (_) { P.failed++; }
    });
    for (const id of ids) if (state.idx[id].t) paths.add(await photoPath(state.idx[id].t)); // the small portraits in lists and search
    const list = [...paths];
    P.total = list.length;
    let tick = 0;
    await pool(list, 3, async (path) => {
      try { await grab(path); P.done++; } catch (_) { P.failed++; }
      if (++tick % 10 === 0) offlineBar();
    });
    if (!P.failed) await offlinePrune(["i/"], list);
  } finally { P.running = false; offlineBar(); }
}

// drop saved files this reader's current set no longer names (old publishes); only after a pass that fetched everything
async function offlinePrune(scopes, keepPaths) {
  try {
    const cache = await caches.open(OFF_DATA), keep = new Set(keepPaths.map((p) => new URL(p, location.href).href));
    for (const req of await cache.keys()) {
      const rel = req.url.slice(new URL(".", location.href).href.length);
      if (scopes.some((s) => rel.startsWith(s)) && !keep.has(req.url)) await cache.delete(req);
    }
  } catch (_) {}
}
// "Forget this device" also empties the saved copies
async function offlineForget() {
  try { await caches.delete(OFF_DATA); localStorage.removeItem(OFF_PHOTOS); } catch (_) {}
}

if (offlineOK()) {
  navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(() => {});
  const begin = () => { if (!$("#bar").hidden && !offState.started) { offState.started = true; offlineBar(); offlineStart(); } };
  new MutationObserver(begin).observe($("#bar"), { attributes: true });
  begin();
}
offlineNotice();
