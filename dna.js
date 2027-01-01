"use strict";
// DNA relatives (#viz=dna): what the one DNA test held says about the family lines this reader can see. The test is the tester's 23andMe
// (tools/site/dna.py; the tester's first name comes in `index.dna.w`, never in this file); the page has a block for each side of the tester's family the reader holds a line of (father's, mother's), and in it
// a bar chart of the matches by % of DNA shared (log scale, 14 steps), the matches placed on a line as coloured dots over their bars,
// and a card for each line: whether the test supports it (a match is tied to a person of this tree) or leaves it open, in words.
// Nobody is named: every dot is "match, X% shared" with the relationship 23andMe predicts. The data (`index.dna`) is written
// per reader and holds only the sides, lines and matches that reader may see; an index with no line has none and the page and
// its Charts entry are left out. Pure part: Dna.bins(items), Dna.binOf(pct); drawing: Dna.show(view, dna, idx).
const Dna = (function () {
  const LO = 0.5, HI = 4;                  // % shared, the ends of the log axis
  const BINS = 14;
  const { esc, plural } = typeof Viz !== "undefined" ? Viz : require("./viz_kit.js");
  const xOf = (pct, w) => (Math.log(pct / LO) / Math.log(HI / LO)) * w;
  const cm = (pct) => Math.round(pct * 74); // about 74 cM for 1% of the genome
  const binOf = (pct) => Math.min(BINS - 1, Math.max(0, Math.floor(Math.log(pct / LO) / Math.log(HI / LO) * BINS)));
  let WHO = "the tester"; // the tester's first name (dna.w), set by show()
  const SIDE_NAME = { 1: "father\u2019s", 2: "mother\u2019s" };

  // the bins of the log axis: BINS steps from LO to HI. Returns [{lo, hi, n, hot: [row, ...]}] for the rows of one band.
  function bins(items) {
    const out = Array.from({ length: BINS }, (_, k) => ({ lo: LO * Math.pow(HI / LO, k / BINS), hi: LO * Math.pow(HI / LO, (k + 1) / BINS), n: 0, hot: [] }));
    for (const it of items) {
      const k = binOf(it.pct);
      out[k].n++;
      if (it.branch) out[k].hot.push(it);
    }
    return out;
  }

  const fmt = (v) => String(+v.toFixed(2));
  const range = (lo, hi) => (lo === hi ? fmt(lo) + "%" : fmt(lo) + "% to " + fmt(hi) + "%") + " (about " + (lo === hi ? cm(lo) : cm(lo) + " to " + cm(hi)) + " cM)";

  // one side: the bars of its matches by % shared, with the matches placed on a line as dots in that line's colour (b1..b3)
  function chart(host, side, rels, pick) {
    const dots = [];
    side.l.forEach((ln, li) => ln.m.forEach((m) => dots.push({ pct: m[0], rel: rels[m[1]], tied: m[2], branch: li + 1, line: li })));
    const bs = bins(dots), top = Math.max(...side.b, 1);
    let last = 0;
    const draw = () => {
      const W = Math.max(host.clientWidth || 320, 280), padL = 6, w = W - 12, bw = w / BINS, H = 96, base = 30 + 10 * Math.max(0, ...bs.map((q) => q.hot.length)) + H;
      let parts = "";
      side.b.forEach((n, k) => {
        const h = n ? Math.max(1.5, n / top * H) : 0, x = padL + k * bw;
        if (n) parts += '<rect class="dn-bar" data-k="' + k + '" x="' + (x + 1).toFixed(1) + '" y="' + (base - h).toFixed(1) + '" width="' + (bw - 2).toFixed(1) +
          '" height="' + h.toFixed(1) + '"/><text class="dn-n" x="' + (x + bw / 2).toFixed(1) + '" y="' + (base - h - 3).toFixed(1) + '" text-anchor="middle">' + n + "</text>";
        bs[k].hot.forEach((it, j) => {
          parts += '<circle class="dn-d b' + it.branch + (it.tied ? " tied" : "") + '" data-i="' + dots.indexOf(it) + '" cx="' + (x + bw / 2).toFixed(1) + '" cy="' + (base - h - 19 - j * 10).toFixed(1) + '" r="4.5"/>';
        });
      });
      parts += '<line class="dn-ax" x1="' + padL + '" x2="' + (padL + w) + '" y1="' + base + '" y2="' + base + '"/>';
      [0.5, 1, 2, 4].forEach((t) => {
        parts += '<text class="dn-t" x="' + (padL + xOf(t, w)).toFixed(1) + '" y="' + (base + 13) + '" text-anchor="' + (t === 0.5 ? "start" : t === 4 ? "end" : "middle") + '">' + t + "%</text>";
      });
      host.innerHTML = '<svg viewBox="0 0 ' + W + " " + (base + 34) + '" width="100%" role="img" aria-label="Matches on the ' + SIDE_NAME[side.k] + ' side by percent of DNA shared">' + parts +
        '<text class="dn-t" x="' + (W / 2) + '" y="' + (base + 30) + '" text-anchor="middle">DNA shared with ' + esc(WHO) + ', log scale (1% is about 74 cM)</text></svg>';
    };
    host.addEventListener("click", (e) => {
      const bar = e.target.closest("rect[data-k]"), c = e.target.closest("circle[data-i]");
      if (!bar && !c) return;
      host.querySelectorAll(".sel").forEach((n) => n.classList.remove("sel"));
      (bar || c).classList.add("sel");
      if (bar) {
        const k = +bar.dataset.k, q = LO * Math.pow(HI / LO, k / BINS), r = LO * Math.pow(HI / LO, (k + 1) / BINS);
        pick(plural(side.b[k], "match shares", "matches share") + " " + fmt(q) + " to " + fmt(r) + "% (about " + cm(q) + " to " + cm(r) + " cM)" +
          (bs[k].hot.length ? "; " + bs[k].hot.length + " of them on a line below." : "; none placed on a line."));
        return;
      }
      const x = dots[+c.dataset.i];
      pick("Match, " + x.pct + "% shared (about " + cm(x.pct) + " cM). 23andMe predicts: " + x.rel + ". " +
        (x.tied ? "Tied to a person of this tree on this line." : "Placed on this line by the matches it shares with those tied."));
    });
    draw();
    last = host.clientWidth;
    if (window.ResizeObserver) new ResizeObserver(() => { const w = host.clientWidth; if (w && Math.abs(w - last) > 4) { last = w; draw(); } }).observe(host);
  }

  // the names of a line's root people this reader holds, as links ("Name (years)" and "Name")
  function names(ln, idx) {
    const out = (ln.a || []).filter((id) => idx[id]).map((id) => '<a href="#p=' + id + '">' + esc(idx[id].n) + "</a>" + (idx[id].d ? ' <span class="dn-yrs">(' + esc(idx[id].d) + ")</span>" : ""));
    return out.length ? out.join(" and ") : "A family line of this tree";
  }

  function lineCard(ln, li, side, placedTotal) {
    const n = ln.m.length, tied = ln.m.filter((m) => m[2]).length;
    let body;
    if (n) {
      const lo = Math.min(...ln.m.map((m) => m[0])), hi = Math.max(...ln.m.map((m) => m[0]));
      body = plural(n, "match is", "matches are") + " placed on this line, sharing " + range(lo, hi) + " of " + esc(WHO) + "\u2019s DNA. " +
        (tied ? (tied === 1 ? "1 is" : tied + " are") + " tied to " + (tied === 1 ? "a person" : "people") + " of this tree, and the share" + (tied === 1 ? " agrees" : "s agree") + " with the relationship the tree gives (within one step). " : "") +
        (n > tied ? (n - tied) + (tied ? " more " : " ") + (n - tied === 1 ? "is" : "are") + " placed by the matches " + (n - tied === 1 ? "it shares" : "they share") + " with " + (tied ? "those" : "others on this line") + ". " : "");
    } else if (side.k === 1) {
      body = "No match is tied to a person on this line, so this test leaves it open.";
    } else {
      const u = side.n - placedTotal;
      body = "No match is placed on this line, so this test neither supports it nor goes against it." + (u > 0 ? " " + plural(u, "match on this side is", "matches on this side are") + " not placed on any line yet, so some may belong here." : "");
    }
    const notes = (ln.x || []).map((t) => "<p>" + esc(t) + "</p>").join("");
    return '<li class="dn-line' + (ln.v ? " yes" : "") + '"><div class="dn-lh">' + (n ? '<span class="dn-sw b' + (li + 1) + '"></span>' : "") + '<span class="dn-ln">' + "{names}" +
      '</span><span class="dn-st">' + (ln.v ? "Supported by this test" : "Left open by this test") + "</span></div><p>" + body + "</p>" + notes + "</li>";
  }

  function sideBlock(side, dna, idx) {
    const placed = side.l.reduce((a, ln) => a + ln.m.length, 0), nm = SIDE_NAME[side.k];
    const paul = idx[dna.t], par = paul && idx[side.k === 1 ? paul.fa : paul.mo];
    let t = '<section class="dn-side"><h2>' + esc(WHO) + "\u2019s " + nm + " side</h2>" +
      '<p class="note">' + (par && par.n ? esc(WHO) + "\u2019s " + (side.k === 1 ? "father" : "mother") + " is " + esc(par.n) + ". " : "") +
      plural(side.n, "match shares", "matches share") + " " + range(side.lo, side.hi) + " of " + esc(WHO) + "\u2019s DNA on this side" +
      (placed ? ", " + placed + " of them placed on a line of this tree below" : ", none placed on a line of this tree") + ". ";
    if (side.g) t += "The strongest of them fall into " + side.g[0] + " groups of " + side.g[2] + " to " + side.g[3] + " who share relatives with each other; no group is tied to a line of this tree. ";
    t += "Tap a bar or a dot for its details.</p>" + (side.x || []).map((x) => '<p class="note">' + esc(x) + "</p>").join("") +
      '<div class="dn-chart" data-s="' + side.k + '"></div><p class="dn-pick" aria-live="polite">&nbsp;</p><ul class="dn-lines">';
    side.l.forEach((ln, li) => { t += lineCard(ln, li, side, placed).replace("{names}", names(ln, idx)); });
    return t + "</ul></section>";
  }

  function show(view, dna, idx) {
    document.title = "DNA relatives - Family tree";
    idx = idx || {};
    if (!dna || !dna.s || !dna.s.length) {
      view.innerHTML = '<div class="dn"><h1>DNA relatives</h1><p class="note">None of the family lines you can see has a DNA match to show.</p></div>';
      return;
    }
    WHO = dna.w || "the tester";
    const paul = idx[dna.t] ? '<a href="#p=' + dna.t + '">' + esc(WHO) + "</a>" : esc(WHO);
    view.innerHTML = '<div class="dn"><h1>DNA relatives</h1><p class="note">The only DNA test held is ' + paul + "\u2019s 23andMe, with the list of relatives it gave (read " + esc(dna.d) + "). " +
      "Everything here rests on that one test, so it speaks only to the lines " + esc(WHO) + " comes from, and only to the ones of this tree you can see. " +
      "A match is someone who shares some of " + esc(WHO) + "\u2019s DNA; the share is the percent of it (1% is about 74 cM). " +
      "A line is <b>supported</b> where a match is tied, by a record, to a person of this tree on it; otherwise the test leaves it <b>open</b>, which is not a no. " +
      "Nobody is named: a living cousin shows only as a match and a share.</p>" + dna.s.map((s) => sideBlock(s, dna, idx)).join("") + "</div>";
    dna.s.forEach((s) => {
      const sec = view.querySelector('.dn-chart[data-s="' + s.k + '"]'), out = sec.nextElementSibling;
      chart(sec, s, dna.r, (text) => { out.textContent = text; });
    });
    window.scrollTo(0, 0);
  }

  const api = { show, bins, binOf, xOf, cm };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
