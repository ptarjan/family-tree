// The fan chart: the home person in a disc at the centre and their ancestors round them in rings, one ring a generation, father's line on the
// left half and mother's on the right, as many generations as this reader's own index holds. Each wedge is one person: name and years, the
// round portrait where the person has one (c.t, the sealed 96 px picture; never a headstone), coloured by country of birth or by side of the
// family. Pan, pinch and wheel zoom are this file's own (a transform on one <g>, the focal point stays under the fingers); labels and
// portraits appear as the scale makes them readable. A tap on a wedge opens that person (#p=<id>).
// Built only from the reader's index (api.idx: id -> {n, d, pl, fa, mo, t, ...}); nothing outside their set is ever drawn: a parent the reader
// cannot see ("?") is a faint wedge with no name and nothing above it.
// show(host, api): api = {idx, home, photo(key) -> Promise<url>, go(id)}.
"use strict";
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
  const TAU = Math.PI * 2;
  const MAX_GEN = 40, MAX_NODES = 8000;
  const R0 = 104; // the centre disc
  const thick = (k) => (k <= 2 ? 124 : k === 3 ? 110 : k === 4 ? 102 : 96); // ring thickness: the inner rings carry the most text
  const FS_MAX = 28, FS_INNER = 46, FS_MIN = 0.3, READ_PX = 7, PHOTO_PX = 13, ZOOM_MAX = 90;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const el = (tag, attrs, parent) => {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };
  let measureCtx = null;
  const textW = (s, bold) => {
    if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
    measureCtx.font = (bold ? "600 " : "400 ") + "100px " + FONT;
    return measureCtx.measureText(s).width / 100 * 1.04; // em widths; a little extra, fonts differ
  };

  // ---- the tree: who stands where -------------------------------------------------------------------------------------------------------
  // How many people stand above `id` (itself included), for sharing the angle out; a person reached again on the same line counts as one.
  function weigh(idx, id, memo, path) {
    if (!id || id === "?" || !idx[id]) return id === "?" ? 1 : 0;
    if (memo.has(id)) return memo.get(id);
    if (path.has(id)) return 1;
    path.add(id);
    const c = idx[id];
    const w = Math.max(1, weigh(idx, c.fa, memo, path) + weigh(idx, c.mo, memo, path));
    path.delete(id);
    memo.set(id, w);
    return w;
  }
  // Nodes: {id, c, gen, a0, a1, rIn, rOut, br, root}. Angles run clockwise from the top; the father takes the first (left) share. Where a line has
  // many more people than the other the share follows the square root of their numbers, so a long line gets room without crushing a short one;
  // the first two rings are always split in halves so the family reads at a glance.
  function build(idx, home) {
    const memo = new Map(), nodes = [];
    const rad = [0, R0];
    const ring = (k) => { while (rad.length <= k + 1) rad.push(rad[rad.length - 1] + thick(rad.length - 1)); return [rad[k], rad[k + 1]]; };
    const place = (id, gen, a0, a1, br, side, root, path) => {
      if (nodes.length >= MAX_NODES || gen > MAX_GEN) return;
      const hidden = id === "?";
      const [rIn, rOut] = gen === 0 ? [0, R0] : ring(gen);
      const n = { id, c: hidden ? null : idx[id], gen, a0, a1, rIn, rOut, br, side, root: root || null, hidden };
      if (gen === 2) n.root = n;
      nodes.push(n);
      if (hidden || path.has(id)) return;
      path.add(id);
      const c = idx[id];
      const ps = [c.fa, c.mo].map((p) => (p && (p === "?" || idx[p]) ? p : ""));
      const ws = ps.map((p) => (p ? weigh(idx, p, memo, new Set()) : 0));
      const present = ps.map((p, i) => i).filter((i) => ps[i]);
      if (present.length) {
        const lam = gen < 2 ? 0 : 0.6;
        const sq = present.reduce((a, i) => a + Math.sqrt(ws[i]), 0);
        let a = a0;
        for (const i of present) {
          const share = (1 - lam) / present.length + lam * Math.sqrt(ws[i]) / sq;
          const b = a + (a1 - a0) * share;
          place(ps[i], gen + 1, a, b, gen === 0 ? i : br, gen === 1 ? br * 2 + i : side, gen >= 2 ? n.root || root : null, path);
          a = b;
        }
      }
      path.delete(id);
    };
    place(home, 0, -Math.PI, Math.PI, -1, -1, null, new Set());
    return nodes;
  }

  // ---- colours ----------------------------------------------------------------------------------------------------------------------------
  const countryOf = (c) => {
    const parts = String((c && c.pl) || "").split(",").map((x) => x.trim()).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : "";
  };
  const fill = (h, s) => "hsl(" + Math.round(h) + "," + s + "%,var(--fl))";
  const GREY = "hsl(36,8%,var(--fl))";
  // the four lines of grandparents: father's father, father's mother, mother's father, mother's mother
  const SIDES = [
    { h: 222, name: "Father's father's side" }, { h: 150, name: "Father's mother's side" },
    { h: 32, name: "Mother's father's side" }, { h: 320, name: "Mother's mother's side" },
  ];
  const PARENT_HUE = [205, 12]; // father, mother: soft, so the four lines of grandparents stand out // father, mother (the ring of parents sits between their parents' hues)

  // ---- text fitting -----------------------------------------------------------------------------------------------------------------------
  function wrap(words, fs, L) {
    const lines = [];
    let cur = "";
    for (const w of words) {
      if (textW(w, true) * fs > L) return null;
      const t = cur ? cur + " " + w : w;
      if (cur && textW(t, true) * fs > L) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    return lines;
  }
  // The biggest font size at which the name (wrapped) and the years fit in a box: boxFn(h) -> {L, T}, the length along the text and the
  // thickness across it available for a text block h high.
  function fitText(name, years, boxFn, fsMax) {
    const words = name.split(/\s+/).filter(Boolean);
    for (let fs = fsMax; fs >= FS_MIN; fs *= 0.93) {
      let n = words.length > 1 ? 3 : 2, ok = false, lines = null, box = null;
      for (let pass = 0; pass < 4; pass++) {
        box = boxFn(n * fs * 1.22);
        if (box.L <= 0 || box.T <= 0) break;
        lines = wrap(words, fs, box.L);
        if (!lines) break;
        const m = lines.length + (years ? 1 : 0);
        if (m === n) { ok = true; break; }
        if (m < n) { n = m; continue; } // fewer lines: the box may be longer now, look again
        n = m;
      }
      if (ok && n * fs * 1.22 <= box.T && (!years || textW(years, false) * fs * 0.88 <= box.L)) return { fs, lines, h: n * fs * 1.22 };
    }
    return null;
  }

  // ---- geometry of one wedge --------------------------------------------------------------------------------------------------------------
  const pt = (r, th) => [r * Math.sin(th), -r * Math.cos(th)];
  const f2 = (x) => (Math.round(x * 100) / 100).toString();
  function wedgePath(n) {
    const { rIn, rOut, a0, a1 } = n;
    if (n.gen === 0) return "M" + -rOut + " 0A" + rOut + " " + rOut + " 0 1 0 " + rOut + " 0A" + rOut + " " + rOut + " 0 1 0 " + -rOut + " 0Z";
    const span = a1 - a0;
    if (span >= TAU - 1e-3) { // a whole ring (one parent known on a person with none beside): two half arcs each way
      const a = pt(rOut, 0), b = pt(rOut, Math.PI), c = pt(rIn, Math.PI), d = pt(rIn, 0);
      return "M" + f2(a[0]) + " " + f2(a[1]) + "A" + rOut + " " + rOut + " 0 1 1 " + f2(b[0]) + " " + f2(b[1]) + "A" + rOut + " " + rOut + " 0 1 1 " + f2(a[0]) + " " + f2(a[1]) +
        "M" + f2(d[0]) + " " + f2(d[1]) + "A" + rIn + " " + rIn + " 0 1 0 " + f2(c[0]) + " " + f2(c[1]) + "A" + rIn + " " + rIn + " 0 1 0 " + f2(d[0]) + " " + f2(d[1]) + "Z";
    }
    const big = span > Math.PI ? 1 : 0, p1 = pt(rOut, a0), p2 = pt(rOut, a1), p3 = pt(rIn, a1), p4 = pt(rIn, a0);
    return "M" + f2(p1[0]) + " " + f2(p1[1]) + "A" + rOut + " " + rOut + " 0 " + big + " 1 " + f2(p2[0]) + " " + f2(p2[1]) +
      "L" + f2(p3[0]) + " " + f2(p3[1]) + "A" + rIn + " " + rIn + " 0 " + big + " 0 " + f2(p4[0]) + " " + f2(p4[1]) + "Z";
  }
  // Where the label and the portrait go. Two ways to set the text: along the arc (wide wedges) or along the radius (narrow ones); the one that
  // gives the bigger letters wins. The portrait takes the outer end of the wedge, the text the rest.
  function arrange(n) {
    const c = n.c, th = (n.a0 + n.a1) / 2, span = Math.min(n.a1 - n.a0, TAU), half = Math.min(span / 2, Math.PI / 2 - 1e-3);
    const name = n.hidden ? "a relative" : c.n || "", years = n.hidden ? "" : c.d || "";
    const T = n.rOut - n.rIn;
    let best = null, photo = null;
    const sin = Math.sin(span / 2), tan = Math.tan(half);
    const ph = !n.hidden && c.t;
    for (const mode of ["arc", "rad"]) {
      let d = 0;
      if (ph) {
        for (let i = 0; i < 5; i++) {
          const rr = n.rOut - d - 4;
          d = mode === "arc" ? Math.min(T * 0.42, 0.82 * 2 * rr * Math.min(sin, 1)) : Math.min(T * 0.5, 0.86 * 2 * rr * Math.min(sin, 1));
        }
        if (d < 0.5) d = 0;
      }
      const rInT = n.rIn + 2, rOutT = n.rOut - (d ? d + 7 : 2);
      if (rOutT - rInT <= 1) continue;
      let box;
      if (mode === "arc") {
        const rc = (rInT + rOutT) / 2, sp = Math.min(span, 2.8); // text follows the arc: a line's length is the arc at its own radius, the innermost line the shortest
        box = (h) => ({ L: Math.max(0, rc - h / 2) * sp * 0.94, T: rOutT - rInT });
      } else {
        const L = rOutT - rInT, rq = rInT + 0.2 * L;
        box = () => ({ L, T: 2 * rq * Math.sin(Math.min(span, Math.PI) / 2) * 0.9 });
      }
      const fit = fitText(name, years, box, mode === "arc" ? (n.gen <= 3 ? FS_INNER : FS_MAX) : (n.gen <= 3 ? FS_MAX : FS_MAX * 0.8));
      if (!fit) continue;
      if (!best || fit.fs > best.fit.fs * 1.05 || (mode === "arc" && fit.fs >= best.fit.fs)) { best = { mode, fit, rInT, rOutT, d }; }
    }
    if (best && best.d) {
      const rp = n.rOut - best.d / 2 - 3;
      photo = { d: best.d, x: pt(rp, th)[0], y: pt(rp, th)[1] };
    } else if (ph && !best) { // no room for text at all: the portrait alone, as large as the wedge allows
      let d = 0;
      for (let i = 0; i < 5; i++) d = Math.min(T * 0.7, 0.86 * 2 * (n.rOut - d / 2 - 2) * Math.min(sin, 1));
      if (d > 0.4) { const rp = n.rOut - d / 2 - 2; photo = { d, x: pt(rp, th)[0], y: pt(rp, th)[1] }; }
    }
    let label = null;
    if (best) {
      const rc = (best.rInT + best.rOutT) / 2, [x, y] = pt(rc, th), deg = th * 180 / Math.PI;
      let rot = 0;
      if (best.mode === "rad") rot = deg - 90 + (Math.sin(th) < 0 ? 180 : 0);
      label = { mode: best.mode, th, rc, span, x, y, rot, fs: best.fit.fs, lines: best.fit.lines, years, h: best.fit.h };
    }
    n.label = label; n.photo = photo;
  }
  // the centre: the portrait above the name
  function arrangeCentre(n) {
    const c = n.c;
    const hasPh = !!c.t, d = hasPh ? 70 : 0;
    const words = (c.n || "").split(/\s+/).filter(Boolean);
    let fs = 34, lines = null, lh = 0, total = 0;
    for (; fs > 5; fs *= 0.92) {
      lines = wrap(words, fs, 2 * R0 * 0.8);
      if (!lines) continue;
      lh = fs * 1.2; total = lines.length * lh + (c.d ? fs * 0.9 : 0);
      if (total + (d ? d + 4 : 0) <= 2 * R0 * 0.8) break;
    }
    lines = lines || [c.n || ""];
    const top = -(d + total + 4) / 2;
    n.photo = hasPh ? { d, x: 0, y: top + d / 2 } : null;
    n.label = { mode: "flat", x: 0, y: top + (hasPh ? d + 4 : 0) + total / 2, rot: 0, fs, lines, years: c.d || "", h: total };
  }

  // ---- the view -----------------------------------------------------------------------------------------------------------------------------
  let live = null, pathN = 0; // the open view's observers, put away when another is shown
  function show(host, api) {
    if (live) { live.ro.disconnect(); live = null; }
    const idx = api.idx, home = api.centre && idx[api.centre] ? api.centre : api.home;
    host.innerHTML = "";
    if (!home || !idx[home]) { host.innerHTML = '<p class="note">There is nobody to draw a fan chart for.</p>'; return; }
    const nodes = build(idx, home);
    const root = document.createElement("div");
    root.id = "fanview"; root.className = "fanview";
    root.innerHTML = '<div class="fanbar"><strong class="fantitle"></strong>' +
      '<span class="fanmodes" role="group" aria-label="Colour by"><button type="button" data-m="country">Country<span class="lg"> of birth</span></button><button type="button" data-m="side">Side<span class="lg"> of the family</span></button></span>' +
      '<span class="grow"></span><span class="fanzoom"><button type="button" data-z="out" aria-label="Zoom out">−</button><button type="button" data-z="in" aria-label="Zoom in">+</button><button type="button" data-z="fit">Fit</button></span></div>' +
      '<div class="fanlegend" id="fanlegend"></div><div class="fanbody" id="fanbody"></div>' +
      '<p class="fanhint">Pinch or scroll to zoom, drag to move, tap anyone to open them</p>';
    host.appendChild(root);
    const body = root.querySelector("#fanbody"), legend = root.querySelector("#fanlegend");
    root.querySelector(".fantitle").textContent = "Fan chart of " + (idx[home].n || "") + ": " + nodes.filter((n) => !n.hidden).length + " people, " + (Math.max(...nodes.map((n) => n.gen)) + 1) + " generations";
    const svg = el("svg", { class: "fansvg", role: "group", "aria-label": "Fan chart" }, body);
    const defs = el("defs", {}, svg);
    const clip = el("clipPath", { id: "fanclip", clipPathUnits: "objectBoundingBox" }, defs);
    el("circle", { cx: 0.5, cy: 0.5, r: 0.5 }, clip);
    const g = el("g", { class: "fanroot" }, svg);
    const wedges = el("g", {}, g), labels = el("g", { "pointer-events": "none" }, g), photos = el("g", {}, g);

    // geometry first (once), then the elements
    const live2 = [];
    for (const n of nodes) { if (n.gen === 0) arrangeCentre(n); else arrange(n); }
    const rMax = Math.max(...nodes.map((n) => n.rOut)), rNear = Math.max(...nodes.filter((n) => n.gen <= 5).map((n) => n.rOut)); // a phone starts on five generations
    for (const n of nodes) {
      const a = el("path", { d: wedgePath(n), class: "w" + (n.hidden ? " hid" : "") + (n.gen === 0 ? " home" : "") }, wedges);
      if (!n.hidden) {
        a.setAttribute("data-p", n.id); a.setAttribute("tabindex", "0"); a.setAttribute("role", "link");
        const t = el("title", {}, a);
        t.textContent = n.c.n + (n.c.d ? " (" + n.c.d + ")" : "") + (n.c.pl ? ", born " + n.c.pl : "");
        a.setAttribute("aria-label", t.textContent);
      }
      n.el = a;
      if (n.label) {
        const L = n.label, lg = el("g", { class: "lb" + (n.hidden ? " hid" : ""), transform: L.mode === "arc" ? "" : "translate(" + f2(L.x) + " " + f2(L.y) + ") rotate(" + f2(L.rot) + ")" }, labels);
        const yf = L.fs * 0.88, lh = L.fs * 1.22, rows = L.lines.length + (L.years ? 1 : 0), y0 = -(rows * lh) / 2;
        const all = L.lines.map((t) => [t, L.fs, "nm"]).concat(L.years ? [[L.years, yf, "yr"]] : []);
        all.forEach(([t, fs, cls], i) => {
          if (L.mode !== "arc") { const tx = el("text", { x: 0, y: f2(y0 + (i + 0.5) * lh + fs * 0.34), "font-size": f2(fs), "text-anchor": "middle", class: cls }, lg); tx.textContent = t; return; }
          // along the arc: upright on the top half (clockwise, name outermost), on the bottom half the other way round (name innermost)
          const top = Math.cos(L.th) >= 0, off = (i - (rows - 1) / 2) * lh;
          const r = Math.max(0.01, top ? L.rc - off - fs * 0.33 : L.rc + off + fs * 0.33), ph = Math.min(L.span, 6.2) / 2;
          const a0 = L.th - ph, a1 = L.th + ph, p = pt(r, top ? a0 : a1), q = pt(r, top ? a1 : a0), big = ph * 2 > Math.PI ? 1 : 0;
          const id = "fp" + (pathN++);
          el("path", { id, d: "M" + f2(p[0]) + " " + f2(p[1]) + "A" + f2(r) + " " + f2(r) + " 0 " + big + " " + (top ? 1 : 0) + " " + f2(q[0]) + " " + f2(q[1]) }, defs);
          const tx = el("text", { "font-size": f2(fs), "text-anchor": "middle", class: cls }, lg), tp = el("textPath", { href: "#" + id, startOffset: "50%" }, tx);
          tp.textContent = t;
        });
        lg.dataset.s = READ_PX / L.fs;
        live2.push(lg);
        n.lg = lg;
      }
      if (n.photo) {
        const P = n.photo, pg = el("g", { class: "ph", transform: "translate(" + f2(P.x) + " " + f2(P.y) + ")" }, photos);
        el("circle", { r: f2(P.d / 2 + Math.max(0.4, P.d * 0.03)), class: "phring" }, pg);
        const im = el("image", { x: f2(-P.d / 2), y: f2(-P.d / 2), width: f2(P.d), height: f2(P.d), "clip-path": "url(#fanclip)", preserveAspectRatio: "xMidYMid slice" }, pg);
        pg.dataset.s = PHOTO_PX / P.d; pg.dataset.k = n.c.t;
        pg.style.display = "none";
        n.pg = pg; n.im = im;
      }
    }

    // colours
    const counts = new Map();
    for (const n of nodes) if (!n.hidden) { const k = countryOf(n.c) || ""; counts.set(k, (counts.get(k) || 0) + 1); }
    const all = [...counts.keys()].filter((k) => k).sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b));
    const order = all.slice(0, 9), rest = new Set(all.slice(9)); // the nine biggest get a colour of their own, the rest share one
    const hueOf = new Map(order.map((k, i) => [k, (i * 137.5 + 205) % 360]));
    const OTHER = "hsl(280,16%,var(--fl))";
    let mode = "country", pick = null;
    function colourOf(n) {
      if (n.hidden) return null;
      if (n.gen === 0) return "hsl(150,28%,calc(var(--fl) - 6%))";
      if (mode === "country") {
        const k = countryOf(n.c);
        return !k ? GREY : rest.has(k) ? OTHER : fill(hueOf.get(k), 52);
      }
      if (n.gen === 1) return fill(PARENT_HUE[n.br], 20);
      const sp = n.root;
      if (!sp || n.side < 0) return GREY;
      const frac = Math.max(0, Math.min(1, ((n.a0 + n.a1) / 2 - sp.a0) / Math.max(1e-9, sp.a1 - sp.a0)));
      return fill(SIDES[n.side].h + (frac - 0.5) * 34, 50);
    }
    function recolour() {
      for (const n of nodes) {
        const c = colourOf(n);
        if (c) n.el.style.fill = c;
        n.el.classList.toggle("dim", !!pick && mode === "country" && !n.hidden && n.gen > 0 && (pick === "~other" ? !rest.has(countryOf(n.c)) : (countryOf(n.c) || "") !== pick));
      }
      const items = [];
      if (mode === "country") {
        for (const k of order) items.push({ key: k, label: k, n: counts.get(k), c: fill(hueOf.get(k), 52) });
        if (rest.size) items.push({ key: "~other", label: "Other countries", n: [...rest].reduce((a, k) => a + counts.get(k), 0), c: OTHER });
        if (counts.get("")) items.push({ key: "", label: "Birthplace not known", n: counts.get(""), c: GREY });
      } else {
        const used = new Set();
        for (const n of nodes) if (n.gen >= 2 && !n.hidden) used.add(n.side);
        if (nodes.some((n) => n.gen === 1 && n.br === 0)) items.push({ label: "Father", c: fill(PARENT_HUE[0], 20) });
        if (nodes.some((n) => n.gen === 1 && n.br === 1)) items.push({ label: "Mother", c: fill(PARENT_HUE[1], 20) });
        SIDES.forEach((s, i) => { if (used.has(i)) items.push({ label: s.name, c: fill(s.h, 50) }); });
      }
      legend.innerHTML = items.map((it) => '<button type="button" class="chip' + (mode === "country" && pick !== null && pick === it.key ? " on" : "") + '"' + (it.key === undefined ? " disabled" : ' data-k="' + esc(it.key) + '"') +
        '><i style="background:' + it.c + '"></i>' + esc(it.label) + (it.n ? ' <span class="cnt">' + it.n + "</span>" : "") + "</button>").join("");
      for (const b of root.querySelectorAll(".fanmodes button")) b.setAttribute("aria-pressed", String(b.dataset.m === mode));
    }
    legend.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-k]");
      if (!b || mode !== "country") return;
      pick = pick === b.dataset.k ? null : b.dataset.k;
      recolour();
    });
    root.querySelector(".fanmodes").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-m]");
      if (b) { mode = b.dataset.m; pick = null; recolour(); }
    });
    recolour();

    // pan and zoom: screen = view + scale * (point), kept as one transform on the root group
    const V = { s: 1, x: 0, y: 0, fitted: true, minS: 0.1 };
    const bodySize = () => ({ W: body.clientWidth, H: body.clientHeight });
    const apply = () => {
      g.setAttribute("transform", "translate(" + f2(V.x) + " " + f2(V.y) + ") scale(" + V.s.toFixed(5) + ")");
      lod();
    };
    let lodRaf = 0;
    const loaded = new Set();
    function lod() {
      if (lodRaf) return;
      lodRaf = requestAnimationFrame(() => {
        lodRaf = 0;
        const { W, H } = bodySize(), s = V.s;
        for (const lg of live2) lg.style.display = s >= +lg.dataset.s ? "" : "none";
        for (const n of nodes) {
          if (!n.pg) continue;
          const sx = V.x + n.photo.x * s, sy = V.y + n.photo.y * s, r = n.photo.d * s;
          const big = s >= +n.pg.dataset.s, onScreen = sx + r > -50 && sx - r < W + 50 && sy + r > -50 && sy - r < H + 50;
          n.pg.style.display = big ? "" : "none";
          if (big && onScreen && !loaded.has(n)) {
            loaded.add(n);
            api.photo(n.c.t).then((u) => n.im.setAttribute("href", u)).catch(() => { n.pg.remove(); });
          }
        }
      });
    }
    function fitView(animate, whole) {
      const { W, H } = bodySize();
      if (W < 10 || H < 10) return;
      const s = Math.min(W, H) / (2 * (whole ? rMax : Math.min(rMax, rNear)) + 24);
      V.minS = Math.min(W, H) / (2 * rMax + 24) * 0.6; V.fitted = !!whole;
      glideTo({ s, x: W / 2, y: H / 2 }, animate);
    }
    let anim = 0;
    function glideTo(t, animate) {
      cancelAnimationFrame(anim);
      if (!animate) { Object.assign(V, t); apply(); return; }
      const f = { s: V.s, x: V.x, y: V.y }, t0 = performance.now();
      const step = (now) => {
        const k = Math.min(1, (now - t0) / 260), e = 1 - Math.pow(1 - k, 3);
        V.s = f.s * Math.pow(t.s / f.s, e); V.x = f.x + (t.x - f.x) * e; V.y = f.y + (t.y - f.y) * e; apply();
        if (k < 1) anim = requestAnimationFrame(step);
      };
      anim = requestAnimationFrame(step);
    }
    // zoom to scale s keeping the screen point (px, py) still
    function zoomAt(s, px, py) {
      s = Math.max(V.minS, Math.min(ZOOM_MAX, s));
      V.x = px - (px - V.x) * s / V.s; V.y = py - (py - V.y) * s / V.s; V.s = s; V.fitted = false; apply();
    }
    const rectOf = () => body.getBoundingClientRect();
    body.addEventListener("wheel", (e) => {
      e.preventDefault();
      cancelAnimationFrame(anim);
      const r = rectOf(), dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      zoomAt(V.s * Math.exp(-dy * (e.ctrlKey ? 0.01 : 0.0022)), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    const down = new Map();
    let tap = null, g2 = null;
    const two = () => { const [[ax, ay], [bx, by]] = [...down.values()]; return { x: (ax + bx) / 2, y: (ay + by) / 2, d: Math.hypot(ax - bx, ay - by) }; };
    body.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      cancelAnimationFrame(anim);
      down.set(e.pointerId, [e.clientX, e.clientY]);
      try { body.setPointerCapture(e.pointerId); } catch (_) {}
      if (down.size === 1) tap = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
      else { if (tap) tap.moved = true; }
      g2 = null;
      if (down.size === 2) {
        const m = two(), r = rectOf();
        if (m.d > 20) g2 = { m: { x: m.x - r.left, y: m.y - r.top, d: m.d }, s0: V.s, x0: V.x, y0: V.y };
      }
    });
    body.addEventListener("pointermove", (e) => {
      if (!down.has(e.pointerId)) return;
      const prev = down.get(e.pointerId);
      down.set(e.pointerId, [e.clientX, e.clientY]);
      if (down.size === 1) {
        if (tap && !tap.moved && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 7) { tap.moved = true; body.classList.add("drag"); }
        if (tap && tap.moved) { V.x += e.clientX - prev[0]; V.y += e.clientY - prev[1]; V.fitted = false; apply(); }
      } else if (g2 && down.size === 2) {
        const m = two(), r = rectOf(), mx = m.x - r.left, my = m.y - r.top;
        const s = Math.max(V.minS, Math.min(ZOOM_MAX, g2.s0 * m.d / g2.m.d));
        // the point that was under the fingers' middle stays under it as it moves
        V.x = mx - (g2.m.x - g2.x0) * s / g2.s0; V.y = my - (g2.m.y - g2.y0) * s / g2.s0; V.s = s; V.fitted = false; apply();
      }
    });
    const up = (e) => {
      if (!down.has(e.pointerId)) return;
      down.delete(e.pointerId);
      g2 = null;
      body.classList.remove("drag");
      if (e.type === "pointerup" && tap && !tap.moved && !down.size && performance.now() - tap.t < 700) {
        const hit = document.elementFromPoint(e.clientX, e.clientY), w = hit && hit.closest && hit.closest("[data-p]");
        if (w && body.contains(w)) api.go(w.getAttribute("data-p"));
      }
      if (!down.size) tap = null;
      else if (down.size === 1) { const [p] = down.values(); tap = { x: p[0], y: p[1], t: 0, moved: true }; }
    };
    body.addEventListener("pointerup", up);
    body.addEventListener("pointercancel", up);
    body.addEventListener("keydown", (e) => {
      const w = e.target.closest && e.target.closest("[data-p]");
      if (w && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); api.go(w.getAttribute("data-p")); }
    });
    body.addEventListener("gesturestart", (e) => e.preventDefault()); // Safari's own page zoom stays out
    root.querySelector(".fanzoom").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.z === "fit") return fitView(true, true);
      const { W, H } = bodySize(), k = b.dataset.z === "in" ? 1.6 : 1 / 1.6;
      zoomAt(V.s * k, W / 2, H / 2);
    });
    // the view follows its box: turning the device or a toolbar changing the height keeps the middle where it was, or refits a view never moved
    let lastW = 0, lastH = 0;
    const ro = new ResizeObserver(() => {
      const { W, H } = bodySize();
      if (!lastW) { lastW = W; lastH = H; if (W > 10) fitView(false, Math.min(W, H) > 700); return; }
      if (V.fitted) fitView(false, true);
      else { V.x += (W - lastW) / 2; V.y += (H - lastH) / 2; apply(); }
      lastW = W; lastH = H;
    });
    ro.observe(body);
    // the view is as tall as the screen under the (wrapping) header: CSS reads --fanhdr, this keeps it current
    const bar = document.getElementById("bar");
    const setHdr = () => { if (bar) root.style.setProperty("--fanhdr", bar.offsetHeight + "px"); };
    setHdr();
    const ro2 = new ResizeObserver(setHdr);
    if (bar) ro2.observe(bar);
    live = { ro: { disconnect() { ro.disconnect(); ro2.disconnect(); cancelAnimationFrame(anim); } } };
  }

  window.FanChart = { show };
})();
