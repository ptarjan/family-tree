// Family tree viewer. Everything is encrypted; one file per person (see tools/site/README.md).
// A share link #k=<token>&p=<id> opens k/<16 hex of sha256(token)>.json: AES-GCM(SHA-256("familytree-share:"
// + token), gzip({h: home id, x: index file and its key})). The master password opens keys.json -> {x: index file, m: share map file}.
// index = {t, h: home id, p: {id: [key, name, dates, place, story, father, mother, [[spouse, [kids]]]]}}
// p/<16 hex of sha256("familytree-file:" + key)>.bin = iv || AES-GCM(key, gzip({n, d, h, ...})), loaded on view.
"use strict";
const STORE = "familytree.keys";
const NAME = "familytree.sender"; // the name the visitor last typed in the note form
const HOME = "familytree.home"; // page id of the person a share link was made for
const $ = (s) => document.querySelector(s);
const b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const { esc, fold } = Viz;
const enc = new TextEncoder();
const state = { idx: {}, home: null, master: false, shares: null, pages: {}, up: 2, zoom: 1, zfloor: 0.2, zcap: 600 };
let entries = null;
const PROGRESS = "data/progress.bin"; // the numbers of the Research progress page: one name, new content with every publish (progress_data.py)
// the sealed files that opened this reader's index (offline.js saves them too, so a later offline visit can unlock)
const gate = (path) => (state.gate = state.gate || new Set()).add(path);

async function sha(s) { return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))); }
const hex = (b, n) => Array.from(b.slice(0, n), (x) => x.toString(16).padStart(2, "0")).join("");
async function decrypt(keyBytes, iv, ct) {
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  return crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ct);
}
async function gunzipJSON(buf) {
  return JSON.parse(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
}
let loading = 0; // encrypted files being fetched for the reader right now (offline.js waits for none)
async function fetchBin(path) {
  loading++;
  try {
    const res = await fetch(path, { cache: "no-store" });
    if (!res.ok) throw new Error("missing " + path);
    return new Uint8Array(await res.arrayBuffer());
  } finally { loading--; }
}
async function sealedFile(path, keyBytes) {
  const buf = await fetchBin(path);
  return gunzipJSON(await decrypt(keyBytes, buf.slice(0, 12), buf.slice(12)));
}

async function loadEntries() {
  if (!entries) { entries = await (await fetch("keys.json", { cache: "no-store" })).json(); gate("keys.json"); }
  return entries;
}
async function tryEntry(pw, e) {
  try {
    const base = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveKey"]);
    const key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: b64(e.s), iterations: e.i, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(e.v) }, key, b64(e.c));
    return JSON.parse(new TextDecoder().decode(pt));
  } catch (_) { return null; }
}
const TOKEN_RX = /^[A-Za-z0-9_-]{22}$/;
async function tryToken(token) {
  try {
    const path = "k/" + hex(await sha(token), 8) + ".json";
    const res = await fetch(path, { cache: "no-store" });
    if (!res.ok) return null;
    const e = await res.json();
    gate(path);
    const r = await gunzipJSON(await decrypt(await sha("familytree-share:" + token), b64(e.v), b64(e.c)));
    if (!r.x) return r; // a copy saved for offline by an older build holds the index itself
    gate("data/" + r.x.f); // the index of everyone this link shows, shared by the links that show the same people
    return Object.assign(await sealedFile("data/" + r.x.f, b64(r.x.k)), { h: r.h });
  } catch (_) { return null; }
}
// a short link code (16 characters) names the long token and the page the link was made for
const SHORT_RX = /^[A-Za-z0-9_-]{16}$/;
async function tryShort(code) {
  try {
    const path = "s/" + hex(await sha("familytree-short-file:" + code), 8) + ".json";
    const res = await fetch(path, { cache: "no-store" });
    if (!res.ok) return null;
    const e = await res.json();
    gate(path);
    const r = await gunzipJSON(await decrypt(await sha("familytree-short:" + code), b64(e.v), b64(e.c)));
    if (r.p) localStorage.setItem(HOME, r.p);
    return await tryToken(r.k);
  } catch (_) { return null; }
}
// a token first (no key stretching), else every password entry
async function unlock(pw, hint) {
  if (SHORT_RX.test(pw)) { const r = await tryShort(pw); if (r) return ["k", r]; }
  if (TOKEN_RX.test(pw)) { const r = await tryToken(pw); if (r) return ["k", r]; }
  const es = await loadEntries();
  if (hint != null && hint !== "k" && es[hint]) { const r = await tryEntry(pw, es[hint]); if (r) return [hint, r]; }
  const rs = await Promise.all(es.map((e) => tryEntry(pw, e)));
  const i = rs.findIndex((x) => x);
  return i < 0 ? null : [i, rs[i]];
}

// several links on one device add up; a relative hidden in one index ("?") may be named in another
function merge(index, S = state) {
  for (const [id, a] of Object.entries(index.p)) {
    const c = { k: a[0], n: a[1], d: a[2], pl: a[3], s: a[4], fa: a[5], mo: a[6], fams: a[7], x: a[8] || "", a: a[9] || "", t: a[10] || "", np: a[11] || 0, o: a[12] || "", b: a[13] || 0, kn: a[14] || 0, op: a[15] || [] }; // t: key of the small portrait, np: life pictures on the page, b: a living person's birth year rounded to 5 (lifelines only, never shown); op: the parents who are not by birth, [[id, kind]] (kin.js)
    const old = S.idx[id];
    if (old) {
      for (const f of ["fa", "mo"]) if (old[f] === "?" && c[f]) old[f] = c[f];
      const named = (op) => (op || []).filter((o) => o[0] !== "?").length;
      if (named(c.op) > named(old.op)) old.op = c.op;
      const known = (fs) => fs.map((f) => f.slice(0, 2)).flat(2).filter((x) => x && x !== "?").length; // the couple type (a third member) is no relative
      if (known(c.fams) > known(old.fams)) old.fams = c.fams;
    } else S.idx[id] = c;
  }
  for (const [day, texts] of index.l || []) {  // changelog items this index may show
    S.log = S.log || {};
    const set = (S.log[day] = S.log[day] || new Map());  // text -> kind
    for (const [k, t] of texts) set.set(t, k);
  }
  if (index.fs) Families.add(S, index.fs); // alive per year by surname (families.js)
  if (index.mn) Minard.add(S, index.mn); // how this reader's people crossed to North America (minard.js)
  if (index.g) MigrationMap.add(S, index.g); // where this reader's dead were born and died (migration.js)
  if (index.cf) { S.cf = index.cf; Names.setVariants(index.cf.nv); if (index.cf.pk) gate(PROGRESS); } // the given-name variants (names.js): names the public JS may not hold (the side labels now come in `g.sd`, migration.py)
  if (index.dna) S.dna = index.dna; // what the one DNA test held says about the lines this reader can see, no names (dna.js)
  if (index.km) S.km = index.km; // lifespans.js: totals by birth decade, no one's year
  if (index.gl) for (const [id, [i, k]] of Object.entries(index.gl.w)) (S.globe = S.globe || {})[id] = index.gl.p[i].concat(k); // where each person lived last [label, lat, lon, precision, kind] (globe.js)
  if (index.z) FamilySize.add(S, index.z); // their marriages, children and generations (family-size.js)
  if (index.o) FamilyWork.add(S, index.o); // the titles of work of this reader's dead (work.js)
  if (index.c) S.codes = Object.assign(S.codes || {}, index.c); // short codes of people in this reader's own set (to pass links on)
  if (!S.home) S.home = index.h;
  if (index.w && !S.whose) { S.title = index.t; S.whose = index.w; } // the master index names its home
}
async function openResult(r, S = state) {
  if (r[0] === "k") { merge(r[1], S); return; }
  const pay = r[1];
  for (const f of [pay.x, pay.m, pay.c]) if (f) gate("data/" + f.f);
  merge(await sealedFile("data/" + pay.x.f, b64(pay.x.k)), S);
  S.shares = await sealedFile("data/" + pay.m.f, b64(pay.m.k));
  S.codes = pay.c ? await sealedFile("data/" + pay.c.f, b64(pay.c.k)) : {};
  S.master = true;
}
function saved() { try { return JSON.parse(localStorage.getItem(STORE)) || []; } catch (_) { return []; } }
async function addPassword(pw, remember) {
  const r = await unlock(pw, null);
  if (!r) return false;
  if (!state.creds) state.creds = [];
  if (!state.creds.includes(pw)) state.creds.push(pw); // ask.js proves this device holds a real link
  await openResult(r);
  if (remember) {
    const list = saved().filter((x) => x.pw !== pw);
    list.push({ pw, i: r[0] });
    localStorage.setItem(STORE, JSON.stringify(list));
  }
  return true;
}

// A tab (or a cached index) older than the last publish names files that are gone: forget the cached
// index and pages, unlock again with what this device remembers, and look the person up once more.
let refreshing = null;
function refreshIndex() {
  if (!refreshing) refreshing = (async () => {
    // build the new index on the side and swap it in only when every saved password opened: a failed
    // or half-done refresh keeps what is on screen
    const old = entries;
    entries = null;
    const fresh = { idx: {}, home: null, master: false, shares: null, pages: {}, whose: null, title: state.title };
    try {
      for (const { pw, i } of saved()) { const r = await unlock(pw, i); if (!r) throw new Error("not opened"); await openResult(r, fresh); }
      if (!Object.keys(fresh.idx).length) throw new Error("empty");
    } catch (err) { entries = old; throw err; }
    Object.assign(state, fresh);
  })().finally(() => { refreshing = null; });
  return refreshing;
}
async function personPage(id, retried) {
  if (!state.pages[id]) {
    const k = state.idx[id].k;
    state.pages[id] = sealedFile("p/" + hex(await sha("familytree-file:" + k), 8) + ".bin", b64(k));
  }
  try { return await state.pages[id]; } catch (err) {
    delete state.pages[id];
    if (retried || !/^missing /.test(err.message)) throw err;
    await refreshIndex().catch(() => {});
    if (!state.idx[id]) throw err;
    return personPage(id, true);
  }
}

function showLogin(again) {
  $("#opening").hidden = true;
  $("#login").hidden = false; $("#view").hidden = true; $("#bar").hidden = !again;
  $("#msg").textContent = ""; $("#pw").value = ""; $("#pw").focus();
}
const first = (n) => n.split(/[ ,]/)[0];
function homeId() {
  return [localStorage.getItem(HOME), state.home].find((x) => x && state.idx[x]) || Object.keys(state.idx)[0];
}

function intro(id) {
  const n = Object.keys(state.idx).length;
  const c = state.idx[id];
  const linked = localStorage.getItem(HOME) === id;
  const head = !linked && state.whose ? esc(state.title) : "Your family";
  const whose = !linked && state.whose ? esc(state.whose) : esc(first(c.n));
  return '<section class="intro"><h1>' + head + "</h1><p>This is the family tree around " + whose + ": " + n +
    " people. Tap anyone in the chart to move the tree to them; their life story and records are underneath. " +
    "Drag the chart sideways to see more.</p>" + shareStrip() + "</section>";
}

