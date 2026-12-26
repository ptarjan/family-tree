// "Ask about the family": a visitor types a question and an answer comes back on this page (tools/site/ask).
// The question is sealed like a note (RSA-OAEP + AES-GCM under the public key in n.json) and POSTed to the ask receiver
// (n.json "a"). It carries this device's saved links, so only a real link holder can ask. The answer comes back by push:
// an EventSource on this device's own random reply topic, sealed with this device's own AES key (both made here, kept in
// localStorage, sent only inside the seal). A page that was closed asks for its missing answers on its next open ("sync").
"use strict";
const ASK = "familytree.ask";
const askState = (() => {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(ASK)); } catch (_) { s = null; }
  if (!s || !s.th) {
    const r = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (x) => x.toString(16).padStart(2, "0")).join("");
    const key = crypto.getRandomValues(new Uint8Array(32));
    s = { th: "fta-" + r(16), rk: btoa(String.fromCharCode(...key)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), items: [] };
  }
  return s;
})();
const askSave = () => { askState.items = askState.items.slice(-30); localStorage.setItem(ASK, JSON.stringify(askState)); };
const askId = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const askCreds = () => [...new Set([...(state.creds || []), ...saved().map((x) => x.pw)])].filter(Boolean);
const askOpen = (it) => it.st !== "answer" && it.st !== "refused";
// still worth listening for: open, actually sent, and asked within the last day
const askLive = (it) => askOpen(it) && it.st !== "failed" && Date.now() - (it.t || 0) < 864e5;

