// The tree picture on a person's page: the way from the home person, the chart (drawn by chart.js) with its zoom, pinch and generation
// buttons, and the full-screen "Fit all" view.
"use strict";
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
  el.innerHTML = "<div><strong>" + esc(c.n) + '</strong><span class="d">' + esc([Viz.sayDates(c.d), c.pl].filter(Boolean).join(" · ")) + "</span>" + (tie ? '<span class="d">' + esc(tie) + "</span>" : "") +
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
    const two = () => Viz.pinch(down);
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
    clearTimeout(el._scaled); el.classList.add("scaling");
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
    scaled(el);
    state.zoom = g.z === 1 ? 0.999 : g.z; g = null; // exactly 1 would mean "normal view" and redraw fewer generations
    $("#fit").textContent = "Back to normal";
    $("#zout").disabled = state.zoom <= state.zfloor + 0.005;
  };
  document.addEventListener("touchend", end, { passive: true });
  document.addEventListener("touchcancel", end, { passive: true });
  document.addEventListener("gesturestart", (e) => { if (g || (wide() && el.contains(e.target))) e.preventDefault(); });
}

// A new scale moves every box's computed position but not the lines' own, so with the boxes' glide on (style.css) the lines jump and the boxes
// trail after them. Class "scaling" turns the glide off while the scale changes; it comes off a moment later, once the new places are drawn.
function scaled(el) { clearTimeout(el._scaled); el._scaled = setTimeout(() => el.classList.remove("scaling"), 100); }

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
// how sure a parent link is, by its line: [look, words when tapped], numbered as Kin.sure numbers them; and the key's word for each look
const SURE = [0, ["solid", "an original record says so"], ["solid", "records say so"], ["dashed", "likely, but not certain"], ["dotted", "the family’s word, no record found yet"],
  ["wavy", "records disagree"], ["dotted", "only the tree says so, no record found yet"]];