// The zoom buttons sit below the chart, so redrawing at another scale moves them with the chart's height (and a shorter
// page clamps the scroll): the page seemed to scroll under the finger. Redraw, then scroll by however far the clicked
// button moved, holding the page open at its old height until the next route so the button can get back where it was.
function drawKeeping(btn) {
  const top = btn.getBoundingClientRect().top, seen = FamilyChart.seen(), ch = $("#chart");
  document.body.style.minHeight = document.documentElement.scrollHeight + "px";
  // the chart's height eases over .35 s (style.css): measured at once the button would not have moved yet, and the page would be left
  // where it was, the chart grown away below the screen with the person and the buttons on it. No easing for this one change of height.
  ch.style.transition = "none";
  drawChart(seen);
  let d = btn.getBoundingClientRect().top - top;
  requestAnimationFrame(() => requestAnimationFrame(() => { ch.style.transition = ""; }));
  // a zoomed-out chart is a window onto the tree: all of it on the screen (not its top under the header), with the buttons that undo it
  if (state.zoom !== 1) d += Math.min(0, ch.getBoundingClientRect().top - d - ($("#bar") ? $("#bar").offsetHeight : 0) - 6);
  if (d) { window.scrollBy(0, d); FamilyChart.glide(seen); }
}
function skeleton() {
  if ($("#chart")) return;
  $("#view").innerHTML = '<div id="intro"></div><nav id="path" class="path" aria-label="Your relative" hidden></nav><div id="chart" class="chart" aria-label="Family chart"></div>' +
    '<div class="tools"><span class="legend"><span class="ab"></span> ' + ancLabel().toLowerCase() + ' · <span class="bm"></span> has a life story · <span class="fb"></span> a relative not in your link</span>' +
    '<span class="grow"></span><span class="btns"><button type="button" id="zout">Zoom out</button><button type="button" id="fit">Fit all</button><button type="button" id="fewer">− generation</button><button type="button" id="more">+ generation</button></span></div>' +
    '<article id="page"></article><p class="note foot">Were you given another link or password? <a href="#" id="another">Enter it here</a> to see both together.</p>';
  $("#more").addEventListener("click", () => { state.up = Math.min(maxUp(), state.up + 1); drawKeeping($("#more")); });
  $("#fewer").addEventListener("click", () => { state.up = Math.max(1, state.up - 1); drawKeeping($("#fewer")); });
  // "Fit all" opens the whole tree in a full-screen view of its own (openFit); once "Zoom out" or a pinch has shrunk the chart
  // inline, the same button puts it back
  $("#fit").addEventListener("click", () => { if (state.zoom !== 1) { state.zoom = 1; drawKeeping($("#fit")); } else openFit($("#fit")); });
  // each step is 0.7 of the last, down to the scale the whole tree fits the screen at (drawChart sets zfloor, and holds the scale to it)
  $("#zout").addEventListener("click", () => { state.zoom = Math.round(state.zoom * 70) / 100; drawKeeping($("#zout")); });
  $("#another").addEventListener("click", (e) => { e.preventDefault(); showLogin(true); });
  pinch($("#chart"));
}

// "Fit all": the whole tree this reader can see (every generation) in a view that covers the screen (style.css sizes it, nothing here does),
// scaled so the tree's bounding box fills the body of it, minus the header, on whichever axis binds, and centred both ways. Pan, pinch,
// wheel and the Fit button are Panzoom's (panzoom.js, vendored); the layout is chart.js's. A tap on a box closes it and opens that person;
// Close and Escape are the other ways out. The page behind is locked while it is open and put back where it was.
let fit = null; // while open: the element, the pan element (the chart's container) in the body, the person, the page's scroll, the button, the abort controller, the Panzoom, the tree's box, the size it was fitted to
function openFit(btn) {
  if (fit || !current || !window.Panzoom) return;
  const el = document.createElement("div");
  el.id = "fitview"; el.className = "fitview"; el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", "Whole family tree");
  el.innerHTML = '<div class="fithead"><strong>Whole tree</strong><span class="hint">Pinch to zoom, drag to move, tap anyone to see who they are</span>' +
    '<span class="grow"></span><button type="button" id="fitfit">Fit</button><button type="button" id="fitclose">Close</button></div>' +
    '<div class="fitbody" id="fitbody"><div class="fitpan" id="fitchart" aria-label="Family chart, whole tree"></div></div>';
  document.body.appendChild(el); // a child of <body>: nothing between it and the viewport to bend position: fixed
  const y = window.scrollY;
  document.body.style.top = -y + "px"; // body is position: fixed while open (style.css): the page stays exactly where it was, and iOS cannot scroll it
  document.documentElement.classList.add("fit-open");
  const ac = new AbortController(), chart = $("#fitchart");
  fit = { el, body: $("#fitbody"), chart, id: current, y, btn, ac, pz: null, w: 1, h: 1, bx: 0, by: 0, size: "" };
  chart.onPick = pickFit;
  let at = [0, 0];
  fit.body.addEventListener("pointerdown", (e) => { at = [e.clientX, e.clientY]; }, true);
  fit.body.addEventListener("click", (e) => { if (!e.target.closest(".box, .fitcard") && Math.hypot(e.clientX - at[0], e.clientY - at[1]) < 10) pickFit(""); }); // a tap beside the tree puts the card away, a drag leaves it
  $("#fitclose").addEventListener("click", closeFit);
  $("#fitfit").addEventListener("click", () => placeFit(true));
  const sig = { signal: ac.signal };
  document.addEventListener("gesturestart", (e) => e.preventDefault(), sig); // Safari's own page zoom stays out of the view: the pinch is Panzoom's
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); closeFit(); } }, sig);
  // turning the device, a toolbar changing the height, the visual viewport changing: fit again to the new size. The CSS has already resized the
  // overlay by itself; this only fits the tree to it. Debounced, and the observer catches a size change none of the events announced.
  let t;
  const refit = () => { clearTimeout(t); t = setTimeout(() => { if (fit && fit.size !== sizeOf(fit.body)) drawFit(); }, 120); }; // the layout depends on the screen's shape: laid out again, then fitted
  window.addEventListener("resize", refit, sig);
  window.addEventListener("orientationchange", refit, sig);
  if (window.visualViewport) visualViewport.addEventListener("resize", refit, sig);
  if (window.ResizeObserver) { fit.ro = new ResizeObserver(refit); fit.ro.observe(el); }
  fit.body.addEventListener("wheel", (e) => { if (fit.pz) fit.pz.zoomWithWheel(e, { step: 0.3 }); }, { passive: false, signal: ac.signal });
  drawFit();
  $("#fitclose").focus({ preventScroll: true });
}
// a tap on a box shows who it is in a card over the tree, which stays as it is; only the card's button leaves for the person's page
function pickFit(href) {
  if (!fit) return;
  const id = href.replace("#p=", ""), c = state.idx[id], old = fit.el.querySelector(".fitcard");
  if (old) old.remove();
  for (const b of fit.chart.querySelectorAll(".box.picked")) b.classList.remove("picked");
  if (!c) return;
  for (const b of fit.chart.querySelectorAll('.box[href="#p=' + id + '"]')) b.classList.add("picked");
  const el = document.createElement("div"), home = homeId(), tie = id === home ? "" : kinSentence(home, id, true) || "";
  el.className = "fitcard"; el.setAttribute("role", "status");
  el.innerHTML = "<div><strong>" + esc(c.n) + '</strong><span class="d">' + esc([c.d, c.pl].filter(Boolean).join(" · ")) + "</span>" + (tie ? '<span class="d">' + esc(tie) + "</span>" : "") +
    '</div><button type="button">Open page</button>';
  el.querySelector("button").addEventListener("click", () => { closeFit(); location.hash = "#p=" + id; });
  fit.body.appendChild(el);
}
const sizeOf = (el) => el.clientWidth + "x" + el.clientHeight;
// the scale and translation that put the tree's box in the middle of the body, filling it on the axis that binds (a small tree grows, to 1.25x at most);
// Panzoom's origin is the middle of its element, so the translation is the shift of the two middles, in scaled-back units
function fitTarget() {
  const W = fit.body.clientWidth, H = fit.body.clientHeight;
  const s = Math.min(1.25, (W - 8) / fit.w, (H - 8) / fit.h);
  return { s, x: (W - fit.w) / 2 / s, y: (H - fit.h) / 2 / s };
}
function placeFit(animate) {
  const { s, x, y } = fitTarget();
  fit.size = sizeOf(fit.body);
  fit.pz.setOptions({ minScale: s, maxScale: Math.max(4, s) }); // no zooming out past the fit: a smaller tree only leaves more empty screen
  fit.pz.zoom(s, { animate: !!animate, force: true });
  fit.pz.pan(x, y, { animate: !!animate, force: true });
}
function drawFit() {
  const c = fit.chart;
  c.style.width = "1px"; c.style.height = "1px"; // the engine makes the stage as wide as the tree when its container is narrower than that
  // the tree is laid out for the screen it is shown on (chart.js compactFit): the box width that makes it biggest
  window.FamilyChart.draw(c, state.idx, fit.id, { up: 40, sibs: true, compact: { w: fit.body.clientWidth, h: fit.body.clientHeight }, anc: ancestorSet(fit.id), ancLabel: ancLabel() });
  const stage = c.querySelector(".stage");
  // the tree is the boxes' bounding box (the stage itself has blank room round a narrow tree), a little padded for the arrows
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of stage.querySelectorAll(".box:not(.measure)")) {
    if (b._cx === undefined || b.style.pointerEvents === "none") continue; // not one on its way out after the last draw
    const y = b._cy - c._top;
    x0 = Math.min(x0, b._cx); y0 = Math.min(y0, y); x1 = Math.max(x1, b._cx + b.offsetWidth); y1 = Math.max(y1, y + b.offsetHeight);
  }
  if (x0 > x1) { x0 = y0 = 0; x1 = y1 = 100; }
  const pad = 10;
  fit.bx = x0 - pad; fit.by = y0 - pad; fit.w = x1 - x0 + 2 * pad; fit.h = y1 - y0 + 2 * pad;
  // the pan element is exactly the tree's box, its top left corner the box's
  c.style.width = fit.w + "px"; c.style.height = fit.h + "px";
  stage.style.left = -fit.bx + "px"; stage.style.top = -fit.by + "px"; stage.style.width = "0px"; stage.style.height = "0px";
  if (!fit.pz) {
    const { s, x, y } = fitTarget();
    fit.size = sizeOf(fit.body);
    fit.pz = Panzoom(c, { startScale: s, startX: x, startY: y, minScale: s, maxScale: Math.max(4, s), pinchAndPan: false, canvas: true, cursor: "grab", step: 0.3 }); // canvas: the whole body takes the drag, not just the strip the tree fills
    // Pinch is done here, not by Panzoom. Its pinch adds the fingers' spread to the scale (scale = start + moved * step / 80), so from a tree
    // fitted at 0.05 it took many pinches to read a name, and with pinchAndPan it overwrites the pan that keeps the point between the fingers
    // still (it zooms about the middle of the tree, far off screen on a big one). So pinchAndPan is off, and while two fingers are down this
    // runs after Panzoom's own move handler and sets what it wants: the scale is the start scale times the spread now / then, and the tree
    // point that was under the middle of the fingers stays under it as it moves (as in Photos and Maps).
    // Panzoom draws screen = C + scale * (point + pan) round the element's middle C, so pan = (M - C) / scale - (M0 - C) / scale0 + pan0.
    // the tree is kept on screen: a drag or a zoom that leaves less than a corner of it in view is
    // brought back, so the person is never lost off the edge of a big empty body
    c.addEventListener("panzoomend", () => {
      if (!fit || fit.pz.getScale() === 0) return;
      const r = c.getBoundingClientRect(), b = fit.body.getBoundingClientRect(), m = 80;
      const dx = r.right < b.left + m ? b.left + m - r.right : r.left > b.right - m ? b.right - m - r.left : 0;
      const dy = r.bottom < b.top + m ? b.top + m - r.bottom : r.top > b.bottom - m ? b.bottom - m - r.top : 0;
      if (dx || dy) { const p0 = fit.pz.getPan(), s = fit.pz.getScale(); fit.pz.pan(p0.x + dx / s, p0.y + dy / s, { animate: true, force: true }); }
    });
    const down = new Map();
    let g = null;
    const two = () => { const [[ax, ay], [bx, by]] = [...down.values()]; return { x: (ax + bx) / 2, y: (ay + by) / 2, d: Math.hypot(ax - bx, ay - by) }; };
    fit.body.addEventListener("pointerdown", (e) => { // capture: before Panzoom reads the same fingers
      down.set(e.pointerId, [e.clientX, e.clientY]);
      g = null;
      if (down.size !== 2) return;
      const m = two(), pz = fit.pz, s0 = pz.getScale(), p0 = pz.getPan(), r = fit.chart.getBoundingClientRect();
      if (m.d > 20) g = { m, s0, p0, cx: r.left + r.width / 2 - s0 * p0.x, cy: r.top + r.height / 2 - s0 * p0.y };
    }, { capture: true, signal: fit.ac.signal });
    document.addEventListener("pointermove", (e) => {
      if (!down.has(e.pointerId)) return;
      down.set(e.pointerId, [e.clientX, e.clientY]);
      if (!g || down.size !== 2) return;
      const m = two(), pz = fit.pz;
      pz.zoom(g.s0 * m.d / g.m.d, { animate: false, force: true });
      const s = pz.getScale();
      pz.pan((m.x - g.cx) / s - (g.m.x - g.cx) / g.s0 + g.p0.x, (m.y - g.cy) / s - (g.m.y - g.cy) / g.s0 + g.p0.y, { animate: false, force: true });
    }, { passive: true, signal: fit.ac.signal });
    for (const t of ["pointerup", "pointercancel"]) document.addEventListener(t, (e) => { down.delete(e.pointerId); g = null; }, { capture: true, signal: fit.ac.signal });
  } else placeFit(false);
}
function closeFit() {
  if (!fit) return;
  const f = fit;
  fit = null;
  f.ac.abort();
  if (f.ro) f.ro.disconnect();
  if (f.pz) f.pz.destroy();
  f.el.remove();
  document.documentElement.classList.remove("fit-open");
  document.body.style.top = "";
  window.scrollTo({ top: f.y, left: 0, behavior: "instant" }); // the page back where it was
  if (current) drawChart([]); // the chart engine drew into the view: the inline chart is drawn again, where it was
  if (f.btn && f.btn.isConnected) f.btn.focus({ preventScroll: true });
}