async function askPost(obj) {
  if (!notesCfg) notesCfg = await (await fetch("n.json", { cache: "no-store" })).json();
  if (!notesCfg.a) throw new Error("questions are not switched on");
  const { body } = await sealNote(obj);
  const res = await fetch(notesCfg.a, { method: "POST", body });
  if (!res.ok) throw new Error("status " + res.status);
}
// `at` is the page a question was typed on, kept on the item: a question sent again later still names that page, and an
// item from before this was kept has none, so it goes as unknown (never the page that happens to be open now)
const askHere = () => (typeof current === "string" ? current : "");
function askBase(op, at) {
  return { v: 1, op, th: askState.th, rk: askState.rk, c: askCreds(), h: localStorage.getItem(HOME) || "",
    at: at || "", n: localStorage.getItem(NAME) || "" };
}
// This login's history (any device on the same link or password): asked of the server over the same relay, answered in
// sealed pieces on this device's reply topic, merged by id. Not a question: it costs nothing and is limited server-side.
let askHistAt = 0, askHistRid = "";
function askHistory(minGap) {
  if (!askCreds().length || Date.now() - askHistAt < (minGap || 60000)) return;
  askHistAt = Date.now(); askHistRid = askId().slice(0, 12);
  askPost(Object.assign(askBase("history", ""), { rid: askHistRid })).catch(() => {});
  [2500, 5000, 9000, 15000, 25000].forEach((ms) => setTimeout(askPoll, ms));
  askPoll();
}
function askMerge(rows) {
  for (const r of rows || []) {
    if (!r || typeof r.id !== "string" || typeof r.q !== "string") continue;
    const it = askState.items.find((x) => x.id === r.id);
    if (it) {
      if (it.st !== "answer") Object.assign(it, { st: "answer", a: r.a, c: r.c || [] });
      if (it.at === undefined && r.pg) it.at = r.pg;
    } else askState.items.push({ id: r.id, q: r.q, a: r.a, c: r.c || [], st: "answer", at: r.pg || "", t: Date.parse(r.at) || 0 });
  }
  askState.items.sort((x, y) => (x.t || 0) - (y.t || 0));
  askSave(); askDraw();
}
// The live stream alone is not enough: a browser can lose its EventSource without a sound (sleep, network change, a
// proxy, a refused reconnect leaves it closed for good), and ntfy's SSE has no event ids to resume from. A desktop page
// open the whole time once got the "working" note and never the answer a minute later. So every (re)connect asks for
// the cached messages since the last one seen (ntfy keeps them 12 h), and while any question is open the page also
// polls the same cache every 15 s; a message seen twice is harmless.
let askES = null, askTimer = null;
const askURL = (kind) => "https://ntfy.sh/" + askState.th + "/" + kind + "since=" + encodeURIComponent(askState.last || "12h");
async function askTake(m) {
  try {
    if (!m || (m.event && m.event !== "message")) return;
    if (m.id) { askState.last = m.id; askSave(); }
    const raw = b64(m.message);
    const r = await gunzipJSON(await decrypt(b64(askState.rk), raw.slice(0, 12), raw.slice(12)));
    if (r.st === "hist") { askMerge(r.rows); return; }
    const it = askState.items.find((x) => x.id === r.id);
    if (!it || (it.st === "answer" && r.st !== "answer")) return;
    Object.assign(it, { st: r.st, a: r.a, c: r.c || [] });
    askSave(); askDraw();
  } catch (_) { /* not ours */ }
}
async function askPoll() {
  try {
    const res = await fetch(askURL("json?poll=1&"), { cache: "no-store" });
    if (!res.ok) return;
    for (const line of (await res.text()).split("\n")) if (line.trim()) await askTake(JSON.parse(line));
  } catch (_) { /* the next tick tries again */ }
}
function askTick() {
  if (!askState.items.some(askLive)) { clearInterval(askTimer); askTimer = null; return; }
  if (!askES || askES.readyState === 2) askListen();
  askPoll();
}
function askListen() {
  if (!askTimer && askState.items.some(askLive)) askTimer = setInterval(askTick, 15000);
  if (askES && askES.readyState !== 2) return;
  if (askES) askES.close();
  askES = new EventSource(askURL("sse?"));
  askES.onerror = () => { if (askES && askES.readyState === 2) { askES = null; setTimeout(askListen, 5000); } };
  askES.onmessage = (e) => { try { askTake(JSON.parse(e.data)); } catch (_) { /* not JSON */ } };
}
// one try at sending a question; a failure is kept on the item with the reason, in plain words, and is tried again later
async function askDeliver(it) {
  try { await askPost(Object.assign(askBase("ask", it.at), { id: it.id, q: it.q })); return true; }
  catch (err) {
    it.st = "failed";
    const why = "Could not send: " + sendWhy(err) + ". This is kept on this device and will be sent again automatically.";
    askFailed().forEach((x) => { x.a = why; }); // the ones still waiting their turn too, so none keeps an older message
    askSave(); askDraw(); askRetryLater(); return false;
  }
}
async function askSend(q) {
  const it = { id: askId(), q, st: "sent", t: Date.now(), at: askHere() };
  askState.items.push(it); askSave(); askListen(); askDraw();
  if (!(await askDeliver(it))) return;
  setTimeout(() => { if (it.st === "sent") { it.a = "Not received yet; trying again..."; askDraw(); askPost(Object.assign(askBase("ask", it.at), { id: it.id, q })).catch(() => {}); } }, 20000);
}
// Failed items (nothing reached us) go out again by themselves: when the page opens, when it comes back to the front or
// the network returns, and on a growing timer while any is left. One at a time, so a pile of them does not trip the
// per-link hourly limit; the first one that fails stops the pass.
let askRetryT = null, askRetryGap = 60000, askResending = false;
const askFailed = () => askState.items.filter((x) => x.st === "failed" && Date.now() - (x.t || 0) < 30 * 864e5);
function askRetryLater() {
  if (askRetryT || !askFailed().length) return;
  askRetryT = setTimeout(() => { askRetryT = null; askResend(); }, askRetryGap);
  askRetryGap = Math.min(askRetryGap * 2, 900000);
}
async function askResend() {
  if (askResending || !askFailed().length || (typeof offlineNow === "function" && offlineNow())) return;
  askResending = true;
  try {
    for (const it of askFailed()) {
      it.st = "sent"; it.a = ""; it.t = Date.now(); askSave(); askDraw(); askListen();
      if (!(await askDeliver(it))) return;
      askRetryGap = 60000;
      await new Promise((r) => setTimeout(r, 1500));
    }
  } finally { askResending = false; }
}
addEventListener("online", askResend);
// answers come from a server over the network, so offline the question stays in the box and the panel says why
function askNeedsNetwork() {
  const off = typeof offlineNow === "function" && offlineNow();
  const el = document.querySelector("#askpanel .askoff");
  if (el) el.hidden = !off;
  return off;
}
function askDraw() {
  const list = document.querySelector("#askpanel .asklist");
  if (!list) return;
  askNeedsNetwork();
  const who = (id) => (state.idx[id] && state.idx[id].n) || "";
  list.innerHTML = askState.items.length ? askState.items.map((it) => {
    const wait = { sent: "Sending...", working: "Looking through the family tree...", failed: "" }[it.st];
    const cites = (it.c || []).filter(who).map((id) => '<a href="#p=' + esc(id) + '">' + esc(who(id)) + "</a>").join(", ");
    const pg = it.at && who(it.at) ? '<div class="askc">About: ' + esc(who(it.at)) + "</div>" : "";
    return '<div class="askq">' + esc(it.q) + pg + '</div><div class="aska' + (it.st === "answer" ? "" : " d") + '">' +
      esc(it.a || wait || "").replace(/\n/g, "<br>") + (cites ? '<div class="askc">See: ' + cites + "</div>" : "") + "</div>";
  }).join("") : '<p class="d">Ask anything about the people in this tree: who someone\'s parents were, where a family came from, ' +
    "whether there are photos. The answer comes from the tree's records, usually within a minute. If you know something " +
    "the tree has wrong, say so here too.</p>";
  list.scrollTop = list.scrollHeight;
}
function askMount() {
  if (document.getElementById("askbtn")) return;
  const btn = document.createElement("button");
  btn.id = "askbtn"; btn.type = "button"; btn.setAttribute("aria-label", "Ask a question");
  btn.innerHTML = '<span class="askt">Ask a question</span><span class="askmark" aria-hidden="true">?</span>';
  document.body.classList.add("hasask"); // the page gets bottom padding so the button never sits on the last lines
  // reading down: shrink the button to a round "?"; scrolling up or reaching the bottom brings the full label back
  let lastY = window.scrollY;
  addEventListener("scroll", () => {
    const y = window.scrollY, end = innerHeight + y >= document.documentElement.scrollHeight - 8;
    btn.classList.toggle("askend", end); // on a phone the full label shows only at the page end (style.css)
    if (Math.abs(y - lastY) > 12) { btn.classList.toggle("askmin", y > lastY && y > 120 && !end); lastY = y; }
    else if (end) btn.classList.remove("askmin");
  }, { passive: true });
  if (innerHeight + window.scrollY >= document.documentElement.scrollHeight - 8) btn.classList.add("askend");
  const panel = document.createElement("section");
  panel.id = "askpanel"; panel.hidden = true;
  panel.innerHTML = '<header><b>Ask about the family</b><button type="button" class="askx" aria-label="Close">×</button></header>' +
    '<p class="askoff d" hidden>You are offline. Questions need a connection; the rest of the tree works from saved copies. Your question is kept here to send when you are back online.</p><div class="asklist" aria-live="polite"></div><p class="askshare d">This list shows on any device that uses the same link or password.</p><form><textarea maxlength="600" rows="3" required ' +
    'placeholder="e.g. Where did the family come from?" aria-label="Your question"></textarea><button type="submit">Ask</button></form>';
  document.body.append(btn, panel);
  btn.addEventListener("click", () => { panel.hidden = false; btn.hidden = true; askListen(); askDraw(); askHistory(20000); panel.querySelector("textarea").focus(); });
  panel.querySelector(".askx").addEventListener("click", () => { panel.hidden = true; btn.hidden = false; });
  panel.querySelector("form").addEventListener("submit", (e) => {
    e.preventDefault();
    const ta = panel.querySelector("textarea"), q = ta.value.trim();
    if (q && !askNeedsNetwork()) { ta.value = ""; askSend(q); }
  });
  panel.querySelector("textarea").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !matchMedia("(pointer: coarse)").matches) { // phones: Enter is a new line
      e.preventDefault(); panel.querySelector("form").requestSubmit(); }
  });
  askHistory(0);
  // answers that came while the page was closed: listen, then ask for them (questions never received are sent again)
  const open = askState.items.filter(askOpen);
  if (open.length) {
    askListen(); askPoll();
    open.filter((x) => x.st === "sent").forEach((x) => askDeliver(x));
    askResend();
    const w = open.filter((x) => x.st !== "sent" && x.st !== "failed").map((x) => x.id);
    if (w.length) setTimeout(() => askPost(Object.assign(askBase("sync", ""), { w })).catch(() => {}), 1500);
    if (open.length) btn.classList.add("askwait");
  }
}
// coming back to the tab: reconnect from the last message seen and ask again for anything still open
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  askHistory(60000);
  if (!askState.items.some(askOpen)) return;
  if (askES) { askES.close(); askES = null; }
  askListen(); askPoll(); askResend();
  const w = askState.items.filter((x) => askOpen(x) && x.st !== "sent" && x.st !== "failed").map((x) => x.id);
  if (w.length) askPost(Object.assign(askBase("sync", ""), { w })).catch(() => {});
});
// show the button once the tree is open (the header appears), never on the login screen
new MutationObserver(() => { if (!$("#bar").hidden && askCreds().length) askMount(); }).observe($("#bar"), { attributes: true });
