// Sharing and notes: the personal links a reader may pass on, and "Know something about ...? Tell us", sealed in the browser. (Not named for
// sharing: some ad blockers may refuse a file called share.js, and the page needs every one of its scripts.)
"use strict";
async function stubUrl(code) { return location.origin + location.pathname + "l/" + await name16("familytree-stub:" + code) + ".html"; }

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
const openNotes = async () => notesCfg || (notesCfg = await (await fetch("n.json", { cache: "no-store" })).json());
async function sealNote(note) {
  await openNotes();
  const pub = await crypto.subtle.importKey("spki", b64(notesCfg.k), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(JSON.stringify(note))));
  const wrapped = new Uint8Array(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pub, await crypto.subtle.exportKey("raw", key)));
  const all = new Uint8Array(wrapped.length + 12 + ct.length);
  all.set(wrapped, 0); all.set(iv, wrapped.length); all.set(ct, wrapped.length + 12);
  return { url: notesCfg.u, body: b64u(all) };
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