// Pinch on the zoomed-out inline chart ("Zoom out"; the Fit all view is Panzoom's) rescales the tree itself, keeping the point of the tree that
// was between the fingers under the fingers as they move (so a two-finger drag pans too, both ways: sideways through
// the chart's scroll, up and down through the page's): the page's own pinch-zoom does not reach inside the chart's
// scroll box on iPad. On release the chart stays at that scale (down to 0.15, or lower when the pinch began lower, up to 2x), the same state the Zoom out button sets.
// Moves and releases are read on the whole document: a finger that started just outside the chart still steers it,
// and its moves are the ones iOS would otherwise turn into a page zoom. The zoomed chart also carries
// touch-action: pan-x pan-y (class "zoomed"), so Safari never starts its own pinch inside it.
function pinch(el) {
  let g = null;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  const mid = (t) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2];
  const wide = () => state.zoom !== 1;
  el.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 2 || !wide()) return;
    const stage = el.querySelector(".stage");
    if (!stage) return;
    const r = el.getBoundingClientRect(), [x, y] = mid(e.touches);
    const z0 = parseFloat(stage.style.zoom) || 1;
    // the tree point under the fingers, in unscaled stage px: x through the chart's scroll, y from the chart's top
    // the floor is the scale the whole tree fits the screen at (state.zfloor)
    g = { stage, d0: dist(e.touches) || 1, z0, z: z0, lo: Math.min(state.zfloor, z0), cx: (el.scrollLeft + x - r.left) / z0, cy: (el.scrollTop + y - r.top) / z0, pts: null, raf: 0 };
  }, { passive: true });
  // a zoom change relays out the whole tree, and iOS sends several touchmoves per frame: keep only the latest finger
  // positions and apply them once per animation frame, or the tree lags further behind the fingers the bigger it is
  const apply = () => {
    if (!g) return;
    g.raf = 0;
    const t = g.pts;
    g.z = Math.max(g.lo, Math.min(2, g.z0 * t.d / g.d0));
    g.stage.style.zoom = g.z;
    chartHeight(el, g.stage, g.z);
    const r = el.getBoundingClientRect();
    el.scrollLeft = g.cx * g.z - (t.x - r.left); // the tree point that was under the fingers stays under them, by the chart's own scroll
    el.scrollTop = g.cy * g.z - (t.y - r.top);
  };
  document.addEventListener("touchmove", (e) => {
    if (!g || e.touches.length !== 2) return;
    if (e.cancelable) e.preventDefault();
    const [x, y] = mid(e.touches);
    g.pts = { d: dist(e.touches), x, y };
    if (!g.raf) g.raf = requestAnimationFrame(apply);
  }, { passive: false });
  const end = (e) => {
    if (!g || e.touches.length >= 2) return;
    if (g.raf) { cancelAnimationFrame(g.raf); apply(); } // the last finger positions still land before the scale is kept
    state.zoom = g.z === 1 ? 0.999 : g.z; g = null; // exactly 1 would mean "normal view" and redraw fewer generations
    $("#fit").textContent = "Back to normal";
    $("#zout").disabled = state.zoom <= state.zfloor + 0.005;
  };
  document.addEventListener("touchend", end, { passive: true });
  document.addEventListener("touchcancel", end, { passive: true });
  document.addEventListener("gesturestart", (e) => { if (g || (wide() && el.contains(e.target))) e.preventDefault(); });
}

