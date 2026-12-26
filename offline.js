// Offline use (see "Offline" in tools/site/README.md). Registers the service worker (sw.js), shows a quiet notice while
// the page is answering from saved copies, and after unlock saves the encrypted files of this reader's own set: every
// person file in state.idx, plus (a toggle) their photos and record scans. The worker stores only files the site already
// serves, still encrypted; the keys stay where app.js keeps them and nothing decrypted is ever stored.
"use strict";
const OFF_PHOTOS = "familytree.offlinePhotos"; // "1" once the reader asked for photos to be saved (a flag, no content)
const OFF_NAMES = "familytree.offlinePhotoNames"; // person file name -> its photo file names, so a pass reads only new person files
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

// A newer version of the site. The worker answers a slow start (an iPad waking up) with the saved page, and a tab left open
// keeps the old one, so the page itself asks what is published now and moves to it: by itself while nobody has touched it
// since it was opened or came back, else with a small button, so nothing being read or typed is lost.
const shellNames = (html) => (html.match(/[\w-]+\.(?:js|css)\?v=[0-9a-f]+/g) || []).sort().join(" ");
const shellHere = shellNames([...document.querySelectorAll("script[src], link[rel=stylesheet]")].map((el) => el.getAttribute("src") || el.getAttribute("href")).join(" "));
// the names of the published files when they differ from this page's, "" when they are the same or nobody can say
async function newShell() {
  try {
    const r = await fetch("index.html?r=" + Date.now(), { cache: "no-store", headers: { "x-ft-live": "1" } });
    const now = r.ok ? shellNames(await r.text()) : "";
    return shellHere && now && now !== shellHere ? now : "";
  } catch (_) { return ""; }
}
const fresh = { touched: false, at: 0, busy: false };
for (const ev of ["pointerdown", "touchstart", "keydown", "wheel"]) addEventListener(ev, () => { fresh.touched = true; }, { passive: true, capture: true });
const inUse = () => fresh.touched || window.scrollY > 50 || !!document.querySelector("#fitview") ||
  [...document.querySelectorAll("textarea, input:not([type=checkbox]):not([type=radio])")].some((el) => el.value);
async function freshen() {
  if (fresh.busy || Date.now() - fresh.at < 60000) return;
  fresh.busy = true;
  const now = await newShell();
  fresh.busy = false; fresh.at = Date.now();
  if (!now || document.getElementById("newver")) return;
  let tried = "";
  try { tried = sessionStorage.getItem("familytree.shellTried"); } catch (_) { tried = now; }
  if (tried !== now && !inUse()) { // once per version: a reload that still brings the old page must not loop
    try { sessionStorage.setItem("familytree.shellTried", now); return location.reload(); } catch (_) {}
  }
  const b = document.createElement("button");
  b.id = "newver"; b.type = "button"; b.textContent = "New version — tap to update";
  b.addEventListener("click", () => location.reload());
  document.body.appendChild(b);
}
if (location.protocol === "https:" || location.hostname === "localhost") {
  const back = () => { fresh.touched = false; freshen(); };
  back();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") back(); });
  addEventListener("pageshow", (e) => { if (e.persisted) back(); });
}

// the worker is only useful once it controls this page; on a first visit that follows a moment after registering
async function workerReady() {
  await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await new Promise((ok) => navigator.serviceWorker.addEventListener("controllerchange", ok, { once: true }));
}
// n at a time with a rest between, and only while the reader's own loading is done: the rests also let a new worker take over
async function pool(items, n, job) {
  for (let i = 0; i < items.length; i += n) {
    do await new Promise((ok) => setTimeout(ok, loading ? 250 : 20)); while (loading);
    await Promise.all(items.slice(i, i + n).map(job));
  }
}
async function grab(path) {
  const res = await fetch(path, { headers: { "x-ft-save": "1" } }); // the worker answers once its copy is written
  if (!res.ok) throw new Error(path + " " + res.status);
  await res.arrayBuffer();
}
// a picture from its own site (MEDIA, app.js), saved here under its i/ name, as sw.js looks for it; else from i/ as ever
async function grabPicture(path) {
  if (MEDIA) {
    try {
      const res = await fetch(MEDIA + path, { headers: { "x-ft-save": "1" } });
      if (res.ok) return void (await (await caches.open(OFF_DATA)).put(savedURL(path), res));
    } catch (_) {}
  }
  return grab(path);
}
const savedURL = (path) => new URL(path, location.href).href;
// the saved files, listed once per pass
const savedFiles = async () => new Set((await (await caches.open(OFF_DATA)).keys()).map((r) => r.url));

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
    visit(c.fa); visit(c.mo); for (const o of c.op || []) visit(o[0]);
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