const LOOKS = { solid: "sure", dashed: "likely", dotted: "no record yet", wavy: "records disagree" };
const WEAK = '<span class="weak" aria-hidden="true">?</span>';
let pathOpen = null; // the person whose collapsed path the reader expanded
// the way home and what its two drawings share: p the people from home to this one, link a person's name, step which way a step moves
function wayHome(id) {
  // the route of the tie the label names ("Your 2x great-uncle" goes up to the shared ancestor and down, never
  // through a marriage that happens to be as short); the plain shortest chain only when no named tie is found
  const k = homeId() && homeId() !== id ? kin(homeId(), id) : null, p = k ? k.path : pathFromHome(id), I = state.idx;
  if (!p) return null;
  const link = (x, i) => i === p.length - 1 ? "<b>" + esc(first(I[x].n)) + "</b>"
    : '<a href="#p=' + x + '" title="' + esc(I[x].n) + '">' + esc(first(I[x].n)) + "</a>";
  // each step's arrow says which way it moves in the tree: up to a parent, down to a child, across to a spouse
  const step = (a, b) => (I[a].fa === b || I[a].mo === b || Kin.linkKind(I, a, b)) ? ["↑", "up to a parent"]
    : I[a].fams.some((f) => f[1].includes(b)) || Kin.linkKind(I, b, a) ? ["↓", "down to a child"]
    : ["↔", "across to a " + ({ [Kin.PARTNER]: "partner", [Kin.FORMER]: "former spouse" }[Kin.type(I, a, b)] || "spouse")];
  const arrow = (i) => { const [g, t] = step(p[i], p[i + 1]); return ' <span class="dir" title="' + t + '" aria-label="' + t + '">' + g + "</span> "; };
  return { p, link, step, arrow };
}
function drawPath(id) {
  const el = $("#path"), way = wayHome(id);
  if (!el) return;
  el.hidden = !way;
  if (!way) { el.innerHTML = ""; return; }
  const { p, link, arrow } = way;
  // who this person is to the reader (the master's home person, or the person the share link was made for); the
  // path below it still shows the chain of links, and "Your relative" stands in when no plain term fits
  const rel = kinSentence(homeId(), id, true) || "Your relative";
  el.setAttribute("aria-label", rel);
  // a long way home shows every step that fits on one line; when it doesn't fit, the two ends and a tap-to-open "…" for the hidden middle
  const build = (head, tail) => {
    let html = "";
    for (let i = 0; i < p.length; i++) {
      if (head + tail < p.length && i === head) { html += '<button type="button" class="more" title="Show the whole way">…</button>' + arrow(p.length - tail - 1); i = p.length - tail - 1; continue; }
      html += link(p[i], i) + (i < p.length - 1 ? arrow(i) : "");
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
// How sure each parent link on the way home is: the same names with graded lines, for the folded evidence part of the page (arrange in
// person.js). It stays off the top of the page: the owner found it clutter there (2027-01-01). Null when no step is a parent by birth.
function sureLine(id) {
  const way = wayHome(id), I = state.idx, sure = way && Kin.sure(I, way.p);
  if (!sure || !sure.steps.some(Boolean)) return null;
  const { p, link, step, arrow } = way, least = sure.tied ? "one of the least sure links here" : "the least sure link here";
  // a parent link is a button drawn as a line, solid to dotted by how sure it is; the least sure one carries the mark
  const sep = (i) => {
    const [g, t] = step(p[i], p[i + 1]), s = SURE[sure.steps[i]], w = i === sure.weak;
    return s ? ' <button type="button" class="dir ' + s[0] + '" data-i="' + i + '" aria-label="' + t + ": " + s[1] + (w ? "; " + least : "") + '">' + g + (w ? WEAK : "") + "</button> " : arrow(i);
  };
  const looks = Object.keys(LOOKS).filter((l) => sure.steps.some((s) => s && SURE[s][0] === l));
  const key = sure.weak < 0 ? "" : [...looks.map((l) => '<span class="dir ' + l + '"></span> ' + LOOKS[l]), ...(looks.length > 1 ? [WEAK + " least sure"] : [])].map((x) => "<span>" + x + "</span>").join(" ");
  const el = document.createElement("div");
  el.className = "path sureline";
  el.innerHTML = "<div>" + p.map((x, i) => link(x, i) + (i < p.length - 1 ? sep(i) : "")).join("") + '</div><div class="key" role="status">' + key + "</div>";
  const say = el.querySelector(".key");
  for (const d of el.querySelectorAll("button.dir")) d.addEventListener("click", () => {
    const i = +d.dataset.i, [c, a] = I[p[i]].fa === p[i + 1] || I[p[i]].mo === p[i + 1] ? [p[i], p[i + 1]] : [p[i + 1], p[i]];
    say.textContent = first(I[a].n) + ", " + Kin.parentWord(0, I[a].x) + " of " + first(I[c].n) + ": " + SURE[sure.steps[i]][1] + (i === sure.weak ? " (" + least + ")" : "") + ".";
  });
  return el;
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
  const zoomed = state.zoom !== 1;
  if (wasZoomed || zoomed) chartEl.classList.add("scaling");
  if (old) old.style.zoom = "";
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
  const step = zoomed && wasLayout === chartEl._cp.L; // the same tree at another scale: boxes and lines change together, nothing glides
  if (!step) { void chartEl.offsetWidth; chartEl.classList.remove("scaling"); }
  else scaled(chartEl);
  FamilyChart.glide(step ? [] : seen);
  $("#fit").textContent = state.zoom !== 1 ? "Back to normal" : "Fit all";
  $("#zout").disabled = state.zoom <= state.zfloor + 0.005;
  lastSize = sizeNow();
  const wide = state.zoom !== 1;
  // the whole tree is on the page already: there is nothing to zoom out to
  const all = !wide && maxUp() < 6 && state.up >= maxUp() && chartEl.scrollWidth <= chartEl.clientWidth + 1;
  $("#fit").disabled = all; if (all) $("#zout").disabled = true;
  $("#more").disabled = wide || state.up >= maxUp(); $("#fewer").disabled = wide || state.up <= 1;
}

// How `from` and `to` are related, with the route that relation follows, and the words for it, are in kin.js (Kin.of, Kin.sentence):
// the same wording for a married, a partner and a former couple (a couple's type is the third member of a card's families row).
function kin(from, to) { return Kin.of(state.idx, from, to); }
// how the person a share link was made for is related to `to`: "<First>'s father.", "Wife of <First>'s son.", "Your aunt's partner";
// "" for themselves; undefined when no tie is found (the page keeps its own wording)
function kinSentence(from, to, you) { return Kin.sentence(state.idx, from, to, you); }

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