let current = null;
let drawnId = null; // the person the chart was last drawn around
let lastSize = [0, 0]; // the chart's width and breakpoint at the last draw
const sizeNow = () => { const c = document.getElementById("chart"); return [c ? c.clientWidth : 0, window.matchMedia("(max-width: 600px)").matches ? 1 : 0]; };
// the most generations above the person in focus that exist (a faint "a relative" box counts, nothing is drawn above it), at most 6
function maxUp() {
  const seen = new Set();
  const d = (x, n = 0) => {
    const c = x && x !== "?" && state.idx[x];
    if (!c || n >= 6 || seen.has(x)) return 0;
    seen.add(x);
    const ps = Kin.household(state.idx, x).map((y) => y[0]);
    const r = ps.length ? 1 + Math.max(...ps.map((y) => d(y, n + 1))) : 0;
    seen.delete(x);
    return r;
  };
  return Math.max(1, Math.min(6, d(current, 0)));
}
// The home person's direct ancestors, worked out from this reader's own index (father/mother links), so nothing
// outside their set is ever needed. Null only on the home person's own page; on an ancestor's page the marks show
// which of their children and relatives lead home.
const ancLabel = () => (state.master ? "Direct ancestor" : "Your direct ancestor");
function ancestorSet(id) {
  const home = homeId();
  if (!home || !state.idx[home] || id === home) return null;
  const seen = new Set(), todo = [home];
  while (todo.length) {
    const c = state.idx[todo.pop()];
    if (!c) continue;
    for (const p of [c.fa, c.mo]) if (p && p !== "?" && state.idx[p] && !seen.has(p)) { seen.add(p); todo.push(p); }
  }
  return seen.size ? seen : null;
}
// Shortest chain of family links (parents first, then spouses, then children) from the home person to `id`.
function pathFromHome(id) {
  const home = homeId(), I = state.idx;
  if (!home || !I[home] || !I[id] || home === id) return null;
  const prev = new Map([[home, null]]), q = [home];
  while (q.length && !prev.has(id)) {
    const x = q.shift(), c = I[x];
    const nb = [c.fa, c.mo, ...(c.op || []).map((o) => o[0]), ...c.fams.map((f) => f[0]), ...c.fams.flatMap((f) => f[1])];
    for (const y of nb) if (y && y !== "?" && I[y] && !prev.has(y)) { prev.set(y, x); q.push(y); }
  }
  if (!prev.has(id)) return null;
  const out = [];
  for (let x = id; x; x = prev.get(x)) out.unshift(x);
  return out;
}
let pathOpen = null; // the person whose collapsed path the reader expanded
function drawPath(id) {
  // the route of the tie the label names ("Your 2x great-uncle" goes up to the shared ancestor and down, never
  // through a marriage that happens to be as short); the plain shortest chain only when no named tie is found
  const k = homeId() && homeId() !== id ? kin(homeId(), id) : null;
  const el = $("#path"), p = k ? k.path : pathFromHome(id);
  if (!el) return;
  el.hidden = !p;
  if (!p) { el.innerHTML = ""; return; }
  // who this person is to the reader (the master's home person, or the person the share link was made for); the
  // path below it still shows the chain of links, and "Your relative" stands in when no plain term fits
  const rel = kinSentence(homeId(), id, true) || "Your relative";
  el.setAttribute("aria-label", rel);
  const link = (x, i) => i === p.length - 1 ? "<b>" + esc(first(state.idx[x].n)) + "</b>"
    : '<a href="#p=' + x + '" title="' + esc(state.idx[x].n) + '">' + esc(first(state.idx[x].n)) + "</a>";
  // each step's arrow says which way it moves in the tree: up to a parent, down to a child, across to a spouse
  const I = state.idx, step = (a, b) => (I[a].fa === b || I[a].mo === b || Kin.linkKind(I, a, b)) ? ["↑", "up to a parent"]
    : I[a].fams.some((f) => f[1].includes(b)) || Kin.linkKind(I, b, a) ? ["↓", "down to a child"]
    : ["↔", "across to a " + ({ [Kin.PARTNER]: "partner", [Kin.FORMER]: "former spouse" }[Kin.type(I, a, b)] || "spouse")];
  const sep = (i) => { const [g, t] = step(p[i], p[i + 1]); return ' <span class="dir" title="' + t + '" aria-label="' + t + '">' + g + "</span> "; };
  // a long way home shows every step that fits on one line; when it doesn't fit, the two ends and a tap-to-open "…" for the hidden middle
  const build = (head, tail) => {
    let html = "";
    for (let i = 0; i < p.length; i++) {
      if (head + tail < p.length && i === head) { html += '<button type="button" class="more" title="Show the whole way">…</button>' + sep(p.length - tail - 1); i = p.length - tail - 1; continue; }
      html += link(p[i], i) + (i < p.length - 1 ? sep(i) : "");
    }
    return '<span class="pl">' + esc(rel) + ':</span> ' + html;
  };
  el.innerHTML = build(p.length, 0);
  if (p.length > 6 && pathOpen !== id) {
    const line = parseFloat(getComputedStyle(el).lineHeight) || 24, fits = (rows) => el.scrollHeight <= line * (rows + 0.5);
    // drop middle steps one at a time (alternating sides) until it fits in `rows` lines; never fewer than two at each end
    const shrink = (rows) => {
      let head = p.length - Math.floor(p.length / 2), tail = Math.floor(p.length / 2);
      el.innerHTML = build(p.length, 0);
      while (!fits(rows) && head + tail > 4) {
        if (head > tail) head--; else tail--;
        el.innerHTML = build(Math.max(2, head), Math.max(2, tail));
      }
    };
    // one line when the shortest form fits; on a narrow screen where it wraps anyway, fill both lines with names
    shrink(1);
    if (!fits(1)) shrink(2);
  }
  const b = el.querySelector("button.more");
  if (b) b.addEventListener("click", () => { pathOpen = id; drawPath(id); });
}
// The zoomed-out chart is as tall as its tree at this scale, but never taller than state.zcap (about three quarters of the screen, so the buttons
// below stay in sight): a taller tree scrolls inside it, up and down as well as sideways.
function chartHeight(chartEl, stage, z) {
  // worked out, not read back: the chart's height eases (style.css), so what it measures part way is not what it is going to be
  let h = Math.ceil(parseFloat(stage.style.height) * z) + 4;
  if (chartEl.scrollWidth > chartEl.clientWidth + 1) h += chartEl.offsetHeight - chartEl.clientHeight; // the scrollbar along the bottom
  chartEl.style.height = Math.min(h, state.zcap) + "px";
}
// seen: where the boxes were before the page changed (FamilyChart.seen), which they glide from
function drawChart(seen = FamilyChart.seen()) {
  const id = current;
  if (fit) { if (fit.id === id) return drawFit(); closeFit(); seen = []; } // the Fit all view shows this person's tree again, or goes away
  drawPath(id);
  // every brother and sister is always drawn: collapsing them on some people and not others read as missing siblings
  state.up = Math.max(1, Math.min(state.up, maxUp()));
  // the chart lays itself out and centres the person in unscaled px, so the old scale comes off first (the stage is
  // reused between draws; left on, it clamped the centring scroll to the shrunken width). Remember what was in view.
  const chartEl = $("#chart"), old = chartEl.querySelector(".stage");
  const oldZ = old ? parseFloat(old.style.zoom) || 1 : 1;
  const oldCenter = [(chartEl.scrollLeft + chartEl.clientWidth / 2) / oldZ, (chartEl.scrollTop + chartEl.clientHeight / 2) / oldZ];
  // the old centre is in the old layout's px: it only carries over when the layout about to be drawn is that one (the zoomed-out tree of
  // the same person on the same screen); from the normal view, or after a turn of the screen (another box width), the person is found again
  const wasZoomed = chartEl.classList.contains("zoomed");
  const wasLayout = wasZoomed && id === drawnId && chartEl._cp ? chartEl._cp.L : null;
  if (old) old.style.zoom = "";
  const zoomed = state.zoom !== 1;
  // the zoomed-out tree is laid out for the room it has: the chart's width, and the part of the screen's height it may take
  state.zcap = Math.max(320, Math.round(Math.min(window.innerHeight * 0.78, window.innerHeight - 230))); // the buttons under the chart and the header over it stay on the same screen
  window.FamilyChart.draw(chartEl, state.idx, id, { up: zoomed ? 40 : state.up, sibs: true, compact: zoomed ? { w: chartEl.clientWidth, h: state.zcap } : null, anc: ancestorSet(id), ancLabel: ancLabel() });
  drawnId = id;
  // "Zoom out" (or a pinch): the whole tree this reader can see, every generation, at the kept scale (each box still links to its person)
  const stage = chartEl.querySelector(".stage");
  chartEl.classList.toggle("zoomed", zoomed);
  if (zoomed) {
    const L = chartEl._cp.L, cw = chartEl.clientWidth;
    // never smaller than the scale the whole tree fits at (nor a step too small to be worth taking), and not bigger than 0.7 when it fits already
    state.zfloor = Math.min(0.7, L.fit);
    if (L.plain) state.zoom = state.zfloor = Math.min(0.999, L.fit); // a small tree is all there at once: one step (1 means the normal view)
    else if (!wasZoomed && state.zoom === 0.7) {
      // the first step out of the normal view: far enough that the person's parents and grandparents are on screen with them (the window is only so tall)
      const near = L.items.filter((i) => i.col >= 0 && i.col <= 2);
      state.zoom = Math.min(0.7, state.zcap / (Math.max(...near.map((i) => i.y + i.h)) - Math.min(...near.map((i) => i.y)) + 40));
    }
    state.zoom = Math.max(state.zoom, state.zfloor);
    const z = state.zoom;
    stage.style.zoom = z;
    chartHeight(chartEl, stage, z);
    const f = stage.querySelector(".box.focus:not(.measure)");
    if (wasLayout === L) { // the same layout (a zoom step): the middle of the view stays where it was
      chartEl.scrollLeft = oldCenter[0] * z - cw / 2;
      chartEl.scrollTop = oldCenter[1] * z - chartEl.clientHeight / 2;
    } else if (f) { // a new person, a new screen: the person at the left, a third of the way across, in the middle of the height
      chartEl.scrollLeft = (f._cx + f.offsetWidth / 2) * z - cw / 3;
      chartEl.scrollTop = (f._cy - chartEl._top + f.offsetHeight / 2) * z - chartEl.clientHeight / 2;
    }
  } else { stage.style.zoom = ""; state.zfloor = 0.2; }
  FamilyChart.glide(seen);
  $("#fit").textContent = state.zoom !== 1 ? "Back to normal" : "Fit all";
  $("#zout").disabled = state.zoom <= state.zfloor + 0.005;
  lastSize = sizeNow();
  const wide = state.zoom !== 1;
  // the whole tree is on the page already: there is nothing to zoom out to
  const all = !wide && maxUp() < 6 && state.up >= maxUp() && chartEl.scrollWidth <= chartEl.clientWidth + 1;
  $("#fit").disabled = all; if (all) $("#zout").disabled = true;
  $("#more").disabled = wide || state.up >= maxUp(); $("#fewer").disabled = wide || state.up <= 1;
}

function fillRelatives(root) {
  const anc = ancestorSet(current);
  for (const s of root.querySelectorAll("span.rel")) {
    const c = state.idx[s.dataset.p];
    const mark = c && anc && anc.has(s.dataset.p);
    s.innerHTML = c ? '<a href="#p=' + s.dataset.p + '"' + (mark ? ' class="anc" title="' + ancLabel() + '"' : "") + ">" + esc(c.n) + '</a> <span class="d">(' + esc(c.d) + ")</span>" : "a relative";
  }
}

// A small portrait beside a person's name (the Family list, search results), only for someone whose page has a life picture of
// them alone (never a headstone): c.t is the key of a 96 px picture kept apart from the page's full-size picture. A person
// with life pictures but no portrait gets a small "photos" mark. The index holds both only for people this reader can open.
function thumbMark(c) {
  if (c.t) return '<span class="th" data-k="' + esc(c.t) + '" aria-hidden="true"></span>';
  return c.np ? '<span class="pm" title="Has photos">photos</span>' : "";
}
const thumbIO = new IntersectionObserver((es) => {
  for (const e of es) {
    if (!e.isIntersecting) continue;
    thumbIO.unobserve(e.target);
    photoURL(e.target.dataset.k).then((u) => { e.target.style.backgroundImage = "url(" + u + ")"; }).catch(() => { e.target.remove(); });
  }
}, { rootMargin: "200px" });
function lazyThumbs(root) { for (const t of root.querySelectorAll(".th[data-k]")) thumbIO.observe(t); }

// The Family list as labelled rows (Parents, Spouse, Children, Siblings), one tap target per person; it arrives from the page
// as one bulleted run-on list ("Parents: A; B", "Spouse: C, married 1900", a nested "Children: D; E", "Brothers and sisters: F").
function tidyFamily(root) {
  const h = [...root.querySelectorAll("h2")].find((x) => x.textContent === "Family"), ul = h && h.nextElementSibling;
  if (!ul || ul.tagName !== "UL") return;
  const LABEL = { "Brothers and sisters": "Siblings" }, rows = [];
  const row = (li) => {
    const own = [...li.childNodes].filter((n) => !(n.nodeType === 1 && n.tagName === "UL"));
    const text = own.map((n) => n.textContent).join(""), lab = /^([^:]+):/.exec(text);
    if (!lab) return;
    const people = [...li.querySelectorAll(":scope > span.rel")];
    const note = (/\)\s*,\s*((?:married \d+|married \d+, (?:later )?divorced(?: \d+)?|divorced(?: \d+)?))\s*$/.exec(text) || [])[1] || "";
    rows.push({ label: lab[1] === "Spouse" && /\bdivorced\b/.test(note) ? "Former spouse" : LABEL[lab[1]] || lab[1], people, none: !people.length && text.slice(lab[0].length).trim(), note });
  };
  for (const li of ul.children) { row(li); for (const sub of li.querySelectorAll(":scope > ul > li")) row(sub); }
  if (!rows.length) return;
  const box = document.createElement("div");
  box.className = "fam";
  for (const r of rows) {
    const d = document.createElement("div");
    d.className = "famrow";
    d.innerHTML = '<span class="famlab">' + esc(r.label) + "</span>";
    const list = document.createElement("div");
    list.className = "famppl";
    for (const sp of r.people) {
      const a = sp.querySelector("a"), c = state.idx[sp.dataset.p], dates = sp.querySelector(".d");
      const el = document.createElement(a ? "a" : "span");
      el.className = "fp" + (a && a.className ? " " + a.className : "");
      if (a) { el.href = a.getAttribute("href"); if (a.title) el.title = a.title; }
      el.innerHTML = (c ? thumbMark(c) : "") + '<span class="ft"><span class="fn">' + esc(a ? a.textContent : "a relative") + "</span>" +
        (dates ? ' <span class="d">' + esc(dates.textContent) + "</span>" : "") + (r.note && r.people.length === 1 ? ' <span class="d">' + esc(r.note) + "</span>" : "") + "</span>";
      list.appendChild(el);
    }
    if (r.none) list.innerHTML = '<span class="d">' + esc(r.none) + "</span>";
    d.appendChild(list);
    box.appendChild(d);
  }
  ul.replaceWith(box);
  lazyThumbs(box);
}

