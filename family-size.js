"use strict";
// Family size (#viz=families-size): four small panels on one row of birth decades: age at first marriage, children per couple,
// the mother's age at her first and last child, and the years between generations along the home person's own lines. Each draws a median
// line with the middle half shaded, and a decade with fewer than MIN_N people is left out.
// The figures come from the reader's own decrypted index (index.z, built by tools/site/family_size.py; merge() in unlock.js hands it to
// FamilySize.add). Only people who are not living are in it, and a living child's birth year is never sent.
// Why the panels stop at births before COMPLETE_BEFORE: a person born later is likelier to be alive, and the living are not here, so the
// few dead of those decades are the ones who died early and the medians of them would be a different, smaller kind of group. The same
// mistake once made the lifespans chart look like life expectancy was falling. Nobody born from then on is drawn.
const FamilySize = (function () {
  const MIN_N = 10;              // fewest people for a decade to be drawn
  const COMPLETE_BEFORE = 1920;  // births from this year on are cut short (see above)
  const MOTHER_BEFORE = 1880;    // the mother's-age panel stops earlier: a youngest child still living has no year here, so later mothers would be left with their early-dying last children
  const AGE_OK = [12, 80];       // a first marriage outside these ages is taken to be a mistake in the record
  const { esc, plural, dec, sayDates } = typeof Viz !== "undefined" ? Viz : require("./viz_kit.js");
  const view = { sel: null }; // the decade the reader tapped, kept while they come back

  // merge one index's `z` into S.fz: {p: {id: [birth year, first marriage year]}, c: {mother: [[children, age first, age last, whole]]},
  // a: {"parent child m|f": [parent, child, "m"|"f", age in days, age in years, child's birth year]}}
  function add(S, z) {
    const fz = (S.fz = S.fz || { p: {}, c: {}, a: {} });
    for (const r of z.a || []) fz.a[r.slice(0, 3).join(" ")] = r;
    for (const [id, r] of Object.entries(z.p || {})) if (!fz.p[id]) fz.p[id] = r;
    for (const r of z.c || []) {
      if (fz.c[r[0]] && fz.c[r[0]].src !== z) continue; // another index already gave this mother's families
      (fz.c[r[0]] = fz.c[r[0]] || Object.assign([], { src: z })).push(r.slice(1));
    }
  }

  function quantile(sorted, q) {
    const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
  }
  // {decade: {n, lo, med, hi}} for the decades with MIN_N or more values and a birth before COMPLETE_BEFORE; items are [decade, value]
  function byDecade(items, before = COMPLETE_BEFORE) {
    const m = new Map();
    for (const [d, v] of items) { if (d >= before) continue; if (!m.has(d)) m.set(d, []); m.get(d).push(v); }
    const out = {};
    for (const [d, vs] of m) {
      vs.sort((a, b) => a - b);
      if (vs.length >= MIN_N) out[d] = { n: vs.length, lo: quantile(vs, 0.25), med: quantile(vs, 0.5), hi: quantile(vs, 0.75) };
    }
    return out;
  }

  // everything the panels and highlights need, as plain lists
  function model(S) {
    const fz = S.fz || { p: {}, c: {}, a: {} }, idx = S.idx || {};
    const sexOf = (id) => (idx[id] ? idx[id].x : "");
    const marr = { M: [], F: [] }, kids = [], first = [], last = [], gap = [];
    const people = { marr: [], fam: [], ages: Object.values(fz.a) }; // every record with its person, for the highlights
    for (const [id, [by, fm]] of Object.entries(fz.p)) {
      const sx = sexOf(id), age = fm - by;
      if (fm && (sx === "M" || sx === "F") && age >= AGE_OK[0] && age <= AGE_OK[1]) { marr[sx].push([dec(by), age]); people.marr.push({ id, sx, age, by }); }
    }
    for (const [mo, rows] of Object.entries(fz.c)) {
      const by = (fz.p[mo] || [0])[0];
      if (!by) continue;
      for (const [n, a1, aL, whole] of rows) {
        people.fam.push({ id: mo, n, by });
        if (!whole) continue; // a mother who died before 45 may not have had all her children
        kids.push([dec(by), n]);
        if (a1 && aL) { first.push([dec(by), a1]); last.push([dec(by), aL]); }
      }
    }
    // years between generations along the home person's own lines: worked out here from the reader's own index (the home person is the reader's,
    // so the build cannot know it), for every parent and child among the home person's ancestors who both have a birth year and both are dead
    const home = S.homeNow || S.home, seen = new Set(), todo = idx[home] ? [home] : [];
    while (todo.length) {
      const c = todo.pop();
      if (seen.has(c)) continue;
      seen.add(c);
      for (const par of [idx[c].fa, idx[c].mo]) {
        if (!par || !idx[par]) continue;
        todo.push(par);
        const by = (fz.p[par] || [0])[0], cb = (fz.p[c] || [0])[0], g = cb - by;
        if (by && cb && g >= 12 && g <= 70) gap.push([dec(by), g]);
      }
    }
    return {
      marriage: { men: byDecade(marr.M), women: byDecade(marr.F) }, kids: byDecade(kids), mother: { first: byDecade(first, MOTHER_BEFORE), last: byDecade(last, MOTHER_BEFORE) },
      gap: byDecade(gap), people,
      n: { marriage: marr.M.length + marr.F.length, kids: kids.length, mother: first.length, gap: gap.length },
    };
  }

  // the decades any panel draws: [lowest, COMPLETE_BEFORE - 10]
  function span(m) {
    const all = [m.marriage.men, m.marriage.women, m.kids, m.mother.first, m.mother.last, m.gap].flatMap((s) => Object.keys(s).map(Number));
    return all.length ? [Math.min(...all), COMPLETE_BEFORE - 10] : null;
  }

  // Up to seven lines, dead people only (the index holds no one else): the biggest family, the youngest bride and the oldest
  // first-time groom, each a different person; then the youngest and oldest mother and father at a child's birth, which name
  // whoever holds the record even if a line above already did.
  function highlights(m, idx) {
    const used = new Set(), out = [];
    const who = (id) => idx[id] || {};
    const take = (list, better, text) => {
      const pick = list.slice().sort((a, b) => better(a, b) || (a.id < b.id ? -1 : 1)).find((r) => !used.has(r.id) && who(r.id).n);
      if (!pick) return;
      used.add(pick.id);
      const c = who(pick.id);
      out.push(text(pick, '<a href="#p=' + esc(pick.id) + '">' + esc(c.n) + "</a> <span class=\"d\">" + esc(sayDates(c.d)) + "</span>"));
    };
    take(m.people.fam, (a, b) => b.n - a.n, (r, l) => "Biggest family: " + l + " had " + r.n + " children.");
    take(m.people.marr.filter((r) => r.sx === "F"), (a, b) => a.age - b.age, (r, l) => "Youngest bride: " + l + " married at " + r.age + ".");
    take(m.people.marr.filter((r) => r.sx === "M"), (a, b) => b.age - a.age, (r, l) => "Oldest first-time groom: " + l + " married at " + r.age + ".");
    const link = (id) => '<a href="#p=' + esc(id) + '">' + esc(who(id).n) + "</a>";
    for (const [label, role, way] of [["Youngest mother", "m", 1], ["Oldest mother", "m", -1], ["Youngest father", "f", 1], ["Oldest father", "f", -1]]) {
      const pick = m.people.ages.filter((r) => r[2] === role && who(r[0]).n && who(r[1]).n)
        .sort((a, b) => way * (a[3] - b[3]) || (a[0] + " " + a[1] < b[0] + " " + b[1] ? -1 : 1))[0];
      if (pick) out.push(label + ": " + link(pick[0]) + " was " + pick[4] + " when " + link(pick[1]) + " was born in " + pick[5] + ".");
    }
    return out;
  }

  // ---------- drawing ----------
  const W = 300, H = 178, PAD = { l: 26, r: 50, t: 8, b: 22 };
  function niceStep(span) { const s = [1, 2, 5, 10]; return s.find((x) => span / x <= 3.2) || 10; }

  // series: [{cls, label, data}] with data {decade: {n, lo, med, hi}}; returns the panel's svg
  function panel(series, [d0, d1], yFloor, sel, title, stop) {
    const all = series.flatMap((s) => Object.values(s.data));
    if (!all.length) return '<p class="note fs-none">Too few people to draw (fewer than ' + MIN_N + " in every decade).</p>";
    let lo = Math.min(...all.map((v) => v.lo)), hi = Math.max(...all.map((v) => v.hi));
    const step = niceStep(hi - lo);
    lo = Math.max(yFloor, Math.floor((lo - step * 0.3) / step) * step); hi = Math.ceil((hi + step * 0.3) / step) * step;
    const x0 = d0, x1 = d1 + 10, pw = W - PAD.l - PAD.r, ph = H - PAD.t - PAD.b;
    const X = (y) => PAD.l + ((y - x0) / (x1 - x0)) * pw, Y = (v) => PAD.t + (1 - (v - lo) / (hi - lo)) * ph;
    let s = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(title) + '">';
    for (let v = lo; v <= hi + 1e-6; v += step) {
      s += '<line class="grid" x1="' + PAD.l + '" x2="' + (W - PAD.r) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '"/>' +
        '<text class="tick" x="' + (PAD.l - 4) + '" y="' + (Y(v) + 3.5).toFixed(1) + '" text-anchor="end">' + v + "</text>";
    }
    const xstep = x1 - x0 > 160 ? 50 : 20;
    for (let y = Math.ceil(x0 / xstep) * xstep; y <= x1; y += xstep) {
      s += '<text class="tick" x="' + X(y).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + y + "</text>";
    }
    if (sel !== null && sel >= x0 && sel <= d1) s += '<rect class="sel" x="' + X(sel).toFixed(1) + '" y="' + PAD.t + '" width="' + (X(sel + 10) - X(sel)).toFixed(1) + '" height="' + ph + '"/>';
    if (stop && stop.at <= d1) { // where this panel stops short of the others, and why
      s += '<line class="stop" x1="' + X(stop.at).toFixed(1) + '" x2="' + X(stop.at).toFixed(1) + '" y1="' + PAD.t + '" y2="' + (PAD.t + ph) + '"/>' +
        '<text class="stopnote" text-anchor="end" x="' + (X(stop.at) - 4).toFixed(1) + '" y="' + (PAD.t + 9) + '">' + esc(stop.text) + "</text>";
    }
    const ends = [];
    for (const q of series) {
      const ds = Object.keys(q.data).map(Number).sort((a, b) => a - b);
      if (!ds.length) continue; // one line of a panel may have no decade with enough people while the other has
      let run = [];
      const flush = () => {
        if (run.length > 1) {
          const top = run.map((d) => X(d + 5).toFixed(1) + "," + Y(q.data[d].hi).toFixed(1)), bot = run.map((d) => X(d + 5).toFixed(1) + "," + Y(q.data[d].lo).toFixed(1)).reverse();
          s += '<polygon class="band ' + q.cls + '" points="' + top.concat(bot).join(" ") + '"/>' +
            '<polyline class="med ' + q.cls + '" points="' + run.map((d) => X(d + 5).toFixed(1) + "," + Y(q.data[d].med).toFixed(1)).join(" ") + '"/>';
        }
        run = [];
      };
      for (const d of ds) { if (run.length && run[run.length - 1] + 10 !== d) flush(); run.push(d); }
      flush();
      for (const d of ds) s += '<circle class="pt ' + q.cls + '" cx="' + X(d + 5).toFixed(1) + '" cy="' + Y(q.data[d].med).toFixed(1) + '" r="2"/>';
      const dl = ds[ds.length - 1];
      ends.push({ y: Y(q.data[dl].med), x: X(dl + 5), cls: q.cls, text: (q.label ? q.label + " " : "") + Math.round(q.data[dl].med * 10) / 10 });
    }
    ends.sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 11) ends[i].y = ends[i - 1].y + 11;
    for (const e of ends) s += '<text class="end ' + e.cls + '" x="' + (e.x + 6).toFixed(1) + '" y="' + (e.y + 3.5).toFixed(1) + '">' + esc(e.text) + "</text>";
    return s + "</svg>";
  }

  const PANELS = [
    { id: "marriage", title: "Age at first marriage", sub: "of those who married", floor: 10,
      series: (m) => [{ cls: "a", label: "men", data: m.marriage.men }, { cls: "b", label: "women", data: m.marriage.women }] },
    { id: "kids", title: "Children per couple", sub: "couples with a child on record, mother lived to 45", floor: 0,
      series: (m) => [{ cls: "k", label: "", data: m.kids }] },
    { id: "mother", title: "Mother’s age at her first and last child", sub: "mothers who lived to 45", floor: 10, stop: { at: MOTHER_BEFORE, text: "stops here" },
      series: (m) => [{ cls: "k", label: "last", data: m.mother.last }, { cls: "f", label: "first", data: m.mother.first }] },
    { id: "gap", title: "Years between generations", sub: "parent to child, the direct ancestors", floor: 10,
      series: (m) => [{ cls: "k", label: "", data: m.gap }] },
  ];

  function readout(m, d) {
    if (d === null) return '<span class="hint">Tap a decade in any panel for its figures.</span>';
    const f = (v, unit) => (v ? "<b>" + Math.round(v.med * 10) / 10 + "</b> (" + Math.round(v.lo) + " to " + Math.round(v.hi) + ", " + v.n + (unit || "") + ")" : "fewer than " + MIN_N);
    return "<b>Born in the " + d + "s.</b> First marriage: men " + f(m.marriage.men[d]) + ", women " + f(m.marriage.women[d]) +
      ". Children per couple: " + f(m.kids[d]) + ". Mother’s age at first child: " + f(m.mother.first[d]) + ", at last: " + f(m.mother.last[d]) +
      ". Years between generations: " + f(m.gap[d]) + ". <span class=\"hint\">Median, then the middle half and how many.</span>";
  }

  function show(view_, S) {
    document.title = "Family size - Family tree";
    const m = model(S), sp = span(m);
    if (!sp) {
      view_.innerHTML = '<div class="fs"><h1>Family size</h1><p class="note">Not enough people with marriage or children dates yet: a decade needs ' + MIN_N + " of them.</p></div>";
      return;
    }
    view_.innerHTML = '<div class="fs"><h1>Family size</h1>' +
      '<p class="note">By decade of birth, the median (the line) and the middle half of people (the shading). A decade with fewer than ' + MIN_N + " people is left out. " +
      "Only people who have died are counted. <b>Stops at births before " + COMPLETE_BEFORE + ":</b> most people born since are alive and not counted, so the few who have died are the ones who died early, a different group and not a trend. The mother's-age panel stops at " + MOTHER_BEFORE + ", because a mother's youngest child may still be living and is not counted, which would leave out her late births.</p>" +
      '<div class="fs-grid" id="fs-grid"></div><p class="fs-read" id="fs-read" aria-live="polite"></p>' +
      '<h2>Highlights</h2><ul class="fs-high" id="fs-high"></ul>' +
      '<p class="note fs-foot">Ages are year minus year, so a year out either way. A first marriage is the earliest marriage year on a card; people who never married, or who have any marriage with no year, are not in the first panel. ' +
      "Children are the ones on record, so a family is a floor.</p></div>";
    const grid = view_.querySelector("#fs-grid"), read = view_.querySelector("#fs-read");
    const draw = () => {
      grid.innerHTML = PANELS.map((p) => '<figure class="fs-panel" data-p="' + p.id + '"><figcaption><b>' + esc(p.title) + "</b><span>" + esc(p.sub) + "</span></figcaption>" +
        panel(p.series(m), sp, p.floor, view.sel, p.title, p.stop) + "</figure>").join("");
      read.innerHTML = readout(m, view.sel);
    };
    grid.addEventListener("click", (e) => {
      const svg = e.target.closest("svg");
      if (!svg) return;
      const b = svg.getBoundingClientRect(), x = ((e.clientX - b.left) / b.width) * W;
      const d = dec(sp[0] + ((x - PAD.l) / (W - PAD.l - PAD.r)) * (sp[1] + 10 - sp[0]));
      view.sel = d < sp[0] || d > sp[1] || d === view.sel ? null : d;
      draw();
    });
    view_.querySelector("#fs-high").innerHTML = highlights(m, S.idx || {}).map((h) => "<li>" + h + "</li>").join("");
    draw();
    window.scrollTo(0, 0);
  }

  const api = { show, add, model, byDecade, highlights, span, view, MIN_N, COMPLETE_BEFORE };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
