"use strict";
// DNA relatives (#viz=dna): the tester's 23andMe matches, one dot each, across by % of DNA shared (log scale) and down in three bands: father's
// side, mother's side, side not known. Dots for matches that sit on a line of the tree (tied to one of its people, or in a shared-match group with one) are coloured and labelled by that line.
// With the matches' "relatives in common" (`dna.k`, tools/site/dna.py) the default view is the Leeds-style shared-match clusters: a square grid of the
// top matches, grouped so those who share relatives sit together; each lit cell is a pair who share a match. Without them only the by-side view shows.
// Nobody is named: every dot is "match, X% shared" with the relationship 23andMe predicts. The data (`index.dna`, tools/site/dna.py) only
// reaches a reader whose index holds the tester's own card. Pure part: Dna.bins(items); drawing: Dna.show(view, dna).
const Dna = (function () {
  const LO = 0.5, HI = 4;                  // % shared, the ends of the log axis
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const SIDES = [[1, "Father's side"], [2, "Mother's side"], [0, "Side not known"]];
    const xOf = (pct, w) => (Math.log(pct / LO) / Math.log(HI / LO)) * w;
  const cm = (pct) => Math.round(pct * 74); // about 74 cM for 1% of the genome

  // the bins of the log axis: BINS steps from LO to HI. Returns [{lo, hi, n, hot: [row, ...]}] for the rows of one band.
  const BINS = 14;
  function bins(items) {
    const out = Array.from({ length: BINS }, (_, k) => ({ lo: LO * Math.pow(HI / LO, k / BINS), hi: LO * Math.pow(HI / LO, (k + 1) / BINS), n: 0, hot: [] }));
    for (const it of items) {
      const k = Math.min(BINS - 1, Math.max(0, Math.floor(Math.log(it.pct / LO) / Math.log(HI / LO) * BINS)));
      out[k].n++;
      if (it.branch) out[k].hot.push(it);
    }
    return out;
  }

  const PALETTE = ["#c0392b", "#2a6fb0", "#2e8b57", "#b9770e", "#7d3c98", "#117a8b", "#a04000", "#566573", "#c2185b", "#6d8f1f"];
  const colorOf = (k) => PALETTE[k % PALETTE.length];

  // Pure part: the cell rows of the cluster grid. `k` = dna.k. Returns {n, blocks: [{k, from, to}], pairs: [[a, b], ...]} in grid positions.
  function grid(k) {
    const blocks = [];
    (k.c || []).forEach((c, pos) => {
      const last = blocks[blocks.length - 1];
      if (last && last.k === c) last.to = pos; else blocks.push({ k: c, from: pos, to: pos });
    });
    return { n: (k.o || []).length, blocks, pairs: k.e || [] };
  }

  // Which cluster a grid position is in, and how many shared pairs lie inside it (of the n*(n-1)/2 possible).
  function stats(k) {
    const g = grid(k);
    return g.blocks.map((b) => {
      const n = b.to - b.from + 1;
      const inside = g.pairs.filter((p) => p[0] >= b.from && p[1] <= b.to).length;
      return { k: b.k, n, inside, density: n > 1 ? inside / (n * (n - 1) / 2) : 0 };
    });
  }

  function showClusters(body, dna) {
    const k = dna.k, g = grid(k), st = stats(k);
    const lines = k.l.map((l, i) => '<li class="dn-cl" data-k="' + i + '"><span class="dn-sw" style="background:' + colorOf(i) + '"></span><b>' + g.blocks.filter((b) => b.k === i).map((b) => b.to - b.from + 1).reduce((a, b) => a + b, 0) +
      " matches</b> averaging " + l[2] + "% shared (about " + cm(l[2]) + " cM)<br><span class=\"dn-lt\">" + esc(l[0]) + "; " + Math.round(st[i].density * 100) + "% of its pairs share a relative</span></li>").join("");
    body.innerHTML = '<p class="note">The top ' + k.n + " matches, grouped by who they share relatives with (the Leeds method). Each coloured square is a pair of matches who both match each other; a bright block along the diagonal is a family group. " +
      (k.u ? k.u + " of them share relatives with too few others to form a group and are left blank. " : "") + "Tap a group for its details; nobody is named.</p>" +
      '<div id="dn-grid"></div><ol class="dn-cls">' + lines + '</ol><p class="dn-pick" id="dn-pick" aria-live="polite">&nbsp;</p>';
    const host = body.querySelector("#dn-grid");
    const pick = (i) => {
      body.querySelectorAll(".sel").forEach((n) => n.classList.remove("sel"));
      const li = body.querySelector('.dn-cl[data-k="' + i + '"]');
      li.classList.add("sel");
      host._sel = i;
      paint();
      body.querySelector("#dn-pick").textContent = k.l[i][0] + ".";
    };
    let paint = () => {};
    const draw = () => {
      const W = Math.max(Math.min(host.clientWidth || 320, 640), 260), cell = W / g.n;
      const dpr = window.devicePixelRatio || 1;
      host.innerHTML = '<canvas role="img" aria-label="Shared-match clusters of the top ' + g.n + ' DNA matches" style="width:' + W + "px;height:" + W + 'px"></canvas>';
      const cv = host.querySelector("canvas");
      cv.width = Math.round(W * dpr); cv.height = Math.round(W * dpr);
      paint = () => {
        const x = cv.getContext("2d");
        x.setTransform(dpr, 0, 0, dpr, 0, 0);
        x.clearRect(0, 0, W, W);
        const css = getComputedStyle(host), faint = css.getPropertyValue("--dn-ink") || "#8a929c";
        x.fillStyle = faint; x.globalAlpha = 0.08;
        for (const b of g.blocks) x.fillRect(b.from * cell, b.from * cell, (b.to - b.from + 1) * cell, (b.to - b.from + 1) * cell);
        const cl = (pos) => k.c[pos];
        for (const [a, b] of g.pairs) {
          const same = cl(a) === cl(b), on = host._sel == null || cl(a) === host._sel || cl(b) === host._sel;
          x.globalAlpha = on ? 1 : 0.18;
          x.fillStyle = same ? colorOf(cl(a)) : faint;
          const s = Math.max(cell, 1.2);
          x.fillRect(a * cell, b * cell, s, s);
          x.fillRect(b * cell, a * cell, s, s);
        }
        x.globalAlpha = 1;
      };
      cv.addEventListener("click", (e) => {
        const r = cv.getBoundingClientRect(), pos = Math.floor((e.clientX - r.left) / r.width * g.n), q = Math.floor((e.clientY - r.top) / r.height * g.n);
        const p = Math.min(pos, q);
        if (p >= 0 && p < g.n) pick(k.c[p]);
      });
      paint();
    };
    body.querySelector(".dn-cls").addEventListener("click", (e) => { const li = e.target.closest("li[data-k]"); if (li) pick(+li.dataset.k); });
    draw();
    let last = host.clientWidth;
    if (window.ResizeObserver) new ResizeObserver(() => { const w = host.clientWidth; if (w && Math.abs(w - last) > 4) { last = w; draw(); } }).observe(host);
  }

  function show(view, dna) {
    document.title = "DNA relatives - Family tree";
    if (!dna || !dna.m || !dna.m.length) {
      view.innerHTML = '<div class="dn"><h1>DNA relatives</h1><p class="note">Nothing to show for this link.</p></div>';
      return;
    }
    const hasK = !!(dna.k && dna.k.o && dna.k.o.length);
    view.innerHTML = '<div class="dn"><h1>DNA relatives</h1>' + (hasK ? '<div class="dn-tabs" role="tablist"><button type="button" class="on" data-m="k">Shared-match groups</button><button type="button" data-m="s">By side</button></div>' : "") + '<div id="dn-body"></div></div>';
    const body = view.querySelector("#dn-body");
    const go = (m) => { view.querySelectorAll(".dn-tabs button").forEach((b) => b.classList.toggle("on", b.dataset.m === m)); m === "k" ? showClusters(body, dna) : bySide(body, dna); };
    view.querySelectorAll(".dn-tabs button").forEach((b) => b.addEventListener("click", () => go(b.dataset.m)));
    go(hasK ? "k" : "s");
    window.scrollTo(0, 0);
  }

  function bySide(view, dna) {
    const rows = dna.m.map((m, i) => ({ i, pct: m[0], rel: dna.r[m[1]], side: m[2], branch: m[3] }));
    const branches = dna.b, who = dna.w || "the tester";
    view.innerHTML = '<p class="note">' + rows.length + " of " + esc(who) + "'s 23andMe relatives who share at least " + Math.min(...rows.map((r) => r.pct)) + "% of their DNA with them (about " + cm(Math.min(...rows.map((r) => r.pct))) + " cM; 23andMe lists nobody lower), " +
      "farther right is more shared. The bars count matches in each step of the share; coloured dots are the matches that sit on a line of this tree (tied to a person of it, or in a shared-match group with one); the rest cannot be placed yet. " +
      "No one is named: living cousins are shown only as a match and the share. " +
      (dna.k ? "" : "This is not a shared-match cluster chart: that needs each match's list of relatives in common, which has not been read yet. ") + 'Tap a bar or a dot for its details.</p>' +
      '<div id="dn-chart"></div><p class="dn-pick" id="dn-pick" aria-live="polite">&nbsp;</p>';
    const host = view.querySelector("#dn-chart");
    let last = 0;
    const draw = () => {
      const W = Math.max(host.clientWidth || 320, 280), padL = 6, w = W - 12, bw = w / BINS, H = 96;
      const fmt = (v) => (v < 1 ? v.toFixed(2) : v.toFixed(1)).replace(/0+$/, "").replace(/\.$/, "");
      let y0 = 0, parts = "";
      for (const [side, label] of SIDES) {
        const items = rows.filter((x) => x.side === side);
        if (!items.length) continue;
        const bs = bins(items), top = Math.max(...bs.map((q) => q.n)), base = y0 + 52 + H + 26;
        parts += '<text class="dn-band" x="' + padL + '" y="' + (y0 + 13) + '">' + label + " (" + items.length + ")</text>";
        bs.forEach((q, k) => {
          const h = q.n ? Math.max(1.5, q.n / top * H) : 0, x = padL + k * bw;
          if (q.n) parts += '<rect class="dn-bar" data-k="' + k + '" data-s="' + side + '" x="' + (x + 1).toFixed(1) + '" y="' + (base - h).toFixed(1) + '" width="' + (bw - 2).toFixed(1) +
            '" height="' + h.toFixed(1) + '"/><text class="dn-n" x="' + (x + bw / 2).toFixed(1) + '" y="' + (base - h - 3).toFixed(1) + '" text-anchor="middle">' + q.n + "</text>";
          q.hot.forEach((it, j) => {
            const cy = base - h - 19 - j * 10;
            parts += '<circle class="dn-d b' + it.branch + '" data-i="' + it.i + '" cx="' + (x + bw / 2).toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="4.5"/>';
          });
        });
        // one label row per branch in this band, at the top, in the branch's colour, starting over its leftmost dot (ending there near the right edge)
        const kinds = [...new Set(items.filter((x) => x.branch).map((x) => x.branch))];
        kinds.forEach((br, j) => {
          const mine = items.filter((x) => x.branch === br), first = bs.findIndex((q) => q.hot.some((o) => o.branch === br));
          const x = padL + first * bw + bw / 2, right = x > w - 200;
          parts += '<text class="dn-lab b' + br + '" text-anchor="' + (right ? "end" : "start") + '" x="' + (right ? w + padL : x - 4).toFixed(1) + '" y="' + (y0 + 30 + j * 13) +
            '">' + esc(branches[br]) + ": " + mine.map((o) => o.pct + "%").join(", ") + "</text>";
        });
        parts += '<line class="dn-ax" x1="' + padL + '" x2="' + (padL + w) + '" y1="' + base + '" y2="' + base + '"/>';
        [0.5, 1, 2, 4].forEach((t) => {
          const x = padL + xOf(t, w);
          parts += '<text class="dn-t" x="' + x.toFixed(1) + '" y="' + (base + 13) + '" text-anchor="' + (t === 0.5 ? "start" : t === 4 ? "end" : "middle") + '">' + t + "%</text>";
        });
        y0 = base + 26;
      }
      host.innerHTML = '<svg viewBox="0 0 ' + W + " " + (y0 + 6) + '" width="100%" role="img" aria-label="DNA relatives by percent shared and side">' + parts +
        '<text class="dn-t" x="' + (W / 2) + '" y="' + (y0 + 4) + '" text-anchor="middle">DNA shared with ' + esc(who) + ', log scale (1% is about 74 cM)</text></svg>';
      host.querySelector("svg").setAttribute("viewBox", "0 0 " + W + " " + (y0 + 10));
      host._bins = SIDES.map(([side]) => [side, bins(rows.filter((x) => x.side === side))]);
      host._fmt = fmt;
    };
    host.addEventListener("click", (e) => {
      const bar = e.target.closest("rect[data-k]");
      if (bar) {
        const q = host._bins.find(([sd]) => sd === +bar.dataset.s)[1][+bar.dataset.k];
        host.querySelectorAll(".sel").forEach((n) => n.classList.remove("sel"));
        bar.classList.add("sel");
        view.querySelector("#dn-pick").textContent = q.n + " matches share " + host._fmt(q.lo) + " to " + host._fmt(q.hi) + "% (about " + cm(q.lo) + " to " + cm(q.hi) + " cM)" +
          (q.hot.length ? "; " + q.hot.length + " of them tie to the tree." : ", none tied to the tree yet.");
        return;
      }
      const c = e.target.closest("circle[data-i]");
      if (!c) return;
      const x = rows[+c.dataset.i];
      host.querySelectorAll(".sel").forEach((n) => n.classList.remove("sel"));
      c.classList.add("sel");
      view.querySelector("#dn-pick").textContent = "Match, " + x.pct + "% shared (about " + cm(x.pct) + " cM). 23andMe predicts: " + x.rel + ". " +
        (x.side === 1 ? "Father's side. " : x.side === 2 ? "Mother's side. " : "") +
        (x.branch ? "Ties to the " + branches[x.branch] + " in this tree." : "Not placed in this tree yet.");
    });
    draw();
    last = host.clientWidth;
    if (window.ResizeObserver) new ResizeObserver(() => { const w = host.clientWidth; if (w && Math.abs(w - last) > 4) { last = w; draw(); } }).observe(host);
  }

  const api = { show, bins, xOf, cm, grid, stats };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