// photos: i/<hash>.bin = iv || AES-GCM(key, jpeg); the key is in the page of each person in the photo, nowhere else.
// Each is fetched only when it scrolls near the screen.
// A full-size picture (`big`: photos and scans, not portraits or saved copies) may be served from a repository of its own
// (site_media.py): the page's media setting names its path, "" while there is none. i/ is asked when that has no answer.
const MEDIA = (document.querySelector('meta[name="media"]') || {}).content || "";
async function fetchPicture(path) {
  if (MEDIA) { try { return await fetchBin(MEDIA + path); } catch (_) {} }
  return fetchBin(path);
}
const photoURLs = {};
async function photoURL(key, big) {
  if (!photoURLs[key]) photoURLs[key] = (async () => {
    const buf = await (big === true ? fetchPicture : fetchBin)("i/" + hex(await sha("familytree-photo:" + key), 8) + ".bin");
    const img = new Uint8Array(await decrypt(b64(key), buf.slice(0, 12), buf.slice(12)));
    const avif = img[4] === 0x66 && img[5] === 0x74 && img[6] === 0x79 && img[7] === 0x70; // "ftyp": an AVIF, else a JPEG
    return URL.createObjectURL(new Blob([img], { type: avif ? "image/avif" : "image/jpeg" }));
  })();
  return photoURLs[key];
}
function showPhotos(pageEl, list) {
  if (!list || !list.length) return;
  const fig = ([k, cap, w, h]) => '<figure><a class="ph" data-k="' + esc(k) + '" style="aspect-ratio:' + w + "/" + h + '" href="#"></a><figcaption>' + esc(cap) + "</figcaption></figure>";
  const life = list.filter((r) => !r[5]), grave = list.filter((r) => r[5]); // grave/headstone photos are their own category
  const box = document.createElement("section");
  box.className = "gallery";
  // each group's pictures sit in a "figs" wrapper (no box of its own on a desktop; on a phone it is the swipe strip)
  box.innerHTML = (life.length ? "<h2>Photos (" + life.length + ')</h2><div class="figs">' + life.map(fig).join("") + "</div>" : "") +
    (grave.length ? '<h2 class="grave">Grave photos (' + grave.length + ')</h2><div class="figs grave">' + grave.map(fig).join("") + "</div>" : "");
  // after the life story (the first heading below the opening text that is not the story), before the rest
  const heads = [...pageEl.querySelectorAll("h2")], at = heads.find((x) => x.textContent === "Family") || heads.find((x) => x.textContent === "Sources");
  if (at) at.parentNode.insertBefore(box, at); else pageEl.appendChild(box);
  if (life.length && life[0][4]) { // a life picture of just this person: the portrait beside the name
    const a = document.createElement("a");
    a.className = "ph portrait"; a.dataset.k = life[0][0]; a.style.aspectRatio = life[0][2] + "/" + life[0][3]; a.href = "#";
    a.title = life[0][1];
    const h1 = pageEl.querySelector("h1");
    if (h1) h1.parentNode.insertBefore(a, h1); else pageEl.insertBefore(a, pageEl.firstChild);
  }
  const io = new IntersectionObserver((es) => {
    for (const e of es) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      photoURL(e.target.dataset.k, true).then((u) => { e.target.style.backgroundImage = "url(" + u + ")"; e.target.href = u; e.target.target = "_blank"; })
        .catch(() => { e.target.textContent = "(photo unavailable)"; });
    }
  }, { rootMargin: "300px" });
  for (const a of pageEl.querySelectorAll("a.ph")) { io.observe(a); a.addEventListener("click", (ev) => { if (a.getAttribute("href") === "#") ev.preventDefault(); }); }
}

// Record scans (page.rc = [key, caption, w, h, source number or 0]): shown inside the numbered source they back
// (li > span#src-N), else under a "Records" heading before the sources. Same image files and decryption as photos;
// tapping one opens it full size in a new tab.
function showRecords(pageEl, list) {
  if (!list || !list.length) return;
  const fig = ([k, cap, w, h]) => '<figure><a class="ph" data-k="' + esc(k) + '" style="aspect-ratio:' + w + "/" + h + '" href="#" title="Open full size"></a><figcaption>' + esc(cap) + "</figcaption></figure>";
  const loose = [];
  for (const e of list) {
    const li = e[4] && pageEl.querySelector("#src-" + e[4]) && pageEl.querySelector("#src-" + e[4]).parentNode;
    if (!li) { loose.push(e); continue; }
    let box = li.querySelector(":scope > .gallery.recs");
    if (!box) { box = document.createElement("div"); box.className = "gallery recs"; li.appendChild(box); }
    box.insertAdjacentHTML("beforeend", fig(e));
  }
  if (loose.length) {
    const box = document.createElement("section");
    box.className = "gallery recs";
    box.innerHTML = "<h2>Records</h2>" + loose.map(fig).join("");
    const at = [...pageEl.querySelectorAll("h2")].find((x) => x.textContent === "Sources");
    if (at) at.parentNode.insertBefore(box, at); else pageEl.appendChild(box);
  }
  const io = new IntersectionObserver((es) => {
    for (const e of es) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      photoURL(e.target.dataset.k, true).then((u) => { e.target.style.backgroundImage = "url(" + u + ")"; e.target.href = u; e.target.target = "_blank"; })
        .catch(() => { e.target.textContent = "(scan unavailable)"; });
    }
  }, { rootMargin: "300px" });
  for (const a of pageEl.querySelectorAll(".recs a.ph")) { io.observe(a); a.addEventListener("click", (ev) => { if (a.getAttribute("href") === "#") ev.preventDefault(); }); }
}

// Saved copies (page.pt = [[key, source number]]): the archived page text of a source, one sealed file per source in i/, fetched
// and decrypted only when the "saved copy" toggle under that numbered source is opened. Text only, set with textContent.
function showSavedCopies(pageEl, list) {
  for (const [k, n] of list || []) {
    const mark = pageEl.querySelector(typeof n === "string" ? "#sc-" + n.slice(1) : "#src-" + n), li = mark && mark.parentNode;
    if (!li || [...li.querySelectorAll(":scope > details.saved")].some((x) => x.dataset.k === k)) continue;
    const d = document.createElement("details");
    d.className = "saved";
    d.dataset.k = k;
    const more = li.querySelectorAll(":scope > details.saved").length;  // a merged duplicate's copy is another toggle on the same entry
    d.innerHTML = "<summary>saved copy" + (more ? " " + (more + 1) : "") + "</summary>";
    let loaded = false;
    d.addEventListener("toggle", async () => {
      if (!d.open || loaded) return;
      loaded = true;
      const body = document.createElement("div");
      body.className = "note";
      body.textContent = "Opening the saved copy…";
      d.appendChild(body);
      try {
        const buf = await fetchBin("i/" + hex(await sha("familytree-photo:" + k), 8) + ".bin");
        const r = await gunzipJSON(await decrypt(b64(k), buf.slice(0, 12), buf.slice(12)));
        body.remove();
        for (const [url, fetched, title, wayback, text, cut] of r.p) {
          const wrap = document.createElement("div");
          const head = document.createElement("p");
          head.className = "note";
          head.textContent = (title ? title + ". " : "") + (fetched ? "Saved " + fetched + ". " : "") + (url ? "From " + url : "");
          const pre = document.createElement("pre");
          pre.className = "savedtext";
          pre.textContent = text + (cut ? "\n[" + cut + " more characters not kept]" : "");
          wrap.append(head, pre);
          d.appendChild(wrap);
        }
      } catch (_) { body.textContent = "(saved copy unavailable)"; d.appendChild(body); loaded = false; }
    });
    li.appendChild(d);
  }
}

// The reading order of a person's page. The story and the photos come first (side by side on a wide screen); the
// evidence and the sources, the longest parts by far, are folded and stay one tap away. A reader who opens one keeps it
// open on every page (remembered on this device). A citation number opens the fold it points into.
const FOLDS = "familytree.folds";
const foldsOpen = () => { try { return JSON.parse(localStorage.getItem(FOLDS)) || {}; } catch (_) { return {}; } };
function arrange(pageEl) {
  const kids = () => [...pageEl.children];
  const isH = (e, t) => e.tagName === "H2" && e.textContent === t;
  const fold = (name, head, key, upto) => {
    const at = kids().find((e) => isH(e, name));
    if (!at) return;
    const d = document.createElement("details");
    d.className = "fold"; d.dataset.name = key; d.open = !!foldsOpen()[key];
    const s = document.createElement("summary");
    s.innerHTML = "<h2>" + esc(head) + "</h2>";
    d.appendChild(s);
    at.before(d);
    let x = at.nextElementSibling;
    at.remove();
    while (x && !upto(x)) { const next = x.nextElementSibling; d.appendChild(x); x = next; }
    d.addEventListener("toggle", () => {
      const o = foldsOpen();
      if (!!o[key] === d.open) return;
      o[key] = d.open;
      try { localStorage.setItem(FOLDS, JSON.stringify(o)); } catch (_) { /* not remembered */ }
    });
  };
  const n = pageEl.querySelectorAll('[id^="src-"]').length;
  fold("Evidence by question", "Evidence by question", "evidence", (e) => isH(e, "Sources") || e.tagName === "SECTION");
  fold("Sources", "Sources (" + n + ")", "sources", (e) => e.tagName === "H2" || e.tagName === "SECTION");
  // story | photos, then the rest of the reading part under the story
  const photos = pageEl.querySelector(":scope > section.gallery:not(.recs)"), start = kids().find((e) => e.tagName === "H2");
  if (photos && start && start.compareDocumentPosition(photos) & Node.DOCUMENT_POSITION_FOLLOWING) {
    const cols = document.createElement("div"), a = document.createElement("div"), b = document.createElement("div");
    cols.className = "cols"; a.className = "story"; b.className = "rest";
    start.before(cols);
    let x = cols.nextElementSibling, into = a;
    while (x && !x.matches("details.fold, section.recs")) {
      const next = x.nextElementSibling;
      if (x === photos) into = b; else into.appendChild(x);
      x = next;
    }
    cols.append(a, photos, b);
  }
  const jumps = [...pageEl.querySelectorAll("h2")].map((h) => [h, h.textContent]).filter(([, t]) => JUMPS[t.replace(/ \(\d+\)$/, "")]);
  const top = pageEl.querySelector("h1 ~ p");
  if (jumps.length < 3 || !top) return;
  const nav = document.createElement("nav");
  nav.className = "jumps"; nav.setAttribute("aria-label", "On this page");
  for (const [h, t] of jumps) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = JUMPS[t.replace(/ \(\d+\)$/, "")] + (/ \(\d+\)$/.exec(t) || [""])[0];
    b.addEventListener("click", () => { const d = h.closest("details.fold"); if (d) d.open = true; h.scrollIntoView({ behavior: "smooth" }); });
    nav.appendChild(b);
  }
  top.after(nav);
}
const JUMPS = { "Their life": "Life story", Photos: "Photos", Family: "Family", "Family stories": "Family stories",
  "Evidence by question": "Evidence", Sources: "Sources" };

