// The app: which page the address asks for (render), Everyone, the changelog, search, visit counts, the start and pull to refresh. The
// scripts before it hold the rest: unlock.js, tree.js, person.js, notes.js (one scope: see unlock.js).
"use strict";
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
  // a reader further down goes up to the chart at once, before the boxes are placed: a page still scrolling while they glide bends every box's way
  const chartTop = $("#chart").getBoundingClientRect().top + window.scrollY - 60;
  if (moved && window.scrollY > chartTop) window.scrollTo({ top: Math.max(0, chartTop), behavior: "instant" });
  drawChart(seen);
  document.title = state.idx[id].n + " - Family tree";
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

// Old country against new (slope.js): a slopegraph of birth countries before 1900 and since, from this reader's own index
function renderSlope() {
  current = null;
  document.title = "Old and new country - Family tree";
  FamilySlope.render($("#view"), { idx: state.idx, home: homeId() });
  window.scrollTo(0, 0);
}

// Timeline with history (timeline.js): the home person's ancestors as bars over bands of history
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
      '<li><a href="#p=' + id + '">' + esc(c.n) + '</a> <span class="d">' + esc(Viz.sayDates(c.d)) + "</span>" + Families.lifeBar(c.d) + "</li>").join("") + "</ul>").join("");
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
    return '<a href="#p=' + id + '">' + esc(c.n) + esc(Viz.sayDates(y)) + "</a>";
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
    esc([Viz.sayDates(c.d), who(id)].filter((x) => x).join(" \u00b7 ")) + "</span></span></a></li>").join("") || '<li class="none">Nobody by that name here. Try fewer letters, or only a first name.</li>';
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

// Visit stats (Google Analytics 4). Off until the build is given a measurement id (private/site/analytics.json).
// Only a path is sent: "/" or "/share" (came through a share link) for the visit, "/p/<token>" for each person page
// opened (the site's opaque page token, never a name, never the hash or a password). No ad personalization.
let gaOn = false;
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