// one save pass: people first, then (if asked) photos; only files not saved yet are fetched
async function offlineStart() {
  if (!offlineOK() || offState.running || offState.photos.running || !navigator.onLine || !Object.keys(state.idx).length) return;
  offState.running = true; offState.done = 0; offState.failed = 0;
  const ids = nearestFirst();
  let have;
  try {
    await workerReady();
    await new Promise((ok) => setTimeout(ok, 3000)); // the page the reader came for goes first
    navigator.serviceWorker.controller.postMessage({ ft: "tidy" });
    have = await savedFiles();
    const missing = (path) => !have.has(savedURL(path));
    const gates = [...(state.gate || [])]; // what opened this reader's index (a first visit missed the worker)
    await pool(gates.filter(missing), 4, (path) => grab(path).catch(() => {}));
    const wanted = await Promise.all(ids.map((id) => personPath(state.idx[id].k)));
    const todo = wanted.filter(missing);
    offState.done = wanted.length - todo.length;
    let tick = 0;
    await pool(todo, 4, async (path) => {
      try { await grab(path); offState.done++; } catch (_) { offState.failed++; }
      if (++tick % 25 === 0) offlineBar();
    });
    if (!offState.failed) await offlinePrune(have, "p/", wanted);
    const index = gates.filter((x) => x.startsWith("data/"));
    if (index.length && !offState.failed) await offlinePrune(have, "data/", index); // the master's index files of older publishes
  } catch (_) { offState.failed = offState.failed || 1; } // Cache Storage refused: the next visit tries again
  finally { offState.running = false; offlineBar(); }
  if (wantsPhotos() && !offState.failed) await offlinePhotos(ids, have);
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); // ask the browser not to evict what was saved
}

// photo and scan keys live only inside each person's page: read each page once, keep the keys' file names, drop the page
async function offlinePhotos(ids, have) {
  const P = offState.photos;
  P.running = true; P.done = 0; P.failed = 0; P.total = 0; offlineBar();
  try {
    let old = {};
    const names = {}, paths = new Set();
    try { old = JSON.parse(localStorage.getItem(OFF_NAMES)) || {}; } catch (_) {}
    const people = await Promise.all(ids.map(async (id) => [id, await personPath(state.idx[id].k)]));
    for (const [, path] of people) if (old[path]) names[path] = old[path];
    await pool(people.filter(([, path]) => !names[path]), 4, async ([id, path]) => {
      try {
        const buf = await fetchBin(path);
        const page = await gunzipJSON(await decrypt(b64(state.idx[id].k), buf.slice(0, 12), buf.slice(12)));
        names[path] = await Promise.all([...(page.ph || []), ...(page.rc || [])].map((row) => photoPath(row[0])));
      } catch (_) { P.failed++; }
    });
    try { localStorage.setItem(OFF_NAMES, JSON.stringify(names)); } catch (_) {}
    for (const list of Object.values(names)) for (const path of list) paths.add(path);
    const small = new Set();
    for (const id of ids) if (state.idx[id].t) small.add(await photoPath(state.idx[id].t)); // the small portraits in lists and search
    for (const path of small) paths.add(path);
    const list = [...paths], todo = list.filter((path) => !have.has(savedURL(path)));
    P.total = list.length; P.done = list.length - todo.length;
    let tick = 0;
    await pool(todo, 3, async (path) => {
      try { await (small.has(path) ? grab : grabPicture)(path); P.done++; } catch (_) { P.failed++; }
      if (++tick % 10 === 0) offlineBar();
    });
    if (!P.failed) await offlinePrune(have, "i/", list);
  } finally { P.running = false; offlineBar(); }
}

// drop saved files this reader's current set no longer names (old publishes); only after a pass that fetched everything
async function offlinePrune(have, folder, keepPaths) {
  try {
    const cache = await caches.open(OFF_DATA), keep = new Set(keepPaths.map(savedURL)), start = savedURL(folder);
    await pool([...have].filter((url) => url.startsWith(start) && !keep.has(url)), 4, (url) => cache.delete(url));
  } catch (_) {}
}
// "Forget this device" also empties the saved copies
async function offlineForget() {
  try { await caches.delete(OFF_DATA); localStorage.removeItem(OFF_PHOTOS); localStorage.removeItem(OFF_NAMES); } catch (_) {}
}

if (offlineOK()) {
  // A new worker takes over by itself, unless the one it replaces hangs on a request: the browser then keeps it waiting for
  // good. Dropping the registration makes the next load come from the network and start afresh; the saved files stay.
  navigator.serviceWorker.register("sw.js", { scope: "./" }).then((reg) => {
    const check = () => { const w = reg.waiting; if (w) setTimeout(() => { if (reg.waiting === w) reg.unregister(); }, 12000); };
    check();
    reg.addEventListener("updatefound", () => { if (reg.installing) reg.installing.addEventListener("statechange", check); });
  }).catch(() => {});
  const begin = () => { if (!$("#bar").hidden && !offState.started) { offState.started = true; offlineBar(); offlineStart(); } };
  new MutationObserver(begin).observe($("#bar"), { attributes: true });
  begin();
}
offlineNotice();