// A saved password but no index yet (a refresh in flight, or a fetch that failed mid-publish): say so, try again
// once after a moment, and ask for the password only if it still opens nothing.
let waiting = false;
async function waitForKeys() {
  $("#login").hidden = true; $("#view").hidden = true; $("#opening").hidden = false;
  if (waiting) return;
  waiting = true;
  try {
    for (let n = 0; n < 2 && !Object.keys(state.idx).length; n++) {
      if (n) await new Promise((r) => setTimeout(r, 1500));
      await refreshIndex().catch(() => {});
    }
  } finally { waiting = false; }
  if (Object.keys(state.idx).length) return render();
  showLogin(false);
}

async function render(seen = FamilyChart.seen()) {
  if (!Object.keys(state.idx).length) return saved().length ? waitForKeys() : showLogin(false);
  $("#opening").hidden = true; $("#login").hidden = true; $("#view").hidden = false; $("#bar").hidden = false;
  ChartsMenu.mount($("#charts"), () => Object.assign(state, { homeNow: homeId() })); // the Charts menu in the header (charts-menu.js), built once
  $("#lock").hidden = !state.master; // only the master password is worth forgetting; a share link unlocks again anyway
  const h = location.hash.slice(1);
  if (h === "az") return renderAZ();
  if (h === "changelog") return renderLog();
  if (h === "viz=minard") { current = null; return Minard.show(state); } // minard.js
  if (h === "viz=decades") { current = null; return Decades.show(state); } // decades.js
  if (h === "viz=migration" || h.startsWith("viz=migration&")) { current = null; return MigrationMap.show(state); } // migration.js
  if (h === "viz=lifespans") { current = null; return Lifespans.show(state); } // lifespans.js
  if (h === "viz=fan") return renderFan();
  if (h === "viz=timeline") return renderTimeline();
  if (h === "viz=slope") return renderSlope();
  if (h === "viz=surnames") { history.replaceState(null, "", "#viz=origins"); return renderSurnameRiver(); } // the first name of this view
  if (h === "viz=origins") return renderSurnameRiver();
  if (h === "viz=dna") { current = null; return Dna.show($("#view"), state.dna, state.idx); } // dna.js; only an index that holds the tester's card and a family line the test speaks to has it
  if (h === "viz=names") { current = null; return Names.show($("#view"), state.idx, homeId()); } // names.js
  if (h === "viz=lifelines" || h.startsWith("viz=lifelines&")) { current = null; return Lifelines.show($("#view"), state.idx, homeId()); } // lifelines.js
  if (h === "viz=families") { current = null; return Families.show($("#view"), state.idx, state.fs); } // families.js
  if (h === "viz=known") { current = null; return Known.show($("#view"), state.idx, homeId()); } // known.js
  if (h === "viz=globe") { current = null; document.title = "Globe - Family tree"; window.scrollTo(0, 0); return Globe.render($("#view"), { idx: state.idx, geo: state.globe, home: homeId(), who: state.master ? first(state.idx[homeId()].n) : "you", esc, kin: (id) => kinSentence(homeId(), id, true) }); }
  if (h === "viz=faces") { current = null; return Faces.show($("#view"), { idx: state.idx, home: homeId(), photo: photoURL, go: (id) => { location.hash = "p=" + id; }, kin: (id) => (kinSentence(homeId(), id, true) || "").replace(/^Your /, "") }); } // faces.js
  if (h === "viz=families-size") { current = null; return FamilySize.show($("#view"), state); } // family-size.js
  if (h === "viz=progress") { current = null; return Progress.show($("#view"), async () => (state.cf && state.cf.pk ? sealedFile(PROGRESS, b64(state.cf.pk)) : null)); } // progress.js
  if (h === "viz=work") { current = null; return FamilyWork.show($("#view"), state); } // work.js
  if (h === "viz=families") { current = null; return Families.show($("#view"), state.idx); } // families.js
  const want = h.startsWith("p=") ? h.slice(2) : "";
  const id = state.idx[want] ? want : homeId();
  skeleton();
  const moved = current !== id;
  current = id;
  if (moved) gaHit("/p/" + id);
  $("#intro").innerHTML = want ? "" : intro(id);
  wireShareStrip();
  const pageEl = $("#page");
  if (moved) pageEl.innerHTML = '<p class="note">Opening ' + esc(state.idx[id].n) + "…</p>"; // before the chart: a shorter page can move the scroll
  drawPath(id);
  drawChart(seen);
  document.title = state.idx[id].n + " - Family tree";
  const chartTop = $("#chart").getBoundingClientRect().top + window.scrollY - 60;
  if (moved && window.scrollY > chartTop) window.scrollTo({ top: Math.max(0, chartTop), behavior: "smooth" });
  try {
    const p = await personPage(id);
    if (current !== id) return;
    pageEl.innerHTML = shareBox(id) + p.h;
    fillRelatives(pageEl);
    tidyFamily(pageEl);
    showPhotos(pageEl, p.ph);
    showRecords(pageEl, p.rc);
    showSavedCopies(pageEl, p.pt);
    arrange(pageEl);
    const link = localStorage.getItem(HOME), rel = pageEl.querySelector("span.relto");
    if (rel && link && state.idx[link]) { const t = kinSentence(link, id); if (t !== undefined) rel.textContent = t; }
    wireShare();
    showNoteBox(pageEl, id);
  } catch (err) {
    if (current === id) pageEl.innerHTML = '<p class="note">This page could not be opened (' + esc(err.message) + ").</p>";
  }
}

// How `from` and `to` are related, with the route that relation follows, and the words for it, are in kin.js (Kin.of, Kin.sentence):
// the same wording for a married, a partner and a former couple (a couple's type is the third member of a card's families row).
function kin(from, to) { return Kin.of(state.idx, from, to); }
// how the person a share link was made for is related to `to`: "<First>'s father.", "Wife of <First>'s son.", "Your aunt's partner";
// "" for themselves; undefined when no tie is found (the page keeps its own wording)
function kinSentence(from, to, you) { return Kin.sentence(state.idx, from, to, you); }

// Timeline with history (timeline.js): the home person's ancestors as bars over bands of history
// Old country against new (slope.js): a slopegraph of birth countries before 1900 and since, from this reader's own index
function renderSlope() {
  current = null;
  document.title = "Old and new country - Family tree";
  FamilySlope.render($("#view"), { idx: state.idx, home: homeId() });
  window.scrollTo(0, 0);
}

function renderTimeline() {
  current = null;
  document.title = "Timeline - Family tree";
  FamilyTimeline.render($("#view"), { idx: state.idx, home: homeId(), page: personPage });
  window.scrollTo(0, 0);
}

function surname(n) { const w = n.split(",")[0].trim().split(/\s+/); return w[w.length - 1]; }
// The fan chart (fan.js): the home person's ancestors in rings, drawn from this reader's own index; a tap on a wedge opens that person
function renderFan() {
  current = null;
  document.title = "Fan chart - Family tree";
  document.body.style.minHeight = "";
  window.FanChart.show($("#view"), { idx: state.idx, home: homeId(), photo: photoURL, go: (id) => { location.hash = "p=" + id; } });
  window.scrollTo(0, 0);
}
function renderAZ() {
  current = null;
  document.title = "Everyone - Family tree";
  const all = Object.entries(state.idx).map(([id, c]) => [id, c, surname(c.n)])
    .sort((a, b) => fold(a[2] + " " + a[1].n).localeCompare(fold(b[2] + " " + b[1].n)));
  const groups = {};
  for (const x of all) { // a name that does not start with a letter goes under "?", never a digit heading
    const L = /^\p{L}/u.test(fold(x[2])) ? fold(x[2])[0] : "?";
    (groups[L.toUpperCase()] = groups[L.toUpperCase()] || []).push(x);
  }
  const letters = Object.keys(groups);
  $("#view").innerHTML = "<h1>Everyone (" + all.length + ")</h1><p class=\"jump\">" +
    letters.map((L) => '<a href="#az" data-l="' + L + '">' + L + "</a>").join(" ") + "</p>" +
    letters.map((L) => '<h2 id="az-' + L + '">' + L + '</h2><ul class="az">' + groups[L].map(([id, c]) =>
      '<li><a href="#p=' + id + '">' + esc(c.n) + '</a> <span class="d">' + esc(c.d) + "</span>" + Families.lifeBar(c.d) + "</li>").join("") + "</ul>").join("");
  for (const a of document.querySelectorAll(".jump a")) a.addEventListener("click", (e) => { e.preventDefault(); $("#az-" + a.dataset.l).scrollIntoView({ behavior: "smooth" }); });
  const top = document.createElement("button");
  top.id = "totop"; top.type = "button"; top.textContent = "↑ Top"; top.hidden = true;
  top.addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));
  $("#view").append(top);
  const onScroll = () => { // gone with the page: the next route replaces #view
    if (!top.isConnected) return removeEventListener("scroll", onScroll);
    top.hidden = scrollY < 1500;
  };
  addEventListener("scroll", onScroll, { passive: true });
  window.scrollTo(0, 0);
}

// Origins river (with its by-surname switch): surname-river.js draws it from this reader's own index
function renderSurnameRiver() {
  current = null;
  document.title = "Origins - Family tree";
  SurnameRiver.show($("#view"), state.idx, homeId());
  window.scrollTo(0, 0);
}

// Changelog: items come inside each reader index (the build keeps only items whose every named person that reader may see);
// a name is filled in from the index here, never stored in the item
const dayName = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const LOG_KINDS = {  // kind of changelog bullet -> [icon, legend label]
  people: ["\u{1F46A}", "new relatives"], record: ["\u{1F4DC}", "record found"], story: ["\u{1F4D6}", "life story"],
  photo: ["\u{1F4F7}", "photo"], fix: ["\u2696\uFE0F", "correction settled"], place: ["\u{1F9ED}", "place or migration"],
};
function logLine(text) {
  return esc(text).replace(/\[\[(\w+)\]\]/g, (_, id) => {
    const c = state.idx[id];
    if (!c || !c.n) return "a relative";
    const y = /\d/.test(c.d || "") ? (/^living/i.test(c.d) ? " (" + c.d.replace(/^living \(/i, "living, ").replace(/\)$/, "") + ")" : " (" + c.d + ")") : "";
    return '<a href="#p=' + id + '">' + esc(c.n) + esc(y) + "</a>";
  });
}
function renderLog() {
  current = null;
  document.title = "Changelog - Family tree";
  const days = Object.keys(state.log || {}).sort().reverse();
  $("#view").innerHTML = "<h1>Changelog</h1><p class=\"note\">What was added to the family history, day by day.</p>" +
    '<p class="log-legend">' + Object.values(LOG_KINDS).map(([i, l]) => "<span>" + i + " " + l + "</span>").join(" ") + "</p>" +
    (days.length ? days.map((d) => {
      const [y, m, dd] = d.split("-").map(Number);
      return "<h2>" + dayName(y, m, dd) + '</h2><ul class="log">' +
        [...state.log[d]].map(([t, k]) => {
          const [i, l] = LOG_KINDS[k] || LOG_KINDS.record;
          return '<li><span class="log-ic" title="' + l + '" aria-label="' + l + '">' + i + "</span>" + logLine(t) + "</li>";
        }).join("") + "</ul>";
    }).join("") : "<p>Nothing to show yet.</p>");
  window.scrollTo(0, 0);
}

