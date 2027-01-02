// The family chart: the person in focus at the centre, parents and grandparents above, spouses beside,
// brothers and sisters on the same row, children below; boxes and elbow lines like the printed charts.
// Boxes are links (#p=<id>), so a tap re-centres and Back works; a box that stays on screen glides to
// its new place. container.onGo(href), when set, is told of a tap on a person's box (the Fit all view closes itself). The chart is a native horizontal scroll area (scrollLeft is the one position): scrollbar, trackpad, shift-wheel and touch work natively, and a mouse drag just sets scrollLeft. Exposes window.FamilyChart.
"use strict";
(function () {
  const SVGNS = "http://www.w3.org/2000/svg";
  const { esc: escH } = typeof Viz !== "undefined" ? Viz : require("./viz_kit.js");
  let els = new Map(); // key -> box element, kept between draws so boxes can move
  let root = null;

  function dims() {
    const narrow = window.matchMedia("(max-width: 600px)").matches;
    return narrow ? { W: 116, H: 76, GX: 10, GY: 34 } : { W: 158, H: 84, GX: 16, GY: 42 };
  }

  // the word on a box whose tie is not an ordinary birth ("Adoptive father", "Half-sister", "Stepson"), as add()'s extra; null for all others
  function labels(idx, F) {
    const vis = (id) => id && id !== "?" && idx[id], rel = (w) => (w ? { rel: w } : null);
    return {
      relUp: (kind, p) => (kind ? rel(Kin.parentWord(kind, vis(p) ? idx[p].x : "")) : null),
      relSib: (s) => (vis(s) && idx[F] ? rel(Kin.siblingWord(idx, F, s)) : null),
      relKid: (k) => { const kind = Kin.linkKind(idx, k, F); return kind ? rel(Kin.childWord(kind, idx[k].x)) : null; },
    };
  }

  // "Whole tree" draws each parent link by how sure it is (opt.sure): the look for each of Kin.sure's numbers, "" = solid
  const LOOK = ["", "", "", "dashed", "dotted", "wavy", "dotted"];
  // the looks on one join of parents and children (ids; null = someone the reader cannot see): arm, each parent's side; trunk, what
  // they share (the surer); kid, each child's own stub (weaker than the trunk only when that child's link is weaker than its siblings')
  function grades(idx, parents, kids) {
    const codes = kids.map((k) => parents.map((p) => (k && p ? Kin.sure(idx, k, p) : 0)));
    const surest = (a) => Math.min(7, ...a.filter(Boolean)) % 7;
    const arm = parents.map((p, i) => surest(codes.map((c) => c[i]))), trunk = surest(arm);
    const kid = codes.map((c) => Math.max(trunk, ...c.filter((x, i) => x > arm[i])));
    return { arm: arm.map((c) => LOOK[c]), trunk: LOOK[trunk], kid: kid.map((c) => LOOK[c]) };
  }
  const line = (lines, d, look) => lines.push(look ? [d, look] : d);
  // SVG has no wavy stroke: the straight runs of a path (M, H, V) drawn again as small waves
  function wavy(d) {
    let x = 0, y = 0;
    return d.replace(/([MHV])([^MHV]+)/g, (all, c, v) => {
      const n = v.trim().split(/\s+/).map(Number);
      if (c === "M") { [x, y] = n; return all; }
      const len = n[0] - (c === "H" ? x : y), k = Math.max(1, Math.round(Math.abs(len) / 5)), step = len / k;
      if (c === "H") x = n[0]; else y = n[0];
      let out = "";
      for (let i = 0; len && i < k; i++) { const a = i % 2 ? 4 : -4; out += c === "H" ? "q" + step / 2 + " " + a + " " + step + " 0" : "q" + a + " " + step / 2 + " 0 " + step; }
      return out;
    });
  }

  // idx: {id: {n, d, pl, s, x, fa, mo, fams: [[spouse, [kids], couple type?]]}}; "?" = a relative the reader cannot see, "" = unknown
  // hOf(row) = that row's height (the tallest box in it, measured by draw)
  function layout(idx, F, opt, hOf) {
    const { W, H, GX, GY } = dims();
    const S = W + GX;
    const Y = (r) => { let y = 0; if (r > 0) for (let q = 0; q < r; q++) y += hOf(q) + GY; else for (let q = r; q < 0; q++) y -= hOf(q) + GY; return y; };
    const items = [], lines = [];
    const count = {};
    let hid = 0;
    const vis = (id) => id && id !== "?" && idx[id];
    const add = (id, x, r, cls, extra) => {
      const k = id ? id + "#" + (count[id] = (count[id] || 0) + 1) : "?" + hid++;
      const it = Object.assign({ key: k, id, x, r, y: Y(r), h: hOf(r), cls }, extra || {});
      items.push(it);
      return it;
    };
    const mid = (it) => it.y + it.h / 2;
    // elbow lines from a couple (or a parent) to children; from.d is the couple's own line. With opt.sure each parent's side of the
    // join carries that parent's look: where the two differ, each runs down beside the other to the children's bar
    const drop = (from, kids, toY) => {
      const bar = toY - GY / 2, xs = kids.map((k) => k.x), x = from.x;
      const span = "M" + Math.min(x, ...xs) + " " + bar + "H" + Math.max(x, ...xs), stub = (at) => "M" + at + " " + bar + "V" + toY;
      if (!opt.sure) { if (from.d) lines.push(from.d); lines.push("M" + x + " " + from.y + "V" + bar + span + xs.map(stub).join("")); return; }
      const g = grades(idx, from.of.map((p) => p.id), kids.map((k) => k.id));
      if (g.arm.every((a) => a === g.arm[0])) {
        if (from.d) line(lines, from.d, g.trunk);
        line(lines, "M" + x + " " + from.y + "V" + bar, g.trunk);
      } else {
        from.of.forEach((p, i) => {
          const side = p.x < x ? -1 : 1, sx = x + 3 * side;
          const start = from.up ? "M" + p.x + " " + p.y + "V" + from.y : "M" + (p.x - side * W / 2) + " " + from.y;
          line(lines, start + "H" + sx + "V" + bar + "H" + x, g.arm[i]);
        });
      }
      line(lines, span, g.trunk);
      xs.forEach((at, j) => line(lines, stub(at), g.kid[j]));
    };
    const couple = (a, b, up) => { // the line joining two partners at mid height (or over the top when apart), and where children hang from it
      const [l, r] = a.x < b.x ? [a, b] : [b, a];
      const y = up ? l.y - 8 : mid(l);
      const d = up ? "M" + l.x + " " + l.y + "V" + y + "H" + r.x + "V" + l.y : "M" + (l.x + W / 2) + " " + y + "H" + (r.x - W / 2);
      return { x: (l.x + r.x) / 2, y, d, up, of: [a, b] };
    };
    const { relUp, relSib, relKid } = labels(idx, F);
    const housed = (id) => (vis(id) ? Kin.household(idx, id) : []); // [[parent, kind]]: an adoptive parent stands in for one the tree lacks, and says so
    const parentsOf = (id) => housed(id).map((x) => x[0]);
    const width = (id, k) => {
      if (k >= opt.up) return S;
      const ps = parentsOf(id);
      return ps.length ? Math.max(S, ps.reduce((a, p) => a + width(p, k + 1), 0)) : S;
    };
    // ancestors, each couple centred over their child; returns the line start for the child below
    const placeUp = (id, k, cx) => {
      const hs = k < opt.up ? housed(id) : [], ps = hs.map((x) => x[0]);
      if (!ps.length) return null;
      const ws = ps.map((p) => width(p, k + 1));
      let x = cx - ws.reduce((a, b) => a + b, 0) / 2;
      const boxes = ps.map((p, i) => {
        const bx = x + ws[i] / 2;
        x += ws[i];
        const b = add(vis(p) ? p : null, bx, -(k + 1), vis(p) ? "" : "faint", relUp(hs[i][1], p));
        const from = placeUp(p, k + 1, bx);
        if (from) drop(from, [b], b.y);
        return b;
      });
      return boxes.length === 2 ? couple(boxes[0], boxes[1]) : { x: boxes[0].x, y: boxes[0].y + boxes[0].h, of: boxes };
    };

    const f = idx[F];
    const me = add(F, 0, 0, "focus");
    const from = placeUp(F, 0, 0);
    // brothers and sisters: the parents' family that holds F, in birth order, to the left; spouses to the right
    let sibs = [];
    for (const p of parentsOf(F)) {
      if (!vis(p)) continue;
      const fam = idx[p].fams.find((fm) => fm[1].includes(F));
      if (fam) { sibs = fam[1].filter((x) => x !== F); break; }
    }
    const row = [me];
    const fams = f.fams;
    let right = 1;
    // a couple that is not an ordinary marriage (fm[2]: 1 partners, 2 a former spouse) says so on the spouse's box
    const spBoxes = fams.map((fm) => (fm[0] ? add(vis(fm[0]) ? fm[0] : null, right++ * S, 0, (vis(fm[0]) ? "" : "faint") + " spouse",
      fm[2] ? { rel: Kin.word(fm[2], vis(fm[0]) ? idx[fm[0]].x : "") } : null) : null));
    if (sibs.length && !opt.sibs) {
      row.push(add(null, -S, 0, "chip", { act: "sibs", label: sibs.length === 1 ? "1 brother or sister" : sibs.length + " brothers and sisters" }));
    } else {
      sibs.forEach((s, i) => row.push(add(vis(s) ? s : null, (i - sibs.length) * S, 0, vis(s) ? "sib" : "faint sib", relSib(s))));
    }
    if (from) drop(from, row, 0);
    // children under each couple, families side by side
    let cursor = -Infinity;
    fams.forEach((fm, j) => {
      const kids = fm[1];
      if (!kids.length) return;
      const sb = spBoxes[j];
      const join = sb ? couple(me, sb, Math.abs(sb.x) > S) : { x: 0, y: me.h, of: [me] };
      const shown = kids.filter((k) => vis(k));
      const hidden = kids.length - shown.length;
      const n = shown.length + (hidden ? 1 : 0);
      const start = Math.max(cursor, join.x - (n * S) / 2);
      const boxes = shown.map((k, i) => add(k, start + S / 2 + i * S, 1, "kid", relKid(k)));
      if (hidden) boxes.push(add(null, start + S / 2 + shown.length * S, 1, "faint kid", { label: hidden === 1 ? "a relative" : hidden + " relatives" }));
      cursor = start + n * S;
      drop(join, boxes, Y(1));
    });
    spBoxes.forEach((sb, j) => { if (sb && !fams[j][1].length) lines.push(couple(me, sb, Math.abs(sb.x) > S).d); });
    // the up arrow: one rule for every box, a visible parent of that person is not drawn on this chart
    const drawn = new Set(items.map((i) => i.id).filter((x) => x));
    for (const it of items) it.more = !!it.id && parentsOf(it.id).some((p) => vis(p) && !drawn.has(p));
    return { items, lines, W, H, S };
  }

  // ---- the zoomed-out tree ("Zoom out", "Fit all") ----
  // The chart above gives every generation a row and every ancestor couple the width of all their own ancestors, so a 12-generation tree is
  // 13 times wider than tall: a strip on any screen. The zoomed-out tree is laid out again: generations are columns (the person at the left,
  // their parents in the next column, and so on), a box is as tall as its own text, and subtrees are packed against each other's outlines
  // (Reingold-Tilford), so a short branch slides in beside a long one. A child sits midway between its two parents and each parent is in the
  // column beside the child. The person's brothers and sisters are stacked above them in their column, spouses below, children one column to the
  // left. The box width is the candidate in CP_W that makes the whole tree biggest on the screen it is for.
  const CP_W = [132, 112, 160, 104, 190, 220];
  const CP_GB = 4, CP_GF = 8, CP_GD = 22; // the gap between the two of a couple (and in the person's own column), between couples, between columns
  const CP_LANE = 6, CP_EDGE = 8, CP_CLEAR = 8; // in a gap between columns: from one lane to the next, from a lane to the boxes, along a lane from one family's bar to the next

  // The packed tree keeps every subtree whole, so the dense middle generations are strewn with holes: half of the tallest column is empty.
  // Each ancestor is then drawn towards the middle of the boxes it is joined to (its child, its parents), column by column, back and forth,
  // while the boxes of a column keep their order and a gap (the least-squares fit of that, by pooling adjacent boxes that collide). The two parents of
  // one child stay one under the other and couples stand a little apart, so a column reads as couples. The people at the left do not move. The tree
  // ends up about a third shorter, a child still within a box or two of the middle of its parents.
  function relax(boxes, SW) {
    const n = boxes.length, at = new Map(boxes.map((b, i) => [b, i]));
    const cy = Float64Array.from(boxes, (b) => b.cy), nb = boxes.map(() => []);
    boxes.forEach((b, i) => {
      if (b.col === 1) nb[i].push(b.kid); // a first column box is joined to the person, who stays where they are
      for (const p of b.ps) { nb[i].push(p); nb[at.get(p)].push(b); }
    });
    const fixed = nb.map((l) => l.map((x) => (at.has(x) ? at.get(x) : -1 - x.cy)));
    const cols = new Map();
    boxes.forEach((b, i) => { if (!cols.has(b.col)) cols.set(b.col, []); cols.get(b.col).push(i); });
    const ks = [...cols.keys()].sort((a, b) => a - b);
    for (const k of ks) cols.get(k).sort((a, b) => cy[a] - cy[b]);
    const off = new Float64Array(n), bs = new Float64Array(n), bc = new Float64Array(n);
    for (let sweep = 0; sweep < SW; sweep++) {
      let moved = 0;
      for (const k of sweep % 2 ? ks.slice().reverse() : ks) {
        const a = cols.get(k);
        let top = 0;
        for (let j = 0; j < a.length; j++) {
          const i = a[j];
          const pair = j > 0 && boxes[a[j - 1]].kid === boxes[i].kid;
          off[j] = j ? off[j - 1] + (boxes[a[j - 1]].h + boxes[i].h) / 2 + (pair ? CP_GB : CP_GF) : 0;
          const f = fixed[i];
          let w = 0;
          for (let q = 0; q < f.length; q++) w += f[q] >= 0 ? cy[f[q]] : -1 - f[q];
          bs[top] = (f.length ? w / f.length : cy[i]) - off[j]; bc[top++] = 1;
          let join = pair;
          while (top > 1 && (join || bs[top - 2] / bc[top - 2] > bs[top - 1] / bc[top - 1])) { // a couple, or this box wants to sit above the one before: they share one place
            join = false;
            bs[top - 2] += bs[top - 1]; bc[top - 2] += bc[top - 1]; top--;
          }
        }
        let j = 0;
        for (let t = 0; t < top; t++) for (let c = 0; c < bc[t]; c++, j++) { const y = bs[t] / bc[t] + off[j]; moved = Math.max(moved, Math.abs(y - cy[a[j]])); cy[a[j]] = y; }
      }
      if (moved < 0.5) break;
    }
    boxes.forEach((b, i) => { b.cy = cy[i]; b.y = cy[i] - b.h / 2; });
  }

  // The families in one gap between columns, bars = [{c: the child's middle, lo, hi: the span of the bar, p0, p1: the span of the parents}] from the top
  // down: gives each a lane (.lane, 0 at the left; half lanes are used) and returns how many lanes the gap needs. Boxes pushed off their child make
  // bars that pass each other, and on one lane those ran together into a trunk that read as one person with eight parents. A bar that comes down past
  // the next child goes to the right of that child's bar, one that goes up past the parents before it to the left, so no two lines ever cross.
  function lanes(bars) {
    const n = bars.length, right = bars.map(() => []), left = bars.map(() => []);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = bars[i], b = bars[j];
      if (a.hi + CP_CLEAR <= b.lo) continue;
      const [l, r] = a.p1 - b.c > a.c - b.p0 ? [j, i] : [i, j];
      right[l].push(r); left[r].push(l);
    }
    const depth = (next) => {
      const d = new Array(n).fill(-1);
      const at = (i) => { if (d[i] < 0) { d[i] = 0; d[i] = next[i].reduce((m, q) => Math.max(m, at(q) + 1), 0); } return d[i]; };
      for (let i = 0; i < n; i++) at(i);
      return d;
    };
    const L = depth(left), R = depth(right), N = Math.max(0, ...L) + 1;
    bars.forEach((b, i) => { b.lane = (L[i] + N - 1 - R[i]) / 2; }); // in the middle of the lanes open to it
    return N;
  }

  // desc = {id, cls, label, rel}; hOf(desc) = that box's height at this width. Returns the boxes (x = middle of the box, cy = middle, y = top),
  // the elbow lines, who is joined to whom (links: [child key, parent key]) and the bounds of it all
  function compactLayout(idx, F, opt, W, hOf) {
    const COL = W + CP_GD;
    const vis = (id) => id && id !== "?" && idx[id];
    const housed = (id) => (vis(id) ? Kin.household(idx, id) : []);
    const parentsOf = (id) => housed(id).map((x) => x[0]);
    const { relUp, relSib, relKid } = labels(idx, F);
    const items = [], lines = [], links = [], count = {};
    let hid = 0;
    const add = (id, col, cy, cls, extra) => {
      const k = id ? id + "#" + (count[id] = (count[id] || 0) + 1) : "?" + hid++;
      const h = hOf(Object.assign({ id, cls }, extra || {}));
      const it = Object.assign({ key: k, id, x: col * COL, cy, y: cy - h / 2, w: W, h, col, cls }, extra || {});
      items.push(it);
      return it;
    };
    // the ancestors as a tree of nodes (a person met twice, cousins who married, is a node each time)
    const build = (id, k, path, rel) => {
      const real = vis(id) ? id : null;
      const n = { id: real, k, par: [], cls: k === 0 ? "focus" : real ? "" : "faint", rel };
      n.h = hOf(Object.assign({ id: real, cls: n.cls }, rel));
      if (real && k < opt.up && !path.has(real)) {
        path.add(real);
        for (const [p, kind] of housed(real)) n.par.push(build(p, k + 1, path, relUp(kind, p)));
        path.delete(real);
      }
      return n;
    };
    // the outline of the node's subtree, per generation from the node: the lowest and highest edge, from the node's own middle. The node's
    // parents are set apart just far enough that no generation of the second touches the first, and the node midway between them.
    const pack = (n) => {
      if (!n.par.length) return { lo: [-n.h / 2], hi: [n.h / 2] };
      const cs = n.par.map(pack), off = [0];
      const lo = cs[0].lo.slice(), hi = cs[0].hi.slice();
      for (let i = 1; i < cs.length; i++) {
        const c = cs[i];
        let o = -Infinity;
        for (let l = 0; l < Math.min(hi.length, c.lo.length); l++) o = Math.max(o, hi[l] + CP_GB - c.lo[l]);
        off.push(o);
        for (let l = 0; l < c.lo.length; l++) {
          if (l < lo.length) { lo[l] = Math.min(lo[l], c.lo[l] + o); hi[l] = Math.max(hi[l], c.hi[l] + o); } else { lo.push(c.lo[l] + o); hi.push(c.hi[l] + o); }
        }
      }
      const mid = (off[0] + off[off.length - 1]) / 2;
      n.po = off.map((o) => o - mid);
      return { lo: [-n.h / 2].concat(lo.map((v) => v - mid)), hi: [n.h / 2].concat(hi.map((v) => v - mid)) };
    };
    const root = build(F, 0, new Set());
    pack(root);
    // elbow lines: the children's right edges and the parents' left edges meet on one bar in the gap between their columns. With
    // opt.sure the bar between the two parents is theirs, each part from jy (where the children's side comes in) with its parent's look
    const link = (kids, parents, gx, jy) => {
      const ys = kids.concat(parents).map((i) => i.cy), top = Math.min(...ys), bot = Math.max(...ys);
      const bar = (a, b) => "M" + gx + " " + a + "V" + b;
      const kid = (k) => "M" + (k.x + W / 2) + " " + k.cy + "H" + gx, par = (p) => "H" + (p.x - W / 2);
      if (!opt.sure) { lines.push(bar(top, bot) + kids.map(kid).join("") + parents.map((p) => "M" + gx + " " + p.cy + par(p)).join("")); return; }
      const g = grades(idx, parents.map((p) => p.id), kids.map((k) => k.id));
      const pys = parents.map((p) => p.cy), lo = Math.min(...pys), hi = Math.max(...pys), m = Math.max(lo, Math.min(hi, jy));
      for (const [a, b] of [[top, lo], [hi, bot]]) if (b > a) line(lines, bar(a, b), g.trunk);
      kids.forEach((k, j) => line(lines, kid(k), g.kid[j]));
      parents.forEach((p, i) => line(lines, bar(m, p.cy) + par(p), g.arm[i]));
    };
    const walk = (n, cy) => {
      const it = add(n.id, n.k, cy, n.cls, n.rel);
      it.ps = n.par.map((p, i) => walk(p, cy + n.po[i]));
      for (const p of it.ps) p.kid = it;
      return it;
    };
    const me = walk(root, 0);
    // brothers and sisters: the parents' family that holds F, in birth order from the top, the person after the last of them
    let sibs = [];
    for (const p of parentsOf(F)) {
      if (!vis(p)) continue;
      const fam = idx[p].fams.find((fm) => fm[1].includes(F));
      if (fam) { sibs = fam[1].filter((x) => x !== F); break; }
    }
    let up = -me.h / 2 - CP_GB;
    const sbs = [];
    for (let i = sibs.length - 1; i >= 0; i--) {
      const s = sibs[i], id = vis(s) ? s : null, cls = id ? "sib" : "faint sib";
      const it = add(id, 0, 0, cls, relSib(s));
      it.cy = up - it.h / 2; it.y = it.cy - it.h / 2;
      up -= it.h + CP_GB;
      sbs.unshift(it);
    }
    // spouses below the person; each couple and its children get a bracket in the gap on the left of the column
    let down = me.h / 2 + CP_GB;
    const fams = idx[F].fams.map((fm) => {
      let sp = null;
      if (fm[0]) {
        const id = vis(fm[0]) ? fm[0] : null, rel = fm[2] ? Kin.word(fm[2], id ? idx[id].x : "") : "";
        sp = add(id, 0, 0, (id ? "" : "faint") + " spouse", rel ? { rel } : null);
        sp.cy = down + sp.h / 2; sp.y = down;
        down += sp.h + CP_GB;
      }
      return { fm, sp };
    });
    let cursor = -Infinity;
    fams.forEach(({ fm, sp }, j) => {
      const gx = -W / 2 - 5 - 4 * Math.min(j, 3), couple = sp ? [me, sp] : [me];
      const mid = sp ? (me.cy + sp.cy) / 2 : me.cy;
      const shown = fm[1].filter((k) => vis(k)), hidden = fm[1].length - shown.length;
      const descs = shown.map((k) => Object.assign({ id: k, cls: "kid" }, relKid(k)));
      if (hidden) descs.push({ id: null, cls: "faint kid", label: hidden === 1 ? "a relative" : hidden + " relatives" });
      const kids = descs.map((d) => add(d.id, -1, 0, d.cls, d.label ? { label: d.label } : d.rel ? { rel: d.rel } : null));
      if (!kids.length) { if (sp) lines.push("M" + (-W / 2) + " " + me.cy + "H" + gx + "V" + sp.cy + "H" + (-W / 2)); return; }
      const total = kids.reduce((a, k) => a + k.h, 0) + CP_GB * (kids.length - 1);
      let at = Math.max(cursor, mid - total / 2);
      for (const k of kids) { k.y = at; k.cy = at + k.h / 2; at += k.h + CP_GB; }
      cursor = at;
      link(kids, couple, gx, mid);
      for (const k of kids) links.push([k.key, me.key]);
    });
    if (opt.relax !== false) relax(items.filter((i) => i.col > 0), opt.sweeps || 100);
    // column by column to the right: the families of the gap get their lanes, the gap is as wide as those need, the next column starts after it
    const gaps = [];
    for (const it of items) if (it.ps && it.ps.length) (gaps[it.col] = gaps[it.col] || []).push(it);
    let x = 0;
    gaps.forEach((kids, col) => {
      const bars = kids.map((it) => {
        const p = it.ps.map((q) => q.cy), p0 = Math.min(...p), p1 = Math.max(...p);
        return { it, c: it.cy, p0, p1, lo: Math.min(it.cy, p0), hi: Math.max(it.cy, p1) };
      }).sort((a, b) => a.c - b.c);
      const N = lanes(bars), gap = Math.max(CP_GD, 2 * CP_EDGE + (N - 1) * CP_LANE), from = x + W / 2 + (gap - (N - 1) * CP_LANE) / 2;
      x += W + gap;
      for (const b of bars) {
        for (const p of b.it.ps) p.x = x;
        const below = col ? [b.it] : [me].concat(sbs);
        link(below, b.it.ps, from + b.lane * CP_LANE, b.it.cy);
        for (const k of below) for (const p of b.it.ps) links.push([k.key, p.key]);
      }
    });
    const drawn = new Set(items.map((i) => i.id).filter((x) => x));
    for (const it of items) it.more = !!it.id && parentsOf(it.id).some((p) => vis(p) && !drawn.has(p));
    const minX = Math.min(...items.map((i) => i.x - W / 2)), maxX = Math.max(...items.map((i) => i.x + W / 2));
    const minY = Math.min(...items.map((i) => i.y)), maxY = Math.max(...items.map((i) => i.y + i.h));
    return { items, lines, links, W, minX, maxX, minY, maxY, w: maxX - minX, h: maxY - minY };
  }

  // the layout at the box width that makes the whole tree biggest on the screen opt.compact = {w, h}; .fit is the scale it is shown at (at most 1: a small tree is not blown up)
  function compactFit(idx, F, opt, measure) {
    const v = opt.compact;
    let best = null;
    for (const W of CP_W) {
      const L = compactLayout(idx, F, opt, W, (d) => measure(d, W));
      L.fit = Math.min(1, (v.w - 8) / (L.w + 20), (v.h - 8) / (L.h + 20));
      if (!best || L.fit > best.fit * 1.02) best = L;
    }
    return best;
  }

  // the scale (at most 1) at which a normal layout fits the screen v, and the least at which it is still easy to read
  const PLAIN_MIN = 0.75;
  function plainFit(L, v) {
    const span = (at, size) => Math.max(...L.items.map((i) => at(i) + size(i))) - Math.min(...L.items.map(at));
    const wide = (i) => i.w || L.W;
    return Math.min(1, (v.w - 8) / (span((i) => i.x - wide(i) / 2, wide) + 20), (v.h - 8) / (span((i) => i.y, (i) => i.h) + 20));
  }

  // a box's height at width W: its own text, measured once
  const cpHeights = new Map();
  function cpHeight(idx, meas, d, W) {
    const html = cpHTML(idx, d), st = d.id && idx[d.id] && idx[d.id].s ? " st" : "", key = d.cls + st + "|" + W + "|" + html;
    let h = cpHeights.get(key);
    if (h === undefined) {
      meas.className = "box cp measure " + d.cls + st;
      meas.style.width = W + "px";
      meas.innerHTML = html;
      cpHeights.set(key, h = Math.ceil(meas.getBoundingClientRect().height));
    }
    return h;
  }

  // a small box has room for a living person's birth year only
  function shortDates(d) {
    if (!d || /^dates unknown/.test(d)) return "";
    if (/^living/.test(d)) { const y = d.match(/\d{4}/); return y ? "b. " + y[0] : "living"; }
    return d;
  }
  const relHTML = (it) => (it.rel ? '<span class="rl">' + escH(it.rel[0].toUpperCase() + it.rel.slice(1)) + "</span>" : ""); // "Partner", "Former wife"
  const moreHTML = (it) => (it.more ? '<span class="up" aria-hidden="true"></span>' : "");
  function cpHTML(idx, it) {
    if (it.label) return '<span class="nm">' + escH(it.label) + "</span>";
    if (!it.id) return '<span class="nm">a relative</span> ' + relHTML(it);
    const c = idx[it.id], yr = shortDates(c.d);
    return '<span class="nm">' + escH(c.n) + "</span>" + (yr ? ' <span class="yr">' + escH(yr) + "</span>" : "") +
      " " + relHTML(it) + moreHTML(it);
  }

  function boxHTML(idx, it) {
    if (it.act || it.label) return '<span class="nm">' + escH(it.label) + "</span>";
    if (!it.id) return '<span class="nm">a relative</span>' + relHTML(it);
    const c = idx[it.id];
    return '<span class="nm">' + escH(c.n) + '</span><span class="yr">' + escH(c.d) + "</span>" +
      (c.pl ? '<span class="pl">' + escH(c.pl) + "</span>" : "") + relHTML(it) + moreHTML(it);
  }

  function draw(container, idx, F, opt) {
    if (root !== container || !container.querySelector(".stage")) {
      root = container;
      container.innerHTML = '<div class="stage"><svg class="lines" width="1" height="1"></svg></div>';
      els = new Map();
      if (!container._wired) { container._wired = true; wire(container); } // a container drawn into again (after another one had the engine) keeps its one set of listeners
    }
    const stage = container.querySelector(".stage");
    let meas = stage.querySelector(".measure");
    if (!meas) { meas = document.createElement("div"); stage.appendChild(meas); }
    let cp = !!opt.compact, L;
    // the normal tree (parents above, children below): a first pass with the base height, then every label measured at the box width: rows grow, labels never cut
    const plain = (first) => {
      const D = dims(), rows = {};
      for (const it of first.items) {
        meas.className = "box measure " + it.cls + (it.id && idx[it.id].s ? " st" : "") + (it.more ? " mr" : "");
        meas.style.width = D.W + "px";
        meas.innerHTML = boxHTML(idx, it);
        rows[it.r] = Math.max(rows[it.r] || D.H, Math.ceil(meas.getBoundingClientRect().height));
      }
      return layout(idx, F, opt, (r) => rows[r] || D.H);
    };
    const first = () => layout(idx, F, opt, () => dims().H);
    // a small tree keeps its normal shape zoomed out: turning a handful of people on their side reads as another tree. null when it would be too small
    const small = () => {
      const f = first();
      if (plainFit(f, opt.compact) < PLAIN_MIN) return null;
      const l = plain(f);
      l.fit = plainFit(l, opt.compact); l.plain = true;
      return l.fit < PLAIN_MIN ? null : l;
    };
    if (cp) {
      // the zoomed-out tree: heights are each box's own text at the width tried; the layout is kept while nothing it depends on changed
      const key = [F, opt.up, opt.compact.w, opt.compact.h].join("|");
      if (!container._cp || container._cp.key !== key || container._cp.idx !== idx) container._cp = { key, idx, L: small() || compactFit(idx, F, opt, (d, W) => cpHeight(idx, meas, d, W)) };
      L = container._cp.L;
      cp = !L.plain;
    } else {
      L = plain(first());
    }
    container.classList.toggle("compact", cp);
    // who is on the chart and which weak looks its lines have, for the "Whole tree" key and card
    container.ids = new Set(L.items.map((i) => i.id));
    container.looks = [...new Set(L.lines.filter(Array.isArray).map((l) => l[1]))];
    const svg = stage.querySelector("svg");
    const ys = L.items.map((i) => i.y);
    const top = Math.min(...ys) - 14, bottom = Math.max(...L.items.map((i) => i.y + i.h)) + 14;
    // the stage is as wide as the chart (so the container really scrolls); the focus person (x = 0) sits at
    // `off`, and the scroll position that centres them is off - width/2. A chart narrower than the view is centred.
    const cw = container.clientWidth, left = Math.min(...L.items.map((i) => i.x - (i.w || L.W) / 2));
    const span = Math.max(...L.items.map((i) => i.x + (i.w || L.W) / 2)) - left + 16;
    const stageW = Math.max(span, cw);
    const off = (stageW - span) / 2 - left + 8;
    stage.style.width = stageW + "px";
    stage.style.height = (bottom - top) + "px";
    stage.style.transform = "translateY(" + (-top) + "px)";
    container._top = top;
    container._drawn = performance.now(); // the redraw's own scroll is not the reader's
    container.style.height = (bottom - top) + "px";
    if (stageW > cw + 1) container.style.height = (bottom - top + container.offsetHeight - container.clientHeight - 2) + "px";
    const sNew = Math.max(0, Math.min(stageW - cw, off - cw / 2));
    container.scrollTo({ left: sNew, behavior: "instant" });
    const keep = new Set();
    for (const it of L.items) {
      keep.add(it.key);
      let el = els.get(it.key);
      const fresh = !el;
      if (fresh) {
        el = document.createElement(it.id ? "a" : "div");
        el.style.opacity = "0";
        stage.appendChild(el);
        els.set(it.key, el);
      }
      if (it.id) el.setAttribute("href", "#p=" + it.id);
      const isAnc = !!(it.id && opt.anc && opt.anc.has(it.id));
      el.className = "box " + (cp ? "cp " : "") + it.cls + (it.id && idx[it.id].s ? " st" : "") + (it.more && !cp ? " mr" : "") + (isAnc ? " anc" : "");
      if (isAnc) el.title = opt.ancLabel || "Direct ancestor"; else el.removeAttribute("title");
      el.style.width = (it.w || L.W) + "px"; el.style.height = it.h + "px"; el._h = it.h;
      if (it.act) el.dataset.act = it.act;
      el.innerHTML = cp ? cpHTML(idx, it) : boxHTML(idx, it);
      el._cx = it.x - (it.w || L.W) / 2 + off; el._cy = it.y;
      put(el, el._cx, el._cy);
      if (fresh) requestAnimationFrame(() => requestAnimationFrame(() => { el.style.opacity = ""; }));
    }
    for (const [k, el] of els) {
      if (keep.has(k)) continue;
      els.delete(k);
      el.style.opacity = "0";
      el.style.pointerEvents = "none";
      setTimeout(() => el.remove(), 350);
    }
    svg.style.transform = "translateX(" + off + "px)";
    // the lines change at once and fade in behind the gliding boxes, only when they changed (a redraw with the same chart
    // leaves them alone)
    const key = L.lines.join("|");
    if (svg.dataset.key === key) return;
    svg.dataset.key = key;
    svg.innerHTML = "";
    for (const l of L.lines) {
      const [d, look] = [].concat(l), p = document.createElementNS(SVGNS, "path");
      p.setAttribute("d", look === "wavy" ? wavy(d) : d);
      if (look) p.setAttribute("class", look);
      svg.appendChild(p);
    }
    svg.style.transition = "none";
    svg.style.opacity = "0";
    void svg.getBoundingClientRect();
    svg.style.transition = "opacity .3s ease .2s";
    svg.style.opacity = "";
  }

  const put = (el, x, y) => { el.style.transform = "translate(" + x + "px," + y + "px)"; };
  // where the stage's own (0, 0) is on the screen, and its scale
  function origin() {
    const r = root.getBoundingClientRect(), z = parseFloat(root.querySelector(".stage").style.zoom) || 1;
    return { x: r.left - root.scrollLeft, y: r.top - root.scrollTop - root._top * z, z, l: r.left, r: r.right };
  }
  // where every box is on the screen right now, and how tall, part way through a glide included: [[element, x, y, height]]. Take it before anything
  // on the page moves; after the redraw (and its zoom and scroll) give it to glide().
  function seen() {
    if (!root || !root.isConnected || root._top == null) return [];
    const o = origin();
    return [...els.values()].map((el) => {
      const s = getComputedStyle(el), m = new DOMMatrix(s.transform);
      return [el, o.x + m.e * o.z, o.y + m.f * o.z, parseFloat(s.height) * o.z];
    });
  }
  // every box that stays starts from where it was seen and glides to its new place; a box that goes fades out where it was.
  // Its height glides with it (a row is as tall as its longest label, so most boxes change): set at once, the words jump first and move after.
  function glide(before) {
    if (!before.length || !root.isConnected) return;
    const o = origin(), kept = new Set(els.values()), z = o.z;
    for (const [el, x, y, h] of before) {
      const stays = kept.has(el);
      if (!stays && (x > o.r || x + el.offsetWidth * z < o.l)) { el.remove(); continue; } // off the side: nothing to fade
      el.style.transition = stays ? "none" : "opacity .3s ease";
      put(el, (x - o.x) / z, (y - o.y) / z);
      if (stays) el.style.height = h / z + "px";
    }
    void root.offsetWidth;
    for (const [el] of before) if (kept.has(el)) { el.style.transition = ""; put(el, el._cx, el._cy); el.style.height = el._h + "px"; }
  }

  // While boxes glide, a finger aimed at one can land just beside it: the box within 24 px
  function nearest(x, y) {
    let best = null, d = 24;
    for (const el of els.values()) {
      const r = el.getBoundingClientRect(), far = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
      if (far < d && el.matches("a.box")) { d = far; best = el; }
    }
    return best;
  }

  // A finger tap on a box goes there on release, without waiting for the browser's click: iOS turns a tap into a mere hover
  // when the page changes under it (the last person's page still arriving), so the first tap seemed lost. The box is the one
  // touched, even if a redraw moves or removes it meanwhile: the listeners sit on the touched element itself, because a
  // removed element's events reach nothing else. A scroll, a hold, a second finger, or a touch that stops a moving scroll
  // is left to the browser.
  function wireTaps(container) {
    const SLOP = 10, HOLD = 500, SETTLE = 80;
    let tap = null, scrolled = -1e9;
    container.addEventListener("scroll", () => { scrolled = performance.now(); }, { passive: true });
    const drop = () => { if (tap) tap.box.classList.remove("press"); tap = null; };
    container.addEventListener("touchstart", (e) => {
      drop();
      const t = e.touches[0], now = performance.now();
      const box = e.target.closest("a.box") || (now - container._drawn < HOLD && nearest(t.clientX, t.clientY));
      if (!box || e.touches.length !== 1 || now - scrolled < SETTLE && now - container._drawn > 2 * SETTLE) return;
      const mine = tap = { box, href: box.getAttribute("href"), x: t.clientX, y: t.clientY, at: now };
      box.classList.add("press");
      const on = e.target;
      const move = (m) => { if (Math.hypot(m.touches[0].clientX - mine.x, m.touches[0].clientY - mine.y) > SLOP) off(); };
      const end = (m) => {
        const go = tap === mine && m.type === "touchend" && m.cancelable && performance.now() - mine.at < HOLD;
        off();
        if (!go) return;
        m.preventDefault(); // no hover, no double-tap zoom, no click on whatever box the redraw puts here
        if (container.onPick) return container.onPick(mine.href);
        if (container.onGo) container.onGo(mine.href);
        location.hash = mine.href;
      };
      const off = () => {
        on.removeEventListener("touchmove", move); on.removeEventListener("touchend", end); on.removeEventListener("touchcancel", end);
        if (tap === mine) drop();
      };
      on.addEventListener("touchmove", move, { passive: true });
      on.addEventListener("touchend", end, { passive: false });
      on.addEventListener("touchcancel", end);
    }, { passive: true });
  }

  // A mouse drag sets scrollLeft and scrollTop (so the scrollbar thumb moves with it); touch and trackpad scroll natively.
  // A drag never counts as a tap on a box.
  function wire(container) {
    wireTaps(container);
    let start = null, moved = false;
    container.addEventListener("pointerdown", (e) => {
      moved = false; // a drag whose click never came must not eat this tap
      if (e.button === 0 && e.pointerType === "mouse") { start = [e.clientX, container.scrollLeft, e.pointerId, e.clientY, container.scrollTop]; }
    });
    container.addEventListener("pointermove", (e) => {
      if (!start) return;
      const dx = e.clientX - start[0], dy = e.clientY - start[3];
      if (!moved && Math.abs(dx) + Math.abs(dy) > 6) { moved = true; try { container.setPointerCapture(start[2]); } catch (_) {} }
      if (moved) { container.scrollLeft = start[1] - dx; container.scrollTop = start[4] - dy; } // (the chart only scrolls up and down when zoomed out)
    });
    const end = () => { start = null; };
    container.addEventListener("pointerup", end);
    container.addEventListener("pointercancel", end);
    container.addEventListener("click", (e) => {
      if (moved) { e.preventDefault(); moved = false; return; }
      const b = e.target.closest(".box");
      if (b && b.getAttribute("href") && container.onPick) { e.preventDefault(); container.onPick(b.getAttribute("href")); return; } // the view shows who it is first
      if (b && b.getAttribute("href") && container.onGo) container.onGo(b.getAttribute("href")); // the link itself still goes there
      if (b && b.dataset.act && container.onAction) { e.preventDefault(); container.onAction(b.dataset.act); }
    });
  }

  window.FamilyChart = { draw, seen, glide, compactLayout, compactFit, wavy };
})();
