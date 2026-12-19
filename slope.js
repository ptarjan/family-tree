// Slopegraph, old country against new (#viz=slope): Tufte's slopegraph. Two columns of numbers joined by lines: on the left the
// share of the family born in each country before 1900, on the right the share born in 1900 or later. Labels at both ends carry the
// country and the percent; the lines are grey except a few. No gridlines, no axes. Built in the browser from the reader's own index
// (the same {id: {n, d, pl, o, fa, mo}} app.js holds), so it shows only people this reader may see and needs no new file.
// A country is the one the birth place is in today (`o`, the 13th member of a card: origin_region.region at build time, the origins view's field), so a birth in Kassa in 1890
// counts for Slovakia, never for "Austria-Hungary". Two charts: everyone in the reader's index (each person once), and the home
// person's direct ancestors only, each counted by the share of the home person's ancestry they carry (1/2^n for generation n).
// A tap on a country (a line or a label) lists its people as #p= links.
"use strict";
const FamilySlope = (function () {
  const CUT = 1900;                    // the two columns: born before, born in or after
  const SHOW_MIN = 2;                  // a country with less than this percent in both columns is folded into "Other"
  const HIGHLIGHT = { Hungary: "#c2493d", Canada: "#2f7fc1", Germany: "#7d6c5a", USA: "#e0962b", Ukraine: "#c9ae12", England: "#3f9b6e" };
  const MAXGEN = 12;                   // deepest generation counted for the ancestors' chart
  const MIN_LIVING = 3;                // fewest living people for a country to be told apart in the column from 1900 on; fewer go into "Other"
  const LIST_CAP = 60;                 // people shown per column before "Show all"
  const FONT = '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif';
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const first = (n) => String(n || "").split(/[ ,]/)[0];
  const n0 = (n) => n.toLocaleString("en-CA");
  const state = { sel: { fam: "", anc: "" }, all: {} };   // the picked country in each chart, kept while the reader is on the page

  // the year of birth from a card's dates line: "1873–1938", "c. 1850–1902", "bap. 1772–1830", "1890–?" -> 1873 ...; 0 for
  // "living", "d. 1923" (a death only), "dates unknown"
  function birthYear(d) {
    d = String(d || "");
    if (/^(living|d\.)/i.test(d) || !/\d{4}/.test(d)) return 0;
    const m = /(\d{4})/.exec(d.split("–")[0]);
    return m ? +m[1] : 0;
  }

  // [{id, n, d, by, cty, w}] for the people with both a birth year and a birth country; `weights` is {id: w} (default: all of idx, w=1)
  function people(idx, weights) {
    const out = [];
    let skipped = 0;
    for (const id of weights ? Object.keys(weights) : Object.keys(idx || {})) {
      const c = idx[id];
      if (!c || !c.n) continue;
      const living = /^living/i.test(c.d || "");       // alive: born 1900 or later by definition, counted in that column, no year used or shown
      const by = living ? CUT : birthYear(c.d);
      if (!by || !c.o) { skipped++; continue; }
      out.push({ id, n: c.n, d: c.d, pl: c.pl, by, cty: c.o, w: weights ? weights[id] : 1, living });
    }
    return { list: out.sort((a, b) => a.living - b.living || a.by - b.by || (a.id < b.id ? -1 : 1)), skipped };
  }

  // each direct ancestor of `home` by the share of the home person's ancestry they carry: {id: w}. A slot of generation n weighs
  // 1/2^n; the same person in two slots (a family loop) adds up. People the index hides ("?") or lacks are not counted.
  function ancestorWeights(idx, home) {
    const w = {};
    let level = [home];
    for (let g = 1; g <= MAXGEN && level.length; g++) {
      const next = [];
      for (const id of level) for (const p of [idx[id] && idx[id].fa, idx[id] && idx[id].mo]) {
        if (!p || p === "?" || !idx[p]) continue;
        w[p] = (w[p] || 0) + Math.pow(2, -g);
        next.push(p);
      }
      level = next;
    }
    return w;
  }

  // the numbers: {cols: [L, R], countries: [{c, pct: [l, r], n: [l, r], ids: [[...], [...]]}], other: {...}|null, totals: [wL, wR], counts: [nL, nR]}
  function tally(list, cut = CUT) {
    const per = new Map();
    const tot = [0, 0], cnt = [new Set(), new Set()];
    const liv = new Map();                         // living people per country: a country with fewer than MIN_LIVING of them does not tell them apart
    for (const p of list) if (p.living) liv.set(p.cty, (liv.get(p.cty) || 0) + 1);
    for (const p0 of list) {
      const p = p0.living && liv.get(p0.cty) < MIN_LIVING ? Object.assign({}, p0, { cty: "Other" }) : p0;
      const k = p.by < cut ? 0 : 1;
      tot[k] += p.w; cnt[k].add(p.id);
      if (!per.has(p.cty)) per.set(p.cty, { c: p.cty, w: [0, 0], ids: [new Set(), new Set()] });
      const e = per.get(p.cty);
      e.w[k] += p.w; e.ids[k].add(p.id);
    }
    const pct = (w, k) => (tot[k] ? (100 * w) / tot[k] : 0);
    const rows = [...per.values()].map((e) => ({ c: e.c, pct: [pct(e.w[0], 0), pct(e.w[1], 1)], n: [e.ids[0].size, e.ids[1].size], ids: e.ids }));
    rows.sort((a, b) => b.pct[0] + b.pct[1] - a.pct[0] - a.pct[1] || (a.c < b.c ? -1 : 1));
    return { rows, totals: tot, counts: [cnt[0].size, cnt[1].size] };
  }

  // the rows to draw: countries of SHOW_MIN percent or more in a column, the highlighted ones whenever they are there at all, and
  // one "Other" row for the rest
  function shown(t) {
    const keep = [], rest = [];
    for (const r of t.rows) {
      if (r.c === "Other") continue;
      (Math.max(...r.pct) >= SHOW_MIN || (HIGHLIGHT[r.c] && Math.max(...r.pct) >= 0.5) ? keep : rest).push(r);
    }
    const solo = t.rows.find((r) => r.c === "Other");   // living people of the countries with too few of them
    if (solo) rest.push(solo);
    if (rest.length) {
      const other = { c: "Other", other: rest.filter((r) => r !== solo).length, pct: [0, 0], n: [0, 0], ids: [new Set(), new Set()] };
      for (const r of rest) for (const k of [0, 1]) { other.pct[k] += r.pct[k]; other.n[k] += r.n[k]; r.ids[k].forEach((i) => other.ids[k].add(i)); }
      keep.push(other);
    }
    return keep;
  }

  const pctText = (x) => (x > 0 && x < 1 ? "<1%" : Math.round(x) + "%");

  // one plain sentence from the numbers: the leading country on each side
  function headline(t, who, cut = CUT) {
    const lead = (k) => t.rows.filter((r) => r.c !== "Other" && r.pct[k] > 0).sort((a, b) => b.pct[k] - a.pct[k])[0];
    const a = lead(0), b = lead(1);
    if (!t.counts[0] || !t.counts[1] || !a || !b) return "";
    const pa = Math.round(a.pct[0]), pb = Math.round(b.pct[1]);
    if (a.c === b.c) {
      return a.c + " led both times: " + pa + "% of " + who + " was born there before " + cut + ", and " + pb + "% from " + cut + " on.";
    }
    return "Before " + cut + ", " + pa + "% of " + who + " was born in " + a.c + "; from " + cut + " on, " + pb + "% in " + b.c + ".";
  }

  // positions the labels of one column: nearest to their value, but never closer than `gap`
  function dodge(items, gap, top) {
    items.sort((a, b) => a.y - b.y);
    let prev = top - gap;
    for (const it of items) { it.ly = Math.max(it.y, prev + gap); prev = it.ly; }
  }

  // the SVG: {svg, height}. `sel` is the picked country (or "")
  function draw(rows, t, W, sel, labels) {
    const small = W < 520;
    const fs = small ? 13 : 15, gap = small ? 17 : 20;
    const labW = small ? 100 : 136;                         // room for "Germany 12%"
    const xL = labW + 8, xR = W - labW - 8;
    const top = 62, plotH = small ? 330 : 400;
    const max = Math.max(10, ...rows.map((r) => Math.max(...r.pct)));
    const Y = (p) => top + plotH * (1 - p / max);
    const L = rows.map((r) => ({ r, y: Y(r.pct[0]) })), R = rows.map((r) => ({ r, y: Y(r.pct[1]) }));
    dodge(L, gap, top); dodge(R, gap, top);
    const end = Math.max(...L.map((x) => x.ly), ...R.map((x) => x.ly), top + plotH) + 22;
    const ly = new Map(L.map((x) => [x.r, x.ly])), ry = new Map(R.map((x) => [x.r, x.ly]));
    const room = Math.floor((labW - 14) / (fs * 0.52)) - 4;  // characters of a name beside its percent ("Germany 12%"); a longer name is cut with an ellipsis
    const cut = (x) => (x.length > room + 3 ? x.slice(0, room).trim() + "\u2026" : x);
    const name = (r) => (r.other > 1 ? "Other (" + r.other + " countries)" : r.other === 1 ? "Other (1 country)" : r.c === "Other" ? "Other" : r.c);
    let s = '<svg class="sl-svg" viewBox="0 0 ' + W + " " + end + '" width="' + W + '" height="' + end + '" role="img" aria-label="' + esc(labels.aria) + '" style="font-family:' + FONT + '">';
    s += '<text class="sl-colh" x="' + xL + '" y="20" text-anchor="middle">' + esc(labels.left) + '</text><text class="sl-cols" x="' + xL + '" y="38" text-anchor="middle">' + esc(labels.leftSub) + "</text>";
    s += '<text class="sl-colh" x="' + xR + '" y="20" text-anchor="middle">' + esc(labels.right) + '</text><text class="sl-cols" x="' + xR + '" y="38" text-anchor="middle">' + esc(labels.rightSub) + "</text>";
    const order = [...rows].sort((a, b) => (sel === a.c ? 1 : sel === b.c ? -1 : (HIGHLIGHT[a.c] ? 1 : 0) - (HIGHLIGHT[b.c] ? 1 : 0)));  // picked and highlighted on top
    for (const r of order) {
      const y1 = ly.get(r), y2 = ry.get(r), col = HIGHLIGHT[r.c];
      const cls = "sl-c" + (col ? " hi" : "") + (r.c === "Other" ? " ot" : "") + (sel === r.c ? " on" : sel ? " dim" : "");
      const tl = pctText(r.pct[0]), tr = pctText(r.pct[1]), nm = name(r);
      s += '<g class="' + cls + '" data-c="' + esc(r.c) + '" role="button" tabindex="0" aria-pressed="' + (sel === r.c) + '" aria-label="' + esc(nm + ": " + tl + " before " + CUT + ", " + tr + " from " + CUT + " on") + '">';
      s += '<line class="sl-hit" x1="' + xL + '" y1="' + y1.toFixed(1) + '" x2="' + xR + '" y2="' + y2.toFixed(1) + '"/>';
      s += '<line class="sl-ln" x1="' + xL + '" y1="' + y1.toFixed(1) + '" x2="' + xR + '" y2="' + y2.toFixed(1) + '"' + (col && sel !== r.c ? ' style="stroke:' + col + '"' : "") + "/>";
      s += '<circle class="sl-dot" cx="' + xL + '" cy="' + y1.toFixed(1) + '" r="2.6"' + (col && sel !== r.c ? ' style="fill:' + col + '"' : "") + "/>";
      s += '<circle class="sl-dot" cx="' + xR + '" cy="' + y2.toFixed(1) + '" r="2.6"' + (col && sel !== r.c ? ' style="fill:' + col + '"' : "") + "/>";
      s += '<text class="sl-lab" x="' + (xL - 9) + '" y="' + (y1 + fs * 0.34).toFixed(1) + '" text-anchor="end" font-size="' + fs + '">' + esc(r.c === "Other" ? "Other" : cut(nm)) + " <tspan class=\"sl-n\">" + tl + "</tspan></text>";
      s += '<text class="sl-lab" x="' + (xR + 9) + '" y="' + (y2 + fs * 0.34).toFixed(1) + '" text-anchor="start" font-size="' + fs + '"><tspan class="sl-n">' + tr + "</tspan> " + esc(r.c === "Other" ? "Other" : cut(nm)) + "</text>";
      s += "</g>";
    }
    return { svg: s + "</svg>", height: end };
  }

  // people of a picked country, one list per column: "Name, 1873–1938, Town, Country" with a #p= link
  function listHTML(r, t, byId, who) {
    const col = (k, title) => {
      const ids = [...r.ids[k]].map((id) => byId.get(id)).sort((a, b) => a.by - b.by || (a.n < b.n ? -1 : 1));
      if (!ids.length) return "";
      const li = (p, hide) => '<li' + (hide ? ' class="more" hidden' : "") + '><a href="#p=' + esc(p.id) + '">' + esc(p.n) + '</a> <span class="sl-y">' + esc(p.d) + "</span>" +
        (p.pl ? ' <span class="sl-pl">' + esc(p.pl.replace(/^bap\. /, "")) + "</span>" : "") + (p.w !== 1 ? ' <span class="sl-w">' + (p.w * 100 < 1 ? "<1" : Math.round(p.w * 100)) + "% of " + esc(who) + "</span>" : "") + "</li>";
      return "<div class=\"sl-col\"><h3>" + esc(title) + " <span class=\"sl-count\">" + n0(ids.length) + (ids.length === 1 ? " person" : " people") + "</span></h3><ul>" +
        ids.map((p, i) => li(p, i >= LIST_CAP)).join("") + "</ul>" +
        (ids.length > LIST_CAP ? '<button type="button" class="sl-all">Show all ' + n0(ids.length) + "</button>" : "") + "</div>";
    };
    return col(0, "Born before " + CUT) + col(1, "Born " + CUT + " or later");
  }

  function section(host, key, cfg) {
    const t = tally(cfg.list);
    const rows = shown(t);
    const byId = new Map(cfg.list.map((p) => [p.id, p]));
    const head = headline(t, cfg.who);
    host.innerHTML = "<h2>" + esc(cfg.title) + "</h2>" + (head ? '<p class="sl-head">' + esc(head) + "</p>" : "") +
      (t.counts[0] && t.counts[1]
        ? '<div class="sl-plot"></div><div class="sl-pick" aria-live="polite"></div><p class="note sl-foot">' + esc(cfg.foot(t)) + "</p>"
        : '<p class="note">There are not enough dated births to draw this.</p>');
    if (!(t.counts[0] && t.counts[1])) return () => {};
    const plot = host.querySelector(".sl-plot"), pick = host.querySelector(".sl-pick");
    let lastW = 0;
    const paint = () => {
      const W = Math.max(300, Math.floor(plot.clientWidth || 300));
      const sel = state.sel[key];
      const fmt = (k) => n0(t.counts[k]) + (t.counts[k] === 1 ? " person" : " people");
      const d = draw(rows, t, W, rows.some((r) => r.c === sel) ? sel : "", {
        left: "Born before " + CUT, right: "Born " + CUT + " or later", leftSub: fmt(0), rightSub: fmt(1),
        aria: cfg.title + ": share born in each country, before " + CUT + " and from " + CUT + " on",
      });
      plot.innerHTML = d.svg; lastW = W;
      const r = rows.find((x) => x.c === sel);
      pick.innerHTML = r ? '<div class="sl-pickhead"><strong>' + esc(r.c === "Other" ? "Other countries" : r.c) + "</strong> <button type=\"button\" class=\"sl-clear\">Clear</button></div>" +
        '<div class="sl-cols2">' + listHTML(r, t, byId, cfg.who) + "</div>" : '<p class="note sl-hint">Tap a country to see who was born there.</p>';
    };
    const choose = (c) => { state.sel[key] = state.sel[key] === c ? "" : c; paint(); };
    host.addEventListener("click", (e) => {
      const g = e.target.closest && e.target.closest(".sl-c");
      if (g && host.contains(g)) return choose(g.getAttribute("data-c"));
      if (e.target.closest && e.target.closest(".sl-clear")) return choose(state.sel[key]);
      const b = e.target.closest && e.target.closest(".sl-all");
      if (b) { b.parentNode.querySelectorAll("li.more").forEach((li) => (li.hidden = false)); b.remove(); }
    });
    host.addEventListener("keydown", (e) => {
      const g = e.target.closest && e.target.closest(".sl-c");
      if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); choose(g.getAttribute("data-c")); }
    });
    paint();
    return () => { if (Math.abs((plot.clientWidth || 300) - lastW) > 1) paint(); };
  }

  // idx: the reader's index; home: the person whose ancestors the second chart follows
  function render(view, o) {
    const idx = o.idx, home = o.home, h = idx[home];
    const who = first(h && h.n) || "the family";
    view.innerHTML = '<div class="sl"><h1>Old country, new country</h1>' +
      '<p class="sl-intro">Where people were born, before 1900 and since. Each line is a country: its share of the people born in the years on the left, and in the years on the right.</p>' +
      '<section class="sl-sec" id="sl-fam"></section><section class="sl-sec" id="sl-anc"></section>' +
      '<p class="note sl-end">Countries are the ones the birthplaces are in today, so a birth in Kassa in 1890 counts for Slovakia. People who are living count in the column from 1900 on, with no birth year used or shown, and a country with fewer than 3 of them goes into Other; people whose birth year or birth country is not known are left out; nobody counts for two countries. A baptism place stands in for a missing birth place.</p></div>';
    const fam = people(idx);
    const anc = people(idx, ancestorWeights(idx, home));
    const redraws = [
      section(view.querySelector("#sl-fam"), "fam", {
        title: "The whole family", who: "the family", list: fam.list,
        foot: (t) => n0(t.counts[0] + t.counts[1]) + " people counted of " + n0(Object.keys(idx).length) + " in your tree; " + n0(fam.skipped) + " left out. Each person counts once.",
      }),
      section(view.querySelector("#sl-anc"), "anc", {
        title: who + "'s direct ancestors", who: who + "'s ancestry", list: anc.list,
        foot: (t) => n0(t.counts[0] + t.counts[1]) + " ancestors counted. Each counts for the share of " + who + "'s ancestry they carry: a parent 1/2, a grandparent 1/4, a great-grandparent 1/8, and so on; " +
          "an ancestor whose birth year or country is not known is left out, and each column adds up to 100% of those who are known.",
      }),
    ];
    if (window.ResizeObserver) {
      const ro = new ResizeObserver(() => { if (!view.isConnected || !view.querySelector(".sl")) return ro.disconnect(); redraws.forEach((f) => f()); });
      ro.observe(view);
    }
  }

  return { render, birthYear, people, ancestorWeights, tally, shown, headline };
})();
if (typeof window !== "undefined") window.FamilySlope = FamilySlope;
if (typeof module !== "undefined") module.exports = FamilySlope;