// how many family links away from the home person everyone is (parents, spouses, children), worked out once per index
let nearMemo = [null, null, null];
function nearness() {
  const home = homeId(), I = state.idx;
  if (nearMemo[0] === I && nearMemo[1] === home) return nearMemo[2];
  const d = new Map([[home, 0]]), q = [home];
  for (let i = 0; i < q.length; i++) {
    const c = I[q[i]], k = d.get(q[i]) + 1;
    for (const y of [c.fa, c.mo, ...(c.op || []).map((o) => o[0]), ...c.fams.flatMap((f) => [f[0], ...f[1]])]) if (y && y !== "?" && I[y] && !d.has(y)) { d.set(y, k); q.push(y); }
  }
  nearMemo = [I, home, d];
  return d;
}
// search box in the header: everyone this device can see. Every word typed must be found, in any order, in the name, another
// name they went by, the years or the birth place; a match on names alone comes first, then the closest relatives.
$("#q").addEventListener("input", (e) => {
  const words = fold(e.target.value).split(/[\s,]+/).filter((w) => w), home = homeId(), near = words.length ? nearness() : null;
  const all = (t) => { const s = " " + fold(t).replace(/[-("\u2018\u2019']/g, " "); return words.every((w) => s.includes(" " + w.replace(/[-'\u2019]/g, " "))); };
  // 0 the name, 1 another name they went by, 2 names with the years and place, 3 part of a word; null no match
  const rank = (c) => all(c.n) ? 0 : c.a && all(c.n + " " + c.a.replace(/\|/g, " ")) ? 1 : all([c.n, c.a, c.d, c.pl].join(" ").replace(/[|\u2013]/g, " ")) ? 2
    : words.every((w) => fold(c.n + " " + c.a).includes(w)) ? 3 : null;
  const far = (id) => (near.has(id) ? near.get(id) : 999);
  const found = !words.length ? [] : Object.entries(state.idx).map(([id, c]) => [id, c, rank(c)]).filter((x) => x[2] !== null);
  const hits = found.filter((x) => x[2] < 3 || !found.some((y) => y[2] < 3)) // part of a word (letters inside a longer name) only when nothing better fits
    .sort((a, b) => a[2] - b[2] || far(a[0]) - far(b[0]) || a[1].n.localeCompare(b[1].n)).slice(0, 40);
  const aka = (c) => c.a && c.a.split("|").find((x) => words.some((w) => fold(x).includes(w) && !fold(c.n).includes(w)));
  const who = (id) => (id === home ? "" : (kinSentence(home, id, true) || "").replace(/^Your/, "your"));
  $("#hits").hidden = !words.length;
  $("#hits").innerHTML = hits.map(([id, c]) => '<li><a href="#p=' + id + '">' + thumbMark(c) + '<span class="hn">' + esc(c.n) + (aka(c) ? " (" + esc(aka(c)) + ")" : "") + ' <span class="d">' +
    esc([c.d, who(id)].filter((x) => x).join(" \u00b7 ")) + "</span></span></a></li>").join("") || '<li class="none">Nobody by that name here. Try fewer letters, or only a first name.</li>';
  lazyThumbs($("#hits"));
});
// arrow keys move a highlight through the results, Enter opens it (the first one when none is highlighted), Escape closes
$("#q").addEventListener("keydown", (e) => {
  const links = [...document.querySelectorAll("#hits a")];
  if ($("#hits").hidden || !links.length) return;
  let i = links.findIndex((a) => a.classList.contains("on"));
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (i >= 0) links[i].classList.remove("on");
    i = e.key === "ArrowDown" ? (i + 1) % links.length : (i <= 0 ? links.length : i) - 1;
    links[i].classList.add("on");
    links[i].scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter") {
    e.preventDefault();
    location.hash = links[Math.max(i, 0)].getAttribute("href");
    $("#hits").hidden = true; $("#q").value = ""; $("#q").blur();
  } else if (e.key === "Escape") {
    $("#hits").hidden = true;
  }
});
// the search list fills the room above the on-screen keyboard (visualViewport shrinks with it), not a fixed share of the window
function sizeHits() {
  const v = window.visualViewport, h = $("#hits");
  if (!v || !h.parentElement) return;
  h.style.setProperty("--hitmax", Math.max(160, Math.floor(v.height - h.parentElement.getBoundingClientRect().bottom - 16)) + "px");
}
if (window.visualViewport) { visualViewport.addEventListener("resize", sizeHits); $("#q").addEventListener("input", sizeHits); $("#q").addEventListener("focus", sizeHits); }
$("#hits").addEventListener("click", () => { $("#hits").hidden = true; $("#q").value = ""; $("#q").blur(); });
document.addEventListener("click", (e) => { if (!e.target.closest(".find")) $("#hits").hidden = true; });
// a "How we know" item jumps to its numbered source on the same page (the hash stays #p=<id>, which routes the page)
document.addEventListener("click", (e) => {
  const a = e.target.closest("a.srcref");
  if (!a) return;
  e.preventDefault();
  const t = document.getElementById(a.dataset.src);
  for (let d = t && t.closest("details"); d; d = d.parentNode.closest("details")) d.open = true;
  if (t) { t.scrollIntoView({ behavior: "smooth", block: "center" }); const li = t.closest("li"); if (li) { li.classList.add("hit"); setTimeout(() => li.classList.remove("hit"), 2500); } }
});

async function sha16(s) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  return Array.from(d.slice(0, 8), (x) => x.toString(16).padStart(2, "0")).join("");
}
async function stubUrl(code) { return location.origin + location.pathname + "l/" + await sha16("familytree-stub:" + code) + ".html"; }

// master only: a personal link for this person (it opens their part of the tree, nothing else)
function shareBox(id) {
  const t = state.codes && state.codes[id];
  if (!t) return "";
  return '<div class=share><button type=button id=sharebtn data-code="' + esc(t) + '">Copy a link for ' + esc(first(state.idx[id].n)) + "</button>" +
    ' <span class=d id=sharemsg>It opens their part of the family tree for them, nothing else.</span></div>';
}
// copy (or, on a phone, share) the preview-stub link for a short code; `msg` is the element told "Link copied"
async function copyLink(code, name, msg) {
  const url = await stubUrl(code);  // name-only preview page that forwards to the #code link
  try {
    if (navigator.share && /Mobi|Android|iPhone|iPad/.test(navigator.userAgent)) await navigator.share({ url, title: name + " · Family tree" });
    else { await navigator.clipboard.writeText(url); msg.textContent = "Link copied. Paste it into a message."; }
  } catch (err) { if (!err || err.name !== "AbortError") window.prompt("Copy this link:", url); }
}
function wireShare() {
  const btn = $("#sharebtn");
  if (!btn) return;
  btn.addEventListener("click", () => copyLink(btn.dataset.code, first(state.idx[current].n), $("#sharemsg")));
}

// Share with family (a share-link reader): their close living relatives, nearest first, each with a copy-link button.
// Codes come only from the reader's own index, so only people in their set can be offered.
const KIN_RANK = [[/^((former )?(husband|wife|spouse)|partner)$/, 0], [/^(father|mother|parent)$/, 1], [/^(brother|sister|brother or sister|son|daughter|child)$/, 2],
  [/^(grandfather|grandmother|grandparent|grandson|granddaughter|grandchild)$/, 3], [/^(uncle|aunt|uncle or aunt|nephew|niece|nephew or niece)$/, 4],
  [/^first cousin$/, 5], [/^(great-|\d+x great-)?(uncle|aunt|uncle or aunt|nephew|niece|nephew or niece|grandfather|grandmother|grandparent)$/, 6],
  [/^first cousin .*removed$/, 7]];
function livingRelatives() {
  const home = homeId(), out = [];
  for (const [id, c] of Object.entries(state.idx)) {
    const code = state.codes && state.codes[id];
    const m = /^\s*(?:b\.?\s*)?(\d{4})\s*$/.exec(c.d || "");  // a birth year and no death year
    if (!code || id === home || !m || +m[1] < 1920) continue;
    const label = (kinSentence(home, id, true) || "").replace(/^Your /, "").toLowerCase();
    const hit = label && !label.includes("'s ") && KIN_RANK.find(([rx]) => rx.test(label));
    if (hit) out.push({ id, c, code, label, rank: hit[1] });
  }
  return out.sort((a, b) => a.rank - b.rank || (a.c.n < b.c.n ? -1 : 1));
}
// a short strip on a share reader's home page: the same buttons as on each person's page, for the nearest living relatives
function shareStrip() {
  if (state.master || !state.codes) return "";
  const list = livingRelatives().slice(0, 8);
  if (!list.length) return "";
  return '<div class="sharestrip"><h2>Share with family</h2><p class=d>Each link opens the tree centred on that person.</p>' + list.map((r) =>
    '<div><a href="#p=' + r.id + '">' + esc(r.c.n) + '</a> <span class=d>' + esc(r.label) + '</span> <button type="button" data-code="' + esc(r.code) +
    '" data-n="' + esc(first(r.c.n)) + '">Copy a link for ' + esc(first(r.c.n)) + '</button> <span class=d></span></div>').join("") + "</div>";
}
function wireShareStrip() {
  for (const b of document.querySelectorAll(".sharestrip button")) b.addEventListener("click", () => copyLink(b.dataset.code, b.dataset.n, b.nextElementSibling));
}

// "Know something about <first name>? Tell us": the note is sealed in the browser (AES-256-GCM under a fresh key, the key
// wrapped with RSA-OAEP under the public key in n.json) and only that ciphertext is POSTed to the receiver named in n.json.
// It carries who sent it ("master" or the page id behind the share link) and the person it is about.
let notesCfg = null;
async function sealNote(note) {
  if (!notesCfg) notesCfg = await (await fetch("n.json", { cache: "no-store" })).json();
  const pub = await crypto.subtle.importKey("spki", b64(notesCfg.k), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(note))));
  const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pub, await crypto.subtle.exportKey("raw", key)));
  const all = new Uint8Array(wrapped.length + 12 + ct.length);
  all.set(wrapped, 0); all.set(iv, wrapped.length); all.set(ct, wrapped.length + 12);
  let s = "";
  for (const x of all) s += String.fromCharCode(x);
  return { url: notesCfg.u, body: btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") };
}
// why a send failed, in words a visitor can use (a browser says only "Load failed" when the receiver is blocked or down)
function sendWhy(err) {
  const m = /^status (\d+)/.exec((err && err.message) || "");
  if (m) return "the family tree service answered with an error (" + m[1] + ")";
  return err instanceof TypeError ? "the family tree service could not be reached" : ((err && err.message) || "unknown error");
}
function showNoteBox(pageEl, id) {
  const box = document.createElement("section");
  box.className = "notebox";
  box.innerHTML = "<h2>Know something about " + esc(first(state.idx[id].n)) + "? Tell us</h2>" +
    "<p class=d>A correction, a story, a date, a name, a place. It goes to the people researching this tree as a lead " +
    "(we check it against records). It is encrypted on your device before it is sent.</p>" +
    '<form><textarea maxlength="1200" rows="4" required aria-label="What you know"></textarea>' +
    '<input type="text" maxlength="80" placeholder="Your name (optional)" aria-label="Your name"> ' +
    '<button type="submit">Send</button> <span class=d></span></form>';
  pageEl.appendChild(box);
  const home = localStorage.getItem(HOME);
  box.querySelector("input").value = localStorage.getItem(NAME) || (!state.master && home && state.idx[home] ? state.idx[home].n : "");
  const form = box.querySelector("form"), msg = box.querySelector("span.d:last-child"), btn = form.querySelector("button");
  const ta = form.querySelector("textarea"), dkey = "familytree.draft." + id;
  try {
    const d = localStorage.getItem(dkey);
    if (d) { ta.value = d; msg.textContent = "Your unsent note was kept on this device. Press Send when ready."; }
  } catch (_) { /* storage unavailable: no draft */ }
  ta.addEventListener("input", () => {
    try { if (ta.value) localStorage.setItem(dkey, ta.value); else localStorage.removeItem(dkey); } catch (_) { /* full or blocked */ }
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const t = form.querySelector("textarea").value.trim();
    if (!t) return;
    if (!navigator.onLine) { msg.textContent = "You are offline. Your note is kept here; send it when you are back online."; return; }
    const sender = state.master ? "master" : (localStorage.getItem(HOME) || "");
    const note = { a: id, s: sender, n: form.querySelector("input").value.trim(), t };
    if (enc.encode(JSON.stringify(note)).length > 2400) { msg.textContent = "That is too long; please shorten it a little."; return; }
    btn.disabled = true; msg.textContent = "Sending...";
    try {
      const { url, body } = await sealNote(note);
      const res = await fetch(url, { method: "POST", body });
      if (!res.ok) throw new Error("status " + res.status);
      form.querySelector("textarea").value = "";
      try { localStorage.removeItem(dkey); } catch (_) { /* nothing to clear */ }
      if (note.n) localStorage.setItem(NAME, note.n);
      msg.textContent = "Thank you. We will check it against records.";
    } catch (err) { msg.textContent = "Could not send: " + sendWhy(err) + ". Your note is kept here; please try again in a little while."; }
    finally { btn.disabled = false; }
  });
}

