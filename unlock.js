// Unlocking: the first of the app's five scripts (unlock, tree, person, notes, app). They share one scope, as one file would, so a name is
// written in one of them only. Here: what this device remembers, links and passwords, the index they open (`state`) and the sealed files.
// Everything is encrypted; one file per person (see tools/site/README.md).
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
const b64u = (bytes) => { let s = ""; for (const x of bytes) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
const { esc, first, fold } = Viz;
const enc = new TextEncoder();
const state = { idx: {}, home: null, master: false, shares: null, pages: {}, up: 2, zoom: 1, zfloor: 0.2, zcap: 600 };
let entries = null;
const PROGRESS = "data/progress.bin"; // the numbers of the Research progress page: one name, new content with every publish (progress_data.py)
// the sealed files that opened this reader's index (offline.js saves them too, so a later offline visit can unlock)
const gate = (path) => (state.gate = state.gate || new Set()).add(path);

async function sha(s) { return new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))); }
const hex = (b, n) => Array.from(b.slice(0, n), (x) => x.toString(16).padStart(2, "0")).join("");
const name16 = async (s) => hex(await sha(s), 8); // a published file's name: 16 hex of what it is named after
const personPath = async (k) => "p/" + await name16("familytree-file:" + k) + ".bin"; // the file of a page, from its key
const photoPath = async (k) => "i/" + await name16("familytree-photo:" + k) + ".bin"; // the file of a picture, scan or saved copy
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
    const path = "k/" + await name16(token) + ".json";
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
    const path = "s/" + await name16("familytree-short-file:" + code) + ".json";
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
    const c = { k: a[0], n: a[1], d: a[2], pl: a[3], s: a[4], fa: a[5], mo: a[6], fams: a[7], x: a[8] || "", a: a[9] || "", t: a[10] || "", np: a[11] || 0, o: a[12] || "", b: a[13] || 0, kn: (a[14] || 0) & 7, ls: a[14] >> 3, op: a[15] || [] }; // ls: how sure the link to each parent is (kin.js, sure); t: key of the small portrait, np: life pictures on the page, b: a living person's birth year rounded to 5 (lifelines only, never shown); op: the parents who are not by birth, [[id, kind]] (kin.js)
    const old = S.idx[id];
    if (old) {
      for (const f of ["fa", "mo"]) if (old[f] === "?" && c[f]) old[f] = c[f];
      old.ls = (old.ls & 56 || c.ls & 56) | (old.ls & 7 || c.ls & 7);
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
    state.pages[id] = sealedFile(await personPath(k), b64(k));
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
function homeId() {
  return [localStorage.getItem(HOME), state.home].find((x) => x && state.idx[x]) || Object.keys(state.idx)[0];
}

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
let viaLink = false; // this visit came through a share link (countVisit in app.js)
async function openLinkPassword() {
  const pw = takeLinkPassword();
  if (pw && (SHORT_RX.test(pw) || TOKEN_RX.test(pw))) viaLink = true;
  if (!pw) return null;
  try { return await addPassword(pw, true); } catch (_) { return false; }
}
