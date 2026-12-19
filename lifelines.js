"use strict";
// Lifelines that merge and branch (#viz=lifelines), after TimeNets (Kim et al., UW): time runs left to right and every person is one
// horizontal line from birth to death. When two people marry their lines slide together and run side by side; each child drops off the
// couple's line in the year of birth and carries on as a line of their own. The view is one family at a time: the focus person, the
// ancestors back N generations, the descendants down N, and a breadth of relatives (siblings, then aunts and uncles, then their
// children). Tapping a line centres the view on that person; tapping the centred person opens their page (#p=).
// Built in the browser from the reader's own decrypted index (state.idx), so a share link only ever shows its own people; nothing is
// stored or sent. Years come from each card's dates line (Families.span). A card has no marriage year, so the lines meet in the year
// before the first child (or 24 years after the later birth when there are no children). A line with no birth or death year begins or
// ends softly at an estimate taken from relatives. A living person has no year on the card: the line fades in from the index's birth year rounded
// to 5 (c.b, never shown as text), and runs to now.
// Pure part: Lifelines.model(idx, focus, {up, down, rel}); drawing: Lifelines.show(view, idx, homeId).
const Lifelines = (function () {
  const F = typeof Families !== "undefined" ? Families : require("./families.js");
  const NOW = new Date().getFullYear();
  const GEN = 28;           // years from a parent's birth to a child's birth, when only one is known
  const MARRY = 24;         // years after the later birth that a couple with no children are taken to marry
  const LIFE = 55;          // length of a line whose death is unknown
  const MAXP = 90;          // most people drawn: relatives beyond this are left out
  const LIM = { up: [1, 6], down: [0, 4], rel: [0, 3] };
  const view = { focus: null, up: 4, down: 1, rel: 1 }; // kept while the reader comes back to the page
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const real = (I, x) => x && x !== "?" && I[x] ? x : null;
  const clamp = (v, k) => Math.max(LIM[k][0], Math.min(LIM[k][1], v | 0));
  const kidsOf = (I, p) => (I[p].fams || []).flatMap((f) => f[1] || []).filter((k) => real(I, k));

  // the people to draw, {id -> role}: "f" focus, "l" direct line (ancestors, descendants and their spouses), "r" relatives
  function pick(I, focus, o) {
    const role = new Map();
    const add = (id, r) => { if (id && !role.has(id) && (r !== "r" || role.size < MAXP)) role.set(id, r); return role.get(id) === r; };
    add(focus, "f");
    let level = [focus];
    const rows = [[focus]];
    for (let g = 0; g < o.up; g++) {  // ancestors, one generation at a time
      const next = [];
      for (const x of level) for (const p of [I[x].fa, I[x].mo]) if (real(I, p) && add(p, "l")) next.push(p);
      if (!next.length) break;
      rows.push(next); level = next;
    }
    let down = [focus];
    for (let g = 0; g < o.down; g++) {  // descendants
      const next = [];
      for (const x of down) for (const k of kidsOf(I, x)) if (add(k, "l")) next.push(k);
      down = next;
    }
    const sibs = (x) => [...new Set([I[x].fa, I[x].mo].filter((p) => real(I, p)).flatMap((p) => kidsOf(I, p)))].filter((k) => k !== x);
    const added = [];
    rows.forEach((r, g) => { if (o.rel >= (g === 0 ? 1 : 2)) for (const x of r) for (const s of sibs(x)) if (add(s, "r")) added.push(s); });
    if (o.rel >= 3) for (const s of added) for (const k of kidsOf(I, s)) add(k, "r");
    for (const x of [...role.keys()]) for (const f of I[x].fams || []) if (real(I, f[0])) add(f[0], role.get(x) === "r" ? "r" : "l"); // spouses
    return role;
  }

  // birth and death years for each person drawn, from the card or else estimated from relatives; living people get a rounded estimate
  function years(I, ids) {
    const info = new Map();
    for (const id of ids) {
      const c = I[id], s = F.span(c.d), living = /^living$/i.test(String(c.d || "").trim());
      const diedOnly = !!s && /^d\./.test(String(c.d).trim());  // "d. 1950": no birth year
      info.set(id, { id, n: c.n, d: c.d || "", living, from: s && !diedOnly ? s.from : living && c.b ? c.b : null, to: s ? s.to : living ? NOW : null,
        fromEst: !s || living || diedOnly, toEst: !!(s && s.guess) || (!s && !living), known: !!s && !living });
    }
    const set = new Set(ids), at = (x) => (info.get(x) || {}).from;
    const around = (id) => {
      const c = I[id], f = [];
      for (const p of [c.fa, c.mo]) if (real(I, p) && at(p) != null) f.push(at(p) + GEN);
      const k = kidsOf(I, id).map(at).filter((v) => v != null && v !== undefined);
      if (k.length) f.push(Math.min(...k) - GEN);
      return f.length ? f.reduce((a, b) => a + b) / f.length : null;
    };
    for (let pass = 0; pass < 6; pass++) {
      for (const x of info.values()) {
        if (x.from != null) continue;
        let e = around(x.id);
        if (e == null) { // a spouse or a sibling of about the same age
          const sp = (I[x.id].fams || []).map((f) => at(f[0])).filter((v) => v != null);
          const sb = [I[x.id].fa, I[x.id].mo].filter((p) => real(I, p)).flatMap((p) => kidsOf(I, p)).map(at).filter((v) => v != null);
          const all = sp.concat(sb);
          if (all.length) e = all.reduce((a, b) => a + b) / all.length;
        }
        if (e != null) x.from = Math.round(e);
      }
    }
    const fb = [...info.values()].map((x) => x.from).filter((v) => v != null);
    const mid = fb.length ? Math.round(fb.reduce((a, b) => a + b) / fb.length) : NOW - 60;
    for (const x of info.values()) {
      if (x.from == null) x.from = mid;
      if (x.living) x.from = Math.min(Math.round(x.from / 5) * 5, NOW - 1);  // the index gives living people's years rounded to 5 (c.b); never shown
      if (x.to == null) x.to = Math.min(x.from + LIFE, NOW);
      if (x.to < x.from) x.from = x.to - LIFE;
      if (x.to === x.from) x.to += 0.5;  // a one-year life (d. 1950 only) still has a length
    }
    return info;
  }

  // couples: who a child belongs to (the parents in the picture) and when each pair's lines run together
  function units(I, info) {
    const U = new Map();
    const unit = (a, b) => {
      const k = a && b ? [a, b].sort().join("+") : a || b;
      if (!U.has(k)) U.set(k, { k, a, b, kids: [] });
      return U.get(k);
    };
    for (const id of info.keys()) {
      const fa = info.has(real(I, I[id].fa)) ? I[id].fa : null, mo = info.has(real(I, I[id].mo)) ? I[id].mo : null;
      if (fa || mo) unit(fa, mo).kids.push(id);
      for (const f of I[id].fams || []) if (real(I, f[0]) && info.has(f[0]) && f[0] > id) unit(id, f[0]);
    }
    for (const u of U.values()) {
      u.kids.sort((x, y) => info.get(x).from - info.get(y).from);
      if (!u.a || !u.b) continue;
      const A = info.get(u.a), B = info.get(u.b);
      let m0 = u.kids.length ? info.get(u.kids[0]).from - 1 : Math.max(A.from, B.from) + MARRY;
      m0 = Math.max(m0, A.from, B.from);
      let m1 = Math.min(A.to, B.to);
      if (u.kids.length) m1 = Math.max(m1, Math.min(info.get(u.kids[u.kids.length - 1]).from, Math.max(A.to, B.to)));
      u.m0 = m0; u.m1 = Math.min(m1, NOW);
      u.merge = u.m1 - u.m0 >= 2;
    }
    for (const id of info.keys()) { // a person with several partners: the earlier marriage ends where the next begins
      const mine = [...U.values()].filter((u) => u.merge && (u.a === id || u.b === id)).sort((x, y) => x.m0 - y.m0);
      for (let i = 0; i + 1 < mine.length; i++) if (mine[i].m1 > mine[i + 1].m0) { mine[i].m1 = mine[i + 1].m0; mine[i].merge = mine[i].m1 - mine[i].m0 >= 2; }
    }
    return [...U.values()];
  }

  // Lanes laid out as a pedigree. A(x) is x's brothers and sisters in a block, with x's father's lanes (his own ancestors, laid out the same
  // way) above the block and x's mother's below it. So the father's side of the family is the top half and the mother's the bottom,
  // each couple's parents sit next to their children, and aunts and uncles sit beside their parents. A couple with children has an empty
  // lane in the middle of the children's block: that is where their lines run together, so children drop only a lane or two.
  // The couple's children are placed with the earliest at the outer edges, so no drop crosses an older brother's line.
  function lanes(I, info, us, focus) {
    const placed = new Set(), anc = new Set([focus]);
    for (let q = [focus]; q.length;) for (const x of q.splice(0)) for (const p of [I[x].fa, I[x].mo]) if (info.has(p) && !anc.has(p)) { anc.add(p); q.push(p); }
    const kidUnit = new Map();  // person -> the unit they are a child of (the one with both parents first)
    for (const u of us) for (const k of u.kids) if (!kidUnit.has(k) || (u.a && u.b)) kidUnit.set(k, u);
    const byBirth = (a, b) => info.get(a).from - info.get(b).from || (a < b ? -1 : 1);
    const partners = (x) => (I[x].fams || []).map((f) => f[0]).filter((s) => info.has(s) && !placed.has(s) && !anc.has(s));
    const entry = (x) => {  // x, then their partners that are not in the pedigree, then (for people off the direct line) their children
      if (placed.has(x)) return [];
      placed.add(x);
      const out = [x];
      for (const s of partners(x)) out.push(...entry(s));
      if (x === focus || !anc.has(x)) for (const k of kidsOf(I, x).filter((k) => info.has(k)).sort(byBirth)) out.push(...entry(k));
      return out;
    };
    const A = (x) => {
      if (placed.has(x)) return [];
      const u = kidUnit.get(x), p1 = u && u.a, p2 = u && u.b;
      const up = p1 ? A(p1) : [];
      let kids = [x];
      if (u) {
        const all = new Set(u.kids);
        for (const v of us) if (v !== u && ((v.a && (v.a === u.a || v.a === u.b)) || (v.b && (v.b === u.a || v.b === u.b)))) for (const k of v.kids) all.add(k);
        kids = [...all].sort(byBirth);
      }
      const main = u && u.a && u.b ? kids.filter((k) => u.kids.includes(k)) : [], rest = kids.filter((k) => !main.includes(k));
      const top = [], bot = [];
      main.forEach((k, i) => (i % 2 ? bot : top).push(k));  // earliest outermost; the latest nearest the couple's own lane
      const block = [];
      for (const k of top) block.push(...entry(k));
      if (main.length) block.push({ spacer: u });
      for (const k of bot.reverse()) block.push(...entry(k));
      for (const k of rest) block.push(...entry(k));
      const down = p2 ? A(p2) : [];
      return up.concat(block, down);
    };
    const seq = A(focus);
    for (const id of info.keys()) if (!placed.has(id)) seq.push(...entry(id));
    seq.forEach((it, i) => { if (typeof it === "string") info.get(it).lane = i; else it.spacer.y = i; });
    for (const u of us) if (u.y == null) { const l = [u.a, u.b].filter(Boolean).map((x) => info.get(x).lane); u.y = l.reduce((a, b) => a + b) / l.length; }
    return seq.length;
  }

  // crossings: places where a join, a leave or a drop (a vertical stretch) cuts across another person's or couple's horizontal line
  function crossings(M) {
    const h = [], v = [];
    const byId = new Map(M.people.map((p) => [p.id, p]));
    for (const p of M.people) {
      let from = p.from;
      for (const u of M.units.filter((u) => u.merge && (u.a === p.id || u.b === p.id)).sort((a, b) => a.m0 - b.m0)) {
        if (u.m0 > from) h.push({ y: p.lane, x0: from, x1: u.m0 });
        v.push({ x: u.m0, y0: p.lane, y1: u.y });
        if (u.m1 < p.to) v.push({ x: u.m1, y0: u.y, y1: p.lane });
        from = Math.max(from, u.m1);
      }
      if (p.to > from) h.push({ y: p.lane, x0: from, x1: p.to });
    }
    for (const u of M.units) {
      if (u.merge) h.push({ y: u.y, x0: u.m0, x1: u.m1 });
      for (const k of u.kids) v.push({ x: byId.get(k).from, y0: u.y, y1: byId.get(k).lane });
    }
    let n = 0;
    for (const s of v) {
      const lo = Math.min(s.y0, s.y1) + 1e-6, hi = Math.max(s.y0, s.y1) - 1e-6;
      for (const l of h) if (l.y > lo && l.y < hi && s.x > l.x0 && s.x < l.x1) n++;
    }
    return n;
  }

  // everything the drawing needs: {people, units, from, to, focus}; people have lane, from, to, estimates, role
  function model(idx, focus, o) {
    o = Object.assign({}, { up: view.up, down: view.down, rel: view.rel }, o || {});
    const I = idx || {};
    if (!I[focus]) return null;
    const role = pick(I, focus, o), info = years(I, [...role.keys()]);
    for (const [id, r] of role) info.get(id).role = r;
    const us = units(I, info);
    const rows = lanes(I, info, us, focus);
    const people = [...info.values()].sort((a, b) => a.lane - b.lane);
    return { people, units: us, focus, from: Math.min(...people.map((p) => p.from)), to: NOW, rows, count: people.length };
  }

  // ---- drawing ----
  const NS = "http://www.w3.org/2000/svg";
  function axisStep(span) { return span > 260 ? 50 : span > 110 ? 25 : span > 50 ? 10 : 5; }
  const yearsOf = (p) => (p.known || (!p.living && p.d && !/unknown/i.test(p.d)) ? p.d : "");

  function draw(root, M, idx) {
    const W = Math.max(300, Math.floor(root.clientWidth || 360)), narrow = W < 600;
    const ROW = narrow ? 24 : 26, FS = narrow ? 11.5 : 12.5, TOP = 22, BOT = 22, PADL = 8, PADR = narrow ? 24 : 34;
    const H = TOP + M.rows * ROW + BOT;
    const lo = Math.floor((M.from - 4) / 5) * 5, hi = NOW + 2;
    const X = (y) => PADL + (y - lo) / (hi - lo) * (W - PADL - PADR);
    const Y = (lane) => TOP + lane * ROW + ROW - 7;
    const byId = new Map(M.people.map((p) => [p.id, p]));
    const unitY = (u) => Y(u.y);
    let defs = "", body = "", labels = "", hits = "";
    // time axis: faint rules and years at the top and bottom
    const step = axisStep(hi - lo);
    let axis = "";
    for (let y = Math.ceil(lo / step) * step; y <= NOW; y += step) {
      if (X(NOW) - X(y) < 26) continue;
      const x = X(y).toFixed(1);
      axis += '<line class="ll-rule" x1="' + x + '" x2="' + x + '" y1="' + (TOP - 4) + '" y2="' + (H - BOT + 4) + '"/>' +
        '<text class="ll-yr" x="' + x + '" y="12" text-anchor="middle">' + y + "</text><text class=\"ll-yr\" x=\"" + x + '" y="' + (H - 6) + '" text-anchor="middle">' + y + "</text>";
    }
    axis += '<line class="ll-now" x1="' + X(NOW).toFixed(1) + '" x2="' + X(NOW).toFixed(1) + '" y1="' + (TOP - 4) + '" y2="' + (H - BOT + 4) + '"/>' +
      '<text class="ll-yr ll-nowt" x="' + X(NOW).toFixed(1) + '" y="12" text-anchor="end">now</text>';
    // each person's path: along their lane, joining the couple's line for each marriage
    const merges = new Map();
    for (const u of M.units) if (u.merge) for (const [id, d] of [[u.a, -1.7], [u.b, 1.7]]) {
      if (!merges.has(id)) merges.set(id, []);
      merges.get(id).push({ u, d });
    }
    let n = 0;
    for (const p of M.people) {
      const y0 = Y(p.lane), xa = X(p.from), xb = Math.max(X(p.to), xa + 3);
      let d = "M" + xa.toFixed(1) + "," + y0.toFixed(1), cx = xa, cy = y0;
      for (const { u, d: off } of (merges.get(p.id) || []).sort((a, b) => a.u.m0 - b.u.m0)) {
        const ym = unitY(u) + off, s = X(Math.max(u.m0, p.from)), e = X(Math.min(u.m1, p.to));
        if (e - s < 3 || s < cx) continue;
        const cl = Math.max(0, Math.min(16, s - cx));
        d += " L" + (s - cl).toFixed(1) + "," + y0.toFixed(1);
        d += cl ? " C" + (s - cl / 2).toFixed(1) + "," + y0.toFixed(1) + " " + (s - cl / 2).toFixed(1) + "," + ym.toFixed(1) + " " + s.toFixed(1) + "," + ym.toFixed(1)
          : " L" + s.toFixed(1) + "," + ym.toFixed(1);
        d += " L" + e.toFixed(1) + "," + ym.toFixed(1);
        cx = e; cy = ym;
        if (xb - e > 18) { d += " C" + (e + 8).toFixed(1) + "," + ym.toFixed(1) + " " + (e + 8).toFixed(1) + "," + y0.toFixed(1) + " " + (e + 16).toFixed(1) + "," + y0.toFixed(1); cx = e + 16; cy = y0; }
      }
      if (xb > cx) d += " L" + xb.toFixed(1) + "," + cy.toFixed(1);
      const soft = (p.fromEst ? 1 : 0) + (p.toEst && !p.living ? 2 : 0);
      let stroke = "";
      if (soft) { // soft ends: a gradient along the line, in page coordinates
        const col = p.id === M.focus ? "var(--accent)" : p.role === "r" ? "var(--muted)" : "var(--ink)", L = Math.max(xb - xa, 1), f = Math.min(0.45, 60 / L), id = "llg" + (n++);
        defs += '<linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="' + xa.toFixed(1) + '" x2="' + xb.toFixed(1) + '" y1="0" y2="0" style="color:' + col + '">' +
          (soft & 1 ? '<stop style="stop-color:currentColor" offset="0" stop-opacity="0"/><stop style="stop-color:currentColor" offset="' + f.toFixed(2) + '" stop-opacity="1"/>' : '<stop style="stop-color:currentColor" offset="0" stop-opacity="1"/>') +
          (soft & 2 ? '<stop style="stop-color:currentColor" offset="' + (1 - f).toFixed(2) + '" stop-opacity="1"/><stop style="stop-color:currentColor" offset="1" stop-opacity="0"/>' : '<stop style="stop-color:currentColor" offset="1" stop-opacity="1"/>') + "</linearGradient>";
        stroke = ' stroke="url(#' + id + ')"';
      }
      const cls = "ll-line r-" + p.role + (p.id === M.focus ? " on" : "");
      body += '<path class="' + cls + '" d="' + d + '"' + stroke + "/>";
      // label on the line: name and years, above the line from its start; moved to the right edge if it would run off
      const dates = p.living ? "" : yearsOf(p);
      const w = (p.n.length + (dates ? dates.length + 1 : 0)) * FS * 0.5;
      const right = xa + 3 + w > W - 4;
      const lx = right ? W - 4 : xa + 3;
      labels += '<text class="ll-lab r-' + p.role + (p.id === M.focus ? " on" : "") + '" x="' + lx.toFixed(1) + '" y="' + (y0 - 4).toFixed(1) + '"' + (right ? ' text-anchor="end"' : "") +
        ">" + esc(p.n) + (dates ? ' <tspan class="ll-dt">' + esc(dates) + "</tspan>" : "") + "</text>";
      const hx = right ? W - 4 - w : xa - 2, hw = Math.max(xb, hx + w + 4) - hx;
      hits += '<rect class="ll-hit" data-id="' + p.id + '" tabindex="0" role="link" aria-label="' + esc(p.n + (dates ? ", " + dates : "")) + '" x="' + hx.toFixed(1) +
        '" y="' + (y0 - ROW + 4).toFixed(1) + '" width="' + hw.toFixed(1) + '" height="' + ROW + '"/>';
    }
    // children drop off the couple's line in the year of their birth
    for (const u of M.units) {
      const ym = unitY(u);
      for (const k of u.kids) {
        const c = byId.get(k), x = X(c.from).toFixed(1), yk = Y(c.lane);
        if (Math.abs(yk - ym) < 1) continue;
        body += '<path class="ll-drop" d="M' + x + "," + ym.toFixed(1) + " V" + yk.toFixed(1) + '"/><circle class="ll-node" cx="' + x + '" cy="' + ym.toFixed(1) + '" r="2"/>';
      }
    }
    root.innerHTML = '<svg class="ll-svg" viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '" role="group" aria-label="Lifelines of the family">' +
      "<defs>" + defs + "</defs>" + axis + body + labels + hits + "</svg>";
    return { Y, ROW, byId };
  }

  function captionHTML(M, idx, home) {
    const f = M.people.find((p) => p.id === M.focus), dates = yearsOf(f);
    return 'Centred on <a href="#p=' + f.id + '">' + esc(f.n) + "</a>" + (dates ? ' <span class="ll-dt">' + esc(dates) + "</span>" : "") +
      (M.focus !== home && idx[home] ? ' · <button type="button" class="ll-home">Back to ' + esc(idx[home].n) + "</button>" : "");
  }

  function show(root, idx, home) {
    document.title = "Lifelines - Family tree";
    const h = location.hash.slice(1).split("&").slice(1);  // viz=lifelines&f=ID&up=4&down=1&rel=1
    const q = {};
    for (const kv of h) { const [k, v] = kv.split("="); q[k] = v; }
    if (q.f && idx[q.f]) view.focus = q.f;
    for (const k of ["up", "down", "rel"]) if (q[k] != null && q[k] !== "") view[k] = clamp(+q[k] || 0, k);
    if (!view.focus || !idx[view.focus]) view.focus = idx[home] ? home : Object.keys(idx)[0];
    root.innerHTML = '<div class="ll"><h1>Lifelines</h1>' +
      '<p class="note">Each person is a line from birth to death, with time running left to right. When two people marry their lines come together and run side by side; a child drops off the couple&rsquo;s line in the year they are born. Marriage years are not recorded, so the lines meet about the first child&rsquo;s birth. A line that fades in or out has no year there, and a living person&rsquo;s line fades in with no birth year and runs to now. Tap a line to centre on that person; tap the centred person again to open their page.</p>' +
      '<div class="ll-ctl" role="group" aria-label="How much to show">' +
      [["up", "Back"], ["down", "Forward"], ["rel", "Relatives"]].map(([k, l]) => '<span class="ll-step" data-k="' + k + '"><span class="ll-l">' + l + '</span><button type="button" data-d="-1" aria-label="Fewer ' + l.toLowerCase() +
        '">&minus;</button><b></b><button type="button" data-d="1" aria-label="More ' + l.toLowerCase() + '">+</button></span>').join("") + "</div>" +
      '<p class="ll-cap"></p><div class="ll-chart"></div><p class="ll-sum note"></p></div>';
    const chart = root.querySelector(".ll-chart"), cap = root.querySelector(".ll-cap"), sum = root.querySelector(".ll-sum");
    let M = null;
    const paint = (scroll) => {
      if (!chart.isConnected) return;
      M = model(idx, view.focus);
      const g = draw(chart, M, idx);
      cap.innerHTML = captionHTML(M, idx, home);
      sum.textContent = M.count + " people" + (M.count >= MAXP ? " (the most drawn: lower Relatives to see the rest)" : "") + ".";
      for (const s of root.querySelectorAll(".ll-step")) {
        const k = s.dataset.k;
        s.querySelector("b").textContent = view[k];
        s.querySelector('[data-d="-1"]').disabled = view[k] <= LIM[k][0];
        s.querySelector('[data-d="1"]').disabled = view[k] >= LIM[k][1];
      }
      history.replaceState(null, "", "#viz=lifelines&f=" + view.focus + "&up=" + view.up + "&down=" + view.down + "&rel=" + view.rel);
      if (scroll) { const f = M.people.find((p) => p.id === view.focus); window.scrollTo({ top: Math.max(0, chart.getBoundingClientRect().top + window.scrollY + g.Y(f.lane) - window.innerHeight * 0.4), behavior: "auto" }); }
    };
    root.querySelector(".ll-ctl").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-d]");
      if (!b) return;
      const k = b.closest(".ll-step").dataset.k;
      view[k] = clamp(view[k] + +b.dataset.d, k);
      paint(false);
    });
    cap.addEventListener("click", (e) => { if (e.target.closest(".ll-home")) { view.focus = home; paint(true); } });
    const pick_ = (el) => {
      const id = el && el.dataset.id;
      if (!id) return;
      if (id === view.focus) { location.hash = "#p=" + id; return; }
      view.focus = id; paint(true);
    };
    chart.addEventListener("click", (e) => pick_(e.target.closest(".ll-hit")));
    chart.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick_(e.target.closest(".ll-hit")); } });
    let w0 = chart.clientWidth;
    const again = () => { if (!chart.isConnected) { window.removeEventListener("resize", again); return; } if (chart.clientWidth !== w0) { w0 = chart.clientWidth; paint(false); } };
    window.addEventListener("resize", again);
    paint(false);
    window.scrollTo(0, 0);
  }

  const api = { show, model, pick, years, crossings, view, LIM };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