$("#login").addEventListener("submit", async (e) => {
  e.preventDefault();
  let pw = $("#pw").value.trim();
  const m = pw.match(/[#&]k=([^&\s]+)/); // a pasted share link
  const sm = pw.match(/#([A-Za-z0-9_-]{16})$/);
  if (m) { try { pw = decodeURIComponent(m[1]); } catch (_) { pw = m[1]; } } else if (sm) pw = sm[1];
  if (!pw) return;
  $("#msg").textContent = "Checking the password (this takes a few seconds)...";
  $("#login button").disabled = true;
  try {
    const ok = await addPassword(pw, $("#remember").checked);
    $("#msg").textContent = ok ? "" : "That did not open anything. Check the spelling and try again.";
    if (ok) { $("#view").innerHTML = ""; render(); }
  } catch (err) {
    $("#msg").textContent = "Something went wrong: " + err.message;
  } finally { $("#login button").disabled = false; }
});
$("#lock").addEventListener("click", async () => { localStorage.removeItem(STORE); localStorage.removeItem(HOME); await offlineForget(); location.hash = ""; location.reload(); });

// "#k=<token or password>&p=<id>": the part after "#" never leaves the browser; drop it from the address
// bar at once and remember it on this device
function takeLinkPassword() {
  const h = location.hash.slice(1);
  if (SHORT_RX.test(h)) { history.replaceState(null, "", location.pathname + location.search); return h; }
  if (!h.startsWith("k=")) return "";
  const [k, ...rest] = h.slice(2).split("&");
  const pp = rest.find((x) => x.startsWith("p="));
  if (pp && TOKEN_RX.test(k)) localStorage.setItem(HOME, pp.slice(2));
  history.replaceState(null, "", location.pathname + location.search);
  try { return decodeURIComponent(k).trim(); } catch (_) { return k.trim(); }
}
// Visit stats (Google Analytics 4). Off until the build is given a measurement id (private/site/analytics.json).
// Only a path is sent: "/" or "/share" (came through a share link) for the visit, "/p/<token>" for each person page
// opened (the site's opaque page token, never a name, never the hash or a password). No ad personalization.
let viaLink = false, gaOn = false;
function gaInit() {
  const id = (document.querySelector('meta[name="ga"]') || {}).content;
  if (!id || gaOn) return;
  gaOn = true;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  gtag("js", new Date());
  gtag("config", id, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false });
  const s = document.createElement("script");
  s.async = true;
  s.src = "https://www.googletagmanager.com/gtag/js?id=" + encodeURIComponent(id);
  document.head.appendChild(s);
}
function gaHit(path) {
  if (!gaOn) return;
  gtag("event", "page_view", { page_location: "https://paultarjan.com/family-tree" + path, page_path: path, page_title: "Family tree", page_referrer: "" });
}
function countVisit() { gaInit(); gaHit(viaLink ? "/share" : "/"); }
async function openLinkPassword() {
  const pw = takeLinkPassword();
  if (pw && (SHORT_RX.test(pw) || TOKEN_RX.test(pw))) viaLink = true;
  if (!pw) return null;
  try { return await addPassword(pw, true); } catch (_) { return false; }
}

// a finger leaves :hover on whatever lands under it, so hover styles apply only while a mouse or trackpad is in use
for (const t of ["pointerdown", "pointermove"]) {
  addEventListener(t, (e) => document.documentElement.classList.toggle("touch", e.pointerType !== "mouse"), { capture: true, passive: true });
}

window.addEventListener("hashchange", async () => {
  closeFit(); // a tap on a box in the Fit all view: it goes away, the inline chart glides to the person
  const seen = FamilyChart.seen();
  document.body.style.minHeight = "";
  const ok = await openLinkPassword();
  if (ok === false && !Object.keys(state.idx).length && !saved().length) { showLogin(false); $("#msg").textContent = "That link did not open anything."; return; }
  render(seen);
});
let resizeTimer;
// redraw only when the chart's real width or the narrow/wide breakpoint changed: a pinch-zoom fires resize too
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const s = sizeNow();
    if (s[0] === lastSize[0] && s[1] === lastSize[1]) return;
    lastSize = s;
    if (current && !fit) { const y = window.scrollY; drawChart(); if (window.scrollY !== y) window.scrollTo(0, y); }
  }, 200);
});


(async () => {
  const linkOk = await openLinkPassword();
  countVisit();
  const list = saved();
  if (!list.length && !Object.keys(state.idx).length) {
    showLogin(false);
    if (linkOk === false) $("#msg").textContent = "That link did not open anything. Type the password instead.";
    return;
  }
  for (const x of list) if (!(state.creds || []).includes(x.pw)) { try { const r = await unlock(x.pw, x.i); if (r) await openResult(r); } catch (_) {} }
  render();
})();

// Pull to refresh (touch): at the very top of the page, a vertical pull of about 70 px outside any chart, then release,
// re-reads the index and the open page from the server (every fetch is no-store); the saved keys stay. A status strip
// slides down over the top of the page with the finger (damped), holds there while refreshing, then slides back up.
// The strip is the only thing that moves: the header and page are never transformed, so no missed touch event, bfcache
// restore or Safari repaint of the sticky header can leave a blank band above them. One number, `shown`, is how far the
// strip is down; its position and visibility are derived from it and nothing else.
(() => {
  const NEED = 70, HOLD = 44, BAND = 100;
  let y0 = null, x0 = 0, pull = 0, busy = false, shown = 0;
  const bar = document.createElement("div");
  bar.id = "ptr"; bar.hidden = true;
  bar.style.height = BAND + "px"; bar.style.alignItems = "flex-end"; bar.style.paddingBottom = ".6rem"; bar.style.boxSizing = "border-box";
  document.body.appendChild(bar);
  const show = (px, animate) => {
    shown = px;
    if (px) bar.hidden = false;
    bar.style.transition = animate ? "transform .25s ease" : "none";
    bar.style.transform = "translateY(" + (px - BAND) + "px)";
    if (!px && !animate) bar.hidden = true;
  };
  bar.addEventListener("transitionend", () => { if (!shown) bar.hidden = true; });
  const reset = () => { y0 = null; pull = 0; show(0, !bar.hidden); };
  async function reload() {
    busy = true; bar.textContent = "Refreshing…"; show(HOLD, true);
    try {
      if (saved().length) await refreshIndex().catch(() => {}); else state.pages = {};
      if (await newShell()) return location.reload(); // offline.js
      await render();
    } finally { busy = false; reset(); }
  }
  // a pull is a one-finger gesture at the top of an unzoomed page outside the chart; anything else puts the strip away
  const zoomedIn = () => !!window.visualViewport && (visualViewport.scale > 1.01 || visualViewport.offsetTop > 1);
  // a touch that lands on any chart is the chart's own gesture (panning, scrolling or tapping it), never a pull: the old
  // trees (#chart, #fitview, #fanview), any drawn chart (svg, canvas, a map), anything that takes its own touches
  // (touch-action other than auto), any box that scrolls by itself and anything under a chart page's root but its heading
  const inChart = (t) => {
    if (!(t instanceof Element)) return false;
    if (t.closest("#chart, #fitview, #fanview, svg, canvas, .leaflet-container")) return true;
    // a chart page wraps its heading and drawing in one root directly under #view: everything in it but the heading is the chart
    if (t.closest("#view > div:not(#intro), #view > section") && !t.closest("h1, h2")) return true;
    for (let el = t; el && el !== document.body; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.touchAction && cs.touchAction !== "auto" && cs.touchAction !== "manipulation") return true;
      if ((/(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 1) || (/(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1)) return true;
    }
    return false;
  };
  const drop = () => { if (shown) reset(); else y0 = null; };
  addEventListener("touchstart", (e) => {
    if (busy) return;
    if (e.touches.length !== 1 || window.scrollY > 0 || zoomedIn() || inChart(e.target)) { drop(); return; }
    if (shown) reset(); // a strip left from a gesture whose end never came
    y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; pull = 0;
  }, { passive: true });
  addEventListener("touchmove", (e) => {
    if (y0 === null) return;
    if (e.touches.length !== 1) { drop(); return; }
    const dy = e.touches[0].clientY - y0, dx = e.touches[0].clientX - x0;
    if (window.scrollY > 0 || dy <= 0 || Math.abs(dx) > dy) { if (shown) reset(); y0 = null; return; }
    pull = dy;
    bar.textContent = dy >= NEED ? "Release to refresh" : "Pull to refresh";
    show(Math.round(Math.min(dy, 200) * 0.5), false);
  }, { passive: true });
  addEventListener("touchend", (e) => {
    if (busy || e.touches.length) return;
    const go = y0 !== null && pull >= NEED; y0 = null;
    if (go) reload(); else if (shown) reset();
  }, { passive: true });
  addEventListener("touchcancel", () => { if (!busy && shown) reset(); }, { passive: true });
  // whenever no pull is in progress the strip is away (back from another tab or the back-forward cache)
  const heal = () => { if (!busy && y0 === null && shown) reset(); };
  addEventListener("pageshow", heal);
  document.addEventListener("visibilitychange", heal);
})();
