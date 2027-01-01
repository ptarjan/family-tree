// Kin-by-place globe (#viz=globe): where the people this reader can see lived last, on a globe that turns under a finger.
// Everything is drawn here from the reader's own decrypted index: app.js hands over `state.idx` (names, dates, family links) and
// `state.geo` (id -> [place label, lat, lon, precision, kind], from the index's `gl` part, only for people in that index).
// The coastlines are globe-land.js (Natural Earth, public domain). Plain canvas, orthographic projection, no library.
"use strict";
(function () {
  const D2R = Math.PI / 180;
  // closeness to the home person: colour of a dot (a dot is a pie of the tiers of the people who lived last at that place)
  const TIERS = [
    { id: "anc", name: "You and your ancestors", color: "#2e9d6a" },
    { id: "close", name: "Close family", hint: "children of your parents and grandparents: brothers, sisters, aunts, uncles, first cousins, and your own children", color: "#e0881c" },
    { id: "cous", name: "Cousins", hint: "from your great-grandparents' families and further back", color: "#3b82c4" },
    { id: "far", name: "Wider family", hint: "everyone else in the tree you can see, by marriage or further out", color: "#a58fc2" },
  ];
  // the tier words are about the home person: "you" on a share link, the home person's first name on the master view (not the reader)
  function wording(who) {
    const me = who === "you", your = me ? "your" : "their";
    TIERS[0].name = me ? "You and your ancestors" : who + " and their ancestors";
    TIERS[0].hint = me ? "You and your direct ancestors" : who + " and their direct ancestors";
    TIERS[1].hint = "children of " + your + " parents and grandparents: brothers, sisters, aunts, uncles, first cousins, and " + your + " own children";
    TIERS[2].hint = "from " + your + " great-grandparents' families and further back";
  }
  const KIND = { d: "died here", b: "buried here", w: "born here" };
  let memory = null; // the view and the open place, kept while the reader opens a person and comes back

  const dark = () => { const t = document.documentElement.getAttribute("data-theme"); return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches; };
  const PAL = {
    light: { ocean: "#d6e6ee", ocean2: "#c3d9e4", land: "#f4eddd", border: "#cfc3a8", coast: "#a89a7c", grid: "rgba(40,60,70,.10)", limb: "#7f98a4", ink: "#2b2620", halo: "rgba(255,253,248,.92)" },
    dark: { ocean: "#1e2a31", ocean2: "#17222a", land: "#3b372e", border: "#575041", coast: "#73695a", grid: "rgba(255,255,255,.07)", limb: "#566a74", ink: "#e8e0d2", halo: "rgba(28,26,23,.9)" },
  };

  // Coastlines, decoded once: rings of [lon, lat] as Float32Arrays (the file stores steps of 0.1 degree)
  let LAND = null;
  function decode(list) {
    return list.map((f) => {
      const out = new Float32Array(f.length);
      let x = 0, y = 0;
      for (let i = 0; i < f.length; i += 2) { x += f[i]; y += f[i + 1]; out[i] = x / 10; out[i + 1] = y / 10; }
      return out;
    });
  }

  // A filled ring, ready to be clipped: wound counter-clockwise (the inside on the left, seen from outside the globe), and as unit vectors
  // on the sphere with every long edge cut along its great circle so a turned ring keeps its shape. `ll` keeps the flat [lon, lat] points for
  // asking whether a ring that is wholly on the far side holds the middle of the view.
  const STEP = 2 * D2R;
  function prepare(f) {
    let area = 0;
    for (let i = 0, n = f.length; i < n; i += 2) { const j = (i + 2) % n; area += f[i] * f[j + 1] - f[j] * f[i + 1]; }
    const ll = area < 0 ? reverse(f) : f;
    const v = [];
    const unit = (i) => { const a = ll[i + 1] * D2R, b = ll[i] * D2R, c = Math.cos(a); return [c * Math.cos(b), c * Math.sin(b), Math.sin(a)]; };
    for (let i = 0, n = ll.length; i < n; i += 2) {
      const p = unit(i), q = unit((i + 2) % n);
      v.push(p[0], p[1], p[2]);
      const ang = Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));
      const k = Math.ceil(ang / STEP);
      if (k > 1 && ang < Math.PI - 1e-3) {
        const sn = Math.sin(ang);
        for (let m = 1; m < k; m++) { const a = Math.sin((1 - m / k) * ang) / sn, b = Math.sin(m / k * ang) / sn; v.push(a * p[0] + b * q[0], a * p[1] + b * q[1], a * p[2] + b * q[2]); }
      }
    }
    return { xyz: Float32Array.from(v), ll };
  }
  function reverse(f) {
    const out = new Float32Array(f.length);
    for (let i = 0, n = f.length; i < n; i += 2) { out[i] = f[n - 2 - i]; out[i + 1] = f[n - 1 - i]; }
    return out;
  }
  function land() {
    if (!LAND) { const d = window.GLOBE_LAND || { land: [], lakes: [], borders: [] }; LAND = { land: decode(d.land).map(prepare), lakes: decode(d.lakes).map(prepare), borders: decode(d.borders) }; }
    return LAND;
  }

  // Draws a ring onto the visible hemisphere only, the way d3 clips to a circle. `T` is the view: {lon, lat} in radians turned into the rows
  // of the rotation (cl, sl, cp, sp). Where the ring crosses the horizon it leaves at one point and comes back at another; the stretch outside
  // is replaced by an arc along the edge of the disc, counter-clockwise from the exit to the next entry, so the inside stays inside. A ring wholly
  // out of sight is skipped, unless it holds the middle of the view (then it covers the disc). `fill` takes the outline, `edge` only the coast.
  let SX = new Float64Array(0), SY = SX, SZ = SX;
  function clipRing(fill, edge, ring, T, cx, cy, R) {
    const P = ring.xyz, n = P.length / 3;
    if (SX.length < n) { SX = new Float64Array(n); SY = new Float64Array(n); SZ = new Float64Array(n); }
    let seen = 0, hidden = -1;
    for (let i = 0; i < n; i++) {
      const x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2], u = x * T.cl + y * T.sl;
      SX[i] = y * T.cl - x * T.sl; SY[i] = T.cp * z - T.sp * u; SZ[i] = T.sp * z + T.cp * u;
      if (SZ[i] > 0) seen++; else if (hidden < 0) hidden = i;
    }
    if (seen === n) {
      for (let i = 0; i < n; i++) { const x = cx + R * SX[i], y = cy - R * SY[i]; if (i) { fill.lineTo(x, y); edge.lineTo(x, y); } else { fill.moveTo(x, y); edge.moveTo(x, y); } }
      fill.closePath(); edge.closePath();
      return;
    }
    if (!seen) { if (holds(ring.ll, T.lon / D2R, T.lat / D2R)) { fill.moveTo(cx + R, cy); fill.arc(cx, cy, R, 0, -2 * Math.PI, true); fill.closePath(); } return; }
    const pieces = []; // each: {pts: [x, y, ...], ent, ext} with the angles of its horizon points
    let cur = null;
    const horizon = (a, b) => { // where the edge a -> b meets the horizon
      const t = SZ[a] / (SZ[a] - SZ[b]);
      let x = SX[a] + t * (SX[b] - SX[a]), y = SY[a] + t * (SY[b] - SY[a]);
      const m = Math.hypot(x, y) || 1; x /= m; y /= m;
      return [x, y];
    };
    for (let k = 0; k < n; k++) {
      const a = (hidden + k) % n, b = (a + 1) % n;
      if (SZ[a] <= 0 && SZ[b] > 0) { const [x, y] = horizon(a, b); cur = { pts: [cx + R * x, cy - R * y, cx + R * SX[b], cy - R * SY[b]], ent: Math.atan2(y, x), ext: 0 }; }
      else if (SZ[a] > 0 && SZ[b] > 0) { if (cur) cur.pts.push(cx + R * SX[b], cy - R * SY[b]); }
      else if (SZ[a] > 0 && SZ[b] <= 0 && cur) { const [x, y] = horizon(a, b); cur.pts.push(cx + R * x, cy - R * y); cur.ext = Math.atan2(y, x); pieces.push(cur); cur = null; }
    }
    const TAU = 2 * Math.PI, ahead = (from, to) => { const d = (to - from) % TAU; return d < 0 ? d + TAU : d; };
    for (const p of pieces) {
      let best = 1e9;
      for (const q of pieces) { const d = ahead(p.ext, q.ent); if (d < best) { best = d; p.next = q; p.gap = d; } }
      edge.moveTo(p.pts[0], p.pts[1]);
      for (let i = 2; i < p.pts.length; i += 2) edge.lineTo(p.pts[i], p.pts[i + 1]);
    }
    for (const p of pieces) {
      if (p.done) continue;
      fill.moveTo(p.pts[0], p.pts[1]);
      for (let q = p; q && !q.done; q = q.next) {
        q.done = true;
        for (let i = 2; i < q.pts.length; i += 2) fill.lineTo(q.pts[i], q.pts[i + 1]);
        const a = -q.ext; // canvas angles run the other way round (y down)
        fill.arc(cx, cy, R, a, a - q.gap, true);
      }
      fill.closePath();
    }
  }
  // is the point inside the flat [lon, lat] ring (nonzero winding)?
  function holds(ll, lon, lat) {
    lon = ((((lon + 180) % 360) + 360) % 360) - 180;
    let w = 0;
    for (let i = 0, n = ll.length; i < n; i += 2) {
      const j = (i + 2) % n, x0 = ll[i], y0 = ll[i + 1], x1 = ll[j], y1 = ll[j + 1];
      if ((y0 <= lat) !== (y1 <= lat)) { const x = x0 + (lat - y0) / (y1 - y0) * (x1 - x0); if (x > lon) w += y1 > y0 ? 1 : -1; }
    }
    return w !== 0;
  }
  const turn = (lon, lat) => ({ lon: lon * D2R, lat: lat * D2R, cl: Math.cos(lon * D2R), sl: Math.sin(lon * D2R), cp: Math.cos(lat * D2R), sp: Math.sin(lat * D2R) });

  // Which tier each person is in, from the reader's own index: ancestors of the home person (and the home person), then everyone who comes
  // down from the home person, their parents or grandparents (with spouses), then from great-grandparents and further back, then the rest.
  function tiersOf(I, home) {
    const tier = new Map(), ok = (x) => x && x !== "?" && I[x];
    if (!ok(home)) return tier;
    const gen = new Map([[home, 0]]), q = [home];
    while (q.length) {
      const x = q.shift();
      for (const p of [I[x].fa, I[x].mo]) if (ok(p) && !gen.has(p)) { gen.set(p, gen.get(x) + 1); q.push(p); }
    }
    for (const id of gen.keys()) tier.set(id, 0);
    const down = (roots, t) => {
      const seen = new Set(), todo = [...roots];
      while (todo.length) {
        const x = todo.pop();
        if (seen.has(x) || !ok(x)) continue;
        seen.add(x);
        if (!tier.has(x)) tier.set(x, t);
        for (const [s, kids] of I[x].fams || []) {
          if (ok(s) && !tier.has(s)) tier.set(s, t);
          for (const k of kids) todo.push(k);
        }
      }
    };
    const at = (lo, hi) => [...gen].filter(([, g]) => g >= lo && g <= hi).map(([x]) => x);
    down([home, ...at(1, 2)], 1);
    down(at(3, 99), 2);
    return tier;
  }

  function render(el, ctx) {
    wording(ctx.who);
    const I = ctx.idx, geo = ctx.geo || {}, esc = ctx.esc, home = ctx.home;
    const tier = tiersOf(I, home);
    const tierOf = (id) => (tier.has(id) ? tier.get(id) : 3);
    const byKey = new Map();
    for (const [id, g] of Object.entries(geo)) {
      if (!I[id]) continue;
      const key = g[1] + "," + g[2] + "," + g[0];
      let p = byKey.get(key);
      if (!p) byKey.set(key, (p = { lab: g[0], lat: g[1], lon: g[2], prec: g[3], ids: [], n: [0, 0, 0, 0] }));
      p.ids.push(id);
      p.n[tierOf(id)]++;
    }
    const places = [...byKey.values()];
    const on = [true, true, true, true];
    const total = () => places.reduce((s, p) => s + vis(p), 0);
    const vis = (p) => p.n.reduce((s, n, i) => s + (on[i] ? n : 0), 0);
    const tierTotals = [0, 0, 0, 0];
    for (const p of places) p.n.forEach((n, i) => (tierTotals[i] += n));

    el.innerHTML = '<h1>Where the family lived last</h1>' +
      (places.length ? '<p class="note">Each dot is a place where someone died, or for the living where they live now (the living are named too, with their relationship); a bigger dot is more people. ' +
        'Drag the globe to turn it, pinch or scroll to zoom, tap a dot to see who is there. The colours say how close they are to ' +
        ctx.who + ".</p>" +
        '<div class="gl-wrap"><div class="gl-stage"><canvas class="gl-canvas" aria-label="Globe of where relatives lived last"></canvas>' +
        '<button type="button" class="gl-reset" title="Back to the whole family">Reset view</button></div>' +
        '<div class="gl-side"><div class="gl-legend" role="group" aria-label="Closeness to ' + ctx.who + '"></div><div class="gl-panel"></div></div></div>'
        : "<p>No places to show yet.</p>");
    if (!places.length) return;

    const canvas = el.querySelector("canvas"), panel = el.querySelector(".gl-panel"), legend = el.querySelector(".gl-legend");
    const g2 = canvas.getContext("2d");
    if (memory && memory.home !== home) memory = null;
    const fresh = !memory;
    const start = (() => { // the middle of the family: the mean direction of everyone, a person at a place counting for its square root
      let x = 0, y = 0, z = 0;
      for (const p of places) { const w = Math.sqrt(p.ids.length), a = p.lat * D2R, b = p.lon * D2R; x += w * Math.cos(a) * Math.cos(b); y += w * Math.cos(a) * Math.sin(b); z += w * Math.sin(a); }
      return { lon: Math.atan2(y, x) / D2R, lat: Math.max(-35, Math.min(48, Math.atan2(z, Math.hypot(x, y)) / D2R)), scale: 1 };
    })();
    const view = Object.assign({}, memory ? memory.view : start), home0 = start;
    let sel = memory && memory.sel ? places.find((p) => p.lat === memory.sel[0] && p.lon === memory.sel[1] && p.lab === memory.sel[2]) || null : null;
    memory = { home, view, sel: sel && [sel.lat, sel.lon, sel.lab] };
    let W = 0, H = 0, dpr = 1, dirty = true, shown = [], anim = null, vel = null;
    const alive = () => el.isConnected && canvas.isConnected;

    function setSize() {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(window.devicePixelRatio || 1, 3);
      const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
      if (w !== W || h !== H || canvas.width !== Math.round(w * dpr)) { W = w; H = h; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); draw(); } // assigning width clears the bitmap: repaint in the same task so no blank frame is ever shown
    }
    const ro = new ResizeObserver(() => { if (!alive()) return ro.disconnect(); setSize(); });
    ro.observe(canvas);

    function draw() {
      const pal = dark() ? PAL.dark : PAL.light, S = view.scale;
      const R = Math.min(W, H) / 2 * 0.93 * S, cx = W / 2, cy = H / 2;
      const p0 = view.lat * D2R, sp0 = Math.sin(p0), cp0 = Math.cos(p0);
      g2.setTransform(dpr, 0, 0, dpr, 0, 0);
      g2.clearRect(0, 0, W, H);
      const proj = (lon, lat) => { // [x, y, z]: z > 0 on the near side
        const l = (lon - view.lon) * D2R, p = lat * D2R, cp = Math.cos(p), sp = Math.sin(p), cl = Math.cos(l);
        return [cx + R * cp * Math.sin(l), cy - R * (cp0 * sp - sp0 * cp * cl), sp0 * sp + cp0 * cp * cl];
      };
      const limb = (x, y) => { const dx = x - cx, dy = y - cy, n = Math.hypot(dx, dy) || 1; return [cx + dx / n * R, cy + dy / n * R]; };
      const gr = g2.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R);
      gr.addColorStop(0, pal.ocean); gr.addColorStop(1, pal.ocean2);
      g2.beginPath(); g2.arc(cx, cy, R, 0, 7); g2.fillStyle = gr; g2.fill();
      g2.save(); g2.beginPath(); g2.arc(cx, cy, R, 0, 7); g2.clip();
      // graticule every 30 degrees
      g2.strokeStyle = pal.grid; g2.lineWidth = 1; g2.beginPath();
      const line = (pts) => { let pen = false; for (const [lo, la] of pts) { const [x, y, z] = proj(lo, la); if (z > 0) { pen ? g2.lineTo(x, y) : g2.moveTo(x, y); pen = true; } else pen = false; } };
      for (let lo = -180; lo < 180; lo += 30) { const pts = []; for (let la = -90; la <= 90; la += 5) pts.push([lo, la]); line(pts); }
      for (let la = -60; la <= 60; la += 30) { const pts = []; for (let lo = -180; lo <= 180; lo += 5) pts.push([lo, la]); line(pts); }
      g2.stroke();
      const L = land(), T = turn(view.lon, view.lat);
      const coast = new Path2D(), body = new Path2D();
      for (const f of L.land) clipRing(body, coast, f, T, cx, cy, R);
      g2.fillStyle = pal.land; g2.fill(body); g2.strokeStyle = pal.coast; g2.lineWidth = 0.8; g2.stroke(coast);
      const pond = new Path2D(), shore = new Path2D();
      for (const f of L.lakes) clipRing(pond, shore, f, T, cx, cy, R);
      g2.fillStyle = pal.ocean; g2.fill(pond);
      g2.beginPath();
      for (const f of L.borders) {
        let pen = false;
        for (let i = 0; i < f.length; i += 2) { const [x, y, z] = proj(f[i], f[i + 1]); if (z > 0) { pen ? g2.lineTo(x, y) : g2.moveTo(x, y); pen = true; } else pen = false; }
      }
      g2.strokeStyle = pal.border; g2.lineWidth = 0.6; g2.stroke();
      g2.restore();
      g2.beginPath(); g2.arc(cx, cy, R, 0, 7); g2.strokeStyle = pal.limb; g2.lineWidth = 1.5; g2.stroke();

      // dots: the big ones first so the small ones stay on top
      shown = [];
      const cs = Math.min(1.8, 0.75 + 0.25 * S);
      for (const p of places) {
        const n = vis(p);
        if (!n) continue;
        const [x, y, z] = proj(p.lon, p.lat);
        if (z <= 0.02 || x < -40 || y < -40 || x > W + 40 || y > H + 40) continue;
        shown.push({ p, x, y, n, r: Math.min(30, (3.5 + 2.4 * Math.sqrt(n))) * cs });
      }
      shown.sort((a, b) => (a.p === sel) - (b.p === sel) || b.n - a.n);
      for (const d of shown) {
        const { p, x, y, r } = d, n = d.n;
        let a = -Math.PI / 2;
        g2.lineWidth = 1;
        const parts = p.n.map((c, i) => (on[i] ? c : 0));
        const lit = parts.filter((c) => c).length;
        if (lit === 1) { g2.beginPath(); g2.arc(x, y, r, 0, 7); g2.fillStyle = TIERS[parts.findIndex((c) => c)].color; g2.fill(); }
        else for (let i = 0; i < 4; i++) {
          if (!parts[i]) continue;
          const b = a + parts[i] / n * Math.PI * 2;
          g2.beginPath(); g2.moveTo(x, y); g2.arc(x, y, r, a, b); g2.closePath(); g2.fillStyle = TIERS[i].color; g2.fill();
          a = b;
        }
        g2.beginPath(); g2.arc(x, y, r, 0, 7);
        g2.strokeStyle = p === sel ? pal.ink : "rgba(255,255,255,.85)"; g2.lineWidth = p === sel ? 3 : 1.4;
        if (p.prec !== "town") g2.setLineDash([3, 3]); g2.stroke(); g2.setLineDash([]);
        if (p === sel) { g2.beginPath(); g2.arc(x, y, r + 4, 0, 7); g2.strokeStyle = pal.ink; g2.lineWidth = 1; g2.stroke(); }
      }
      // names: the open place and, once zoomed in, the biggest places that fit
      g2.font = "600 12px system-ui, -apple-system, sans-serif"; g2.textBaseline = "middle"; g2.textAlign = "left";
      const boxes = [];
      const label = (d, force) => {
        const t = d.p.lab + " \u00b7 " + d.n, w = g2.measureText(t).width + 8, y = d.y - 1;
        const right = [d.x + d.r + 4, y - 9, d.x + d.r + 4 + w, y + 9], left = [d.x - d.r - 4 - w, y - 9, d.x - d.r - 4, y + 9];
        const free = (b) => b[0] >= 0 && b[2] <= W && !boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
        const box = free(right) ? right : free(left) ? left : force ? right : null;
        if (!box) return false;
        boxes.push(box);
        g2.fillStyle = pal.halo; g2.fillRect(box[0], box[1], box[2] - box[0], 18);
        g2.fillStyle = pal.ink; g2.fillText(t, box[0] + 4, y);
        return true;
      };
      if (sel) { const d = shown.find((s) => s.p === sel); if (d) label(d, true); }
      if (S >= 2.5) { let k = 0; for (const d of shown) if (d.p !== sel && k < 14 && label(d, false)) k++; }
    }

    function frame() {
      if (!alive()) return;
      const now = performance.now();
      if (anim) {
        const k = Math.min(1, (now - anim.t0) / anim.ms), e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        view.lon = anim.from.lon + anim.dl * e; view.lat = anim.from.lat + (anim.to.lat - anim.from.lat) * e; view.scale = anim.from.scale + (anim.to.scale - anim.from.scale) * e;
        if (k >= 1) anim = null;
        dirty = true;
      } else if (vel) {
        view.lon -= vel[0]; view.lat = Math.max(-85, Math.min(85, view.lat + vel[1]));
        vel[0] *= 0.94; vel[1] *= 0.94;
        if (Math.hypot(vel[0], vel[1]) < 0.02) vel = null;
        dirty = true;
      }
      if (dirty) { dirty = false; draw(); }
      requestAnimationFrame(frame);
    }
    function flyTo(to, ms) {
      let dl = ((((to.lon - view.lon + 540) % 360) + 360) % 360) - 180; // the short way round, however far the globe has been turned
      anim = { t0: performance.now(), ms: ms || 700, from: { lon: view.lon, lat: view.lat, scale: view.scale }, to, dl };
      vel = null;
    }

    // touch and mouse: one pointer turns the globe, two zoom it, a quick small touch is a tap on a dot
    const ptr = new Map();
    let down = null, pinch = null;
    const radius = () => Math.min(W, H) / 2 * 0.93 * view.scale;
    canvas.addEventListener("pointerdown", (e) => {
      canvas.setPointerCapture(e.pointerId);
      ptr.set(e.pointerId, [e.clientX, e.clientY]);
      anim = null; vel = null;
      if (ptr.size === 1) down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0, lx: e.clientX, ly: e.clientY, lt: performance.now() };
      else { down = null; const [a, b] = [...ptr.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: view.scale }; }
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!ptr.has(e.pointerId)) return;
      ptr.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptr.size >= 2 && pinch) {
        const [a, b] = [...ptr.values()];
        view.scale = Math.max(0.8, Math.min(12, pinch.s * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d));
        dirty = true; return;
      }
      if (!down) return;
      const dx = e.clientX - down.lx, dy = e.clientY - down.ly, k = 1 / radius() / D2R;
      down.moved += Math.abs(dx) + Math.abs(dy);
      view.lon -= dx * k; view.lat = Math.max(-85, Math.min(85, view.lat + dy * k));
      const dt = Math.max(1, performance.now() - down.lt);
      down.vx = dx * k * 16 / dt; down.vy = dy * k * 16 / dt; down.lx = e.clientX; down.ly = e.clientY; down.lt = performance.now();
      dirty = true;
    });
    const up = (e) => {
      ptr.delete(e.pointerId);
      if (ptr.size < 2) pinch = null;
      if (!down || ptr.size) return;
      const d = down; down = null;
      if (d.moved < 8 && performance.now() - d.t < 600) { tap(e.clientX, e.clientY); return; }
      if (e.type === "pointerup" && performance.now() - d.lt < 80 && Math.hypot(d.vx || 0, d.vy || 0) > 0.05) vel = [d.vx || 0, d.vy || 0]; // the same way the finger was moving: lon falls as the finger goes right
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      view.scale = Math.max(0.8, Math.min(12, view.scale * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))));
      dirty = true;
    }, { passive: false });

    function tap(cx, cy) {
      const r = canvas.getBoundingClientRect(), x = cx - r.left, y = cy - r.top;
      let best = null, bd = 1e9;
      for (const d of shown) { const dist = Math.hypot(d.x - x, d.y - y) - d.r; if (dist < 14 && dist < bd) { bd = dist; best = d; } }
      choose(best ? best.p : null, false);
    }

    // the side panel: the open place's people, or the list of places
    const isLive = (id) => /living/i.test(I[id].d || ""); // the living are named at their place like the rest (their own page shows only "living" for dates)
    const who = (id) => {
      const c = I[id], g = geo[id];
      const kin = ctx.kin(id), how = g[4] === "r" ? "last known home" : g[4] === "w" ? "born here, the only place known" : KIND[g[4]];
      return '<li><span class="gl-sw" style="background:' + TIERS[tierOf(id)].color + '" title="' + esc(TIERS[tierOf(id)].name) + '"></span>' +
        '<a href="#p=' + id + '">' + esc(c.n) + '</a> <span class="d">' + esc((typeof Viz !== "undefined" ? Viz : require("./viz_kit.js")).sayDates(c.d)) + "</span>" +
        '<span class="gl-how">' + esc(kin ? kin + " · " + how : how) + "</span></li>";
    };
    function showPanel(all) {
      if (sel) {
        const all0 = sel.ids.filter((id) => on[tierOf(id)]), nLive = all0.filter(isLive).length;
        const ids = all0.slice().sort((a, b) => tierOf(a) - tierOf(b) || (I[a].n < I[b].n ? -1 : 1));
        const cap = all ? ids.length : 60;
        panel.innerHTML = '<button type="button" class="gl-back">All places</button><h2>' + esc(sel.lab) + "</h2>" +
          '<p class="note">' + all0.length + (all0.length === 1 ? " person" : " people") + (nLive ? ", " + nLive + " of them living" : "") + (sel.prec === "town" ? "" : "; only the " + (sel.prec === "country" ? "country" : "county, province or state") + " is known, so the dot sits in its middle") + ".</p>" +
          '<ul class="gl-list">' + ids.slice(0, cap).map(who).join("") + "</ul>" +
          (ids.length > cap ? '<button type="button" class="gl-more">Show all ' + ids.length + "</button>" : "");
        panel.querySelector(".gl-back").onclick = () => choose(null, false);
        const m = panel.querySelector(".gl-more"); if (m) m.onclick = () => showPanel(true);
      } else {
        const list = places.filter((p) => vis(p)).sort((a, b) => vis(b) - vis(a) || (a.lab < b.lab ? -1 : 1));
        const cap = all ? list.length : 25, top = list.length ? vis(list[0]) : 1;
        panel.innerHTML = "<h2>" + total() + " people in " + list.length + " places</h2>" +
          '<ol class="gl-places">' + list.slice(0, cap).map((p, i) => '<li><button type="button" data-i="' + places.indexOf(p) + '"><span class="gl-bar" style="width:' + Math.max(4, vis(p) / top * 100) + '%"></span><span class="gl-pn">' + esc(p.lab) + '</span><span class="gl-pc">' + vis(p) + "</span></button></li>").join("") + "</ol>" +
          (list.length > cap ? '<button type="button" class="gl-more">Show all ' + list.length + " places</button>" : "");
        for (const b of panel.querySelectorAll("button[data-i]")) b.onclick = () => choose(places[+b.dataset.i], true);
        const m = panel.querySelector(".gl-more"); if (m) m.onclick = () => showPanel(true);
      }
    }
    function choose(p, fly) {
      sel = p;
      showPanel(false);
      if (p && fly) flyTo({ lon: p.lon, lat: Math.max(-70, Math.min(70, p.lat)), scale: Math.max(view.scale, 2.2) }, 800);
      memory = { home, view, sel: sel && [sel.lat, sel.lon, sel.lab] };
      dirty = true;
      if (sel && window.matchMedia("(max-width: 899px)").matches) { // the list is below the globe: bring its heading into view, keeping the globe's lower part
        const top = panel.getBoundingClientRect().top;
        if (top > innerHeight - 140) window.scrollBy({ top: top - Math.round(innerHeight * 0.55) });
      }
    }

    legend.innerHTML = TIERS.map((t, i) => '<button type="button" class="gl-chip" aria-pressed="true" data-t="' + i + '" title="' + esc(t.hint) + '"><span class="gl-sw" style="background:' + t.color + '"></span>' + esc(t.name) + " <b>" + tierTotals[i] + "</b></button>").join("") +
      '<span class="gl-dash">Dashed edge: only the county, province or country is known.</span>';
    for (const b of legend.querySelectorAll(".gl-chip")) b.onclick = () => {
      const i = +b.dataset.t; on[i] = !on[i];
      b.setAttribute("aria-pressed", on[i]);
      if (sel && !vis(sel)) sel = null;
      showPanel(false); dirty = true;
    };
    el.querySelector(".gl-reset").onclick = () => { choose(null, false); flyTo(home0, 700); };

    setSize();
    if (fresh) { view.lon -= 40; view.scale = 0.9; flyTo(home0, 1100); }
    showPanel(false);
    requestAnimationFrame(frame);
    new MutationObserver(() => { dirty = true; }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }

  const api = { render, view: () => memory && memory.view, prepare, clipRing, turn, holds, land };
  if (typeof window !== "undefined") window.Globe = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
