"use strict";
// Lifespans over time (#viz=lifespans): how long the people this reader can see lived, by the year they were born.
// Built in the browser from the reader's own decrypted index (state.idx), so a share link only ever sees its own people:
// nothing here is stored or sent anywhere. A person counts when the card's dates line holds both a birth year and a death
// year ("1890–1970", "c. 1850–1902"); a living person's card says "living" with no birth year, so people still alive cannot be
// drawn or counted here; one with a baptism-only, "bef." or "aft."
// year, one year or none is left out. Age is death year minus birth year (it can be a year out either way).
const Lifespans = (function () {
  const YEARS = /^(c\. )?(\d{4})–(c\. )?(\d{4})$/;
  const NOW = new Date().getFullYear();
  // People born before this have all but certainly died, so their decade's dead are the whole decade and its average is a whole life's.
  // From here on many are still living and the index does not hold them (a living person's card has no dates), so those decades
  // hold only the early dead: no average is drawn for them and the chart says so.
  const COMPLETE_BEFORE = 1930;
  const MIN_DECADE = 10; // fewest people for a decade's average and spread to be drawn
  const MIN_COUNTRY = 20; // fewest people for a country to be in the menu
  const view = { sex: "", cty: "", kids: true }; // the toggles, kept while the reader comes back to the page
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const plural = (n, one, many) => n.toLocaleString("en-CA") + " " + (n === 1 ? one : many);

  // the country of a birth place "Town, Country" (a baptism place is marked "bap. "); "" when the card has none
  function countryOf(pl) {
    const parts = String(pl || "").replace(/^bap\. /, "").split(",");
    return parts.length > 1 ? parts[parts.length - 1].trim() : "";
  }

  // [{id, n, d, by, dy, age, sex, cty, approx}] for every person in idx with both years
  function people(idx) {
    const out = [];
    for (const [id, c] of Object.entries(idx || {})) {
      const m = YEARS.exec(c.d || "");
      if (!m || !c.n) continue;
      const by = +m[2], dy = +m[4], age = dy - by;
      if (age < 0 || age > 110) continue;
      out.push({ id, n: c.n, d: c.d, by, dy, age, sex: c.x === "M" || c.x === "F" ? c.x : "", cty: countryOf(c.pl), approx: !!(m[1] || m[3]) });
    }
    return out.sort((a, b) => a.by - b.by || (a.id < b.id ? -1 : 1));
  }

  const decadeOf = (p) => Math.floor(p.by / 10) * 10;
  const older = (a, b) => b.age - a.age || a.by - b.by || (a.id < b.id ? -1 : 1);
  function quantile(sorted, q) {
    if (!sorted.length) return NaN;
    const i = (sorted.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
  }
  // {n, mean, p25, med, p75, u5, u15}
  function stats(list) {
    const ages = list.map((p) => p.age).sort((a, b) => a - b);
    const n = ages.length;
    return { n, mean: n ? ages.reduce((s, a) => s + a, 0) / n : NaN, p25: quantile(ages, 0.25), med: quantile(ages, 0.5), p75: quantile(ages, 0.75),
      u5: ages.filter((a) => a < 5).length, u15: ages.filter((a) => a < 15).length };
  }
  function decades(list) { // Map decade -> people, in order
    const m = new Map();
    for (const p of list) { const d = decadeOf(p); if (!m.has(d)) m.set(d, []); m.get(d).push(p); }
    return new Map([...m].sort((a, b) => a[0] - b[0]));
  }
  const link = (p, text) => '<a href="#p=' + esc(p.id) + '">' + esc(text || p.n) + "</a>";
  const years = (p) => esc(p.d);

  // The plainly worded lines under the chart. Each line says something the others do not, and a person is named (linked) in at most
  // one of them: a record holder who is already named is not named again, and a line that would only repeat a name goes without it.
  // `base` is everyone the sex and country toggles leave, `shown` the same less the children if they are left out.
  function highlights(base, shown, allCountries) {
    const out = [], named = new Set();
    if (!base.length) return out;
    const best = (list) => { const p = list.slice().sort(older)[0]; return p && !named.has(p.id) ? p : undefined; }; // the longest-lived of the list, unless already named
    const name = (p, text) => { named.add(p.id); return link(p, text); };
    if (view.sex) {
      const p = best(shown.length ? shown : base);
      if (p) out.push("Longest life: " + name(p) + " lived " + p.age + " years (" + years(p) + ").");
    } else {
      for (const [s, word] of [["F", "woman"], ["M", "man"]]) {
        const p = best(shown.filter((p) => p.sex === s));
        if (p) out.push("Longest-lived " + word + ": " + name(p) + ", " + p.age + " years (" + years(p) + ").");
      }
    }
    // children, one line: the decade with the most who died before 5, and the one with the highest share
    const rows = [...decades(base.filter((p) => p.by < COMPLETE_BEFORE))].map(([d, l]) => [d, l, l.filter((p) => p.age < 5)]).filter((r) => r[2].length);
    if (rows.length) {
      const most = rows.slice().sort((a, b) => b[2].length - a[2].length || a[0] - b[0])[0];
      const big = rows.filter((r) => r[1].length >= 10 && r[2].length >= 2);
      const worst = big.length ? big.slice().sort((a, b) => b[2].length / b[1].length - a[2].length / a[1].length || a[0] - b[0])[0] : most;
      const pc = (r) => Math.round((100 * r[2].length) / r[1].length) + "%";
      let t = worst[0] === most[0]
        ? "Children died most in the " + most[0] + "s: " + plural(most[2].length, "person", "people") + " (" + pc(most) + " of those born then) did not reach 5."
        : "Most children who died before 5 were born in the " + most[0] + "s (" + most[2].length + ", " + pc(most) + " of those born then); the highest share was in the " + worst[0] +
          "s (about 1 in " + Math.round(worst[1].length / worst[2].length) + ").";
      const eg = most[2].filter((p) => !named.has(p.id)).slice(0, 2).map((p) => name(p) + " (" + years(p) + ")");
      out.push(t + (eg.length ? " For example " + eg.join(" and ") + "." : ""));
    }
    // averages, one line: the decade whose people lived longest against the earliest group (only decades whose people have all died)
    const full = [...decades(shown)].filter(([d, l]) => d < COMPLETE_BEFORE && l.length >= 10).map(([d, l]) => [d, l, stats(l)]);
    if (full.length >= 2) {
      const top = full.slice().sort((a, b) => b[2].mean - a[2].mean || a[0] - b[0])[0];
      const early = shown.filter((p) => p.by < 1880);
      let t = "People born in the " + top[0] + "s lived longest on average, " + Math.round(top[2].mean) + " years";
      if (early.length >= 20 && top[0] >= 1880) t += ", against " + Math.round(stats(early).mean) + " for those born before 1880";
      out.push(t + ".");
    }
    if (!view.cty && allCountries) {
      const by = new Map();
      for (const p of shown.filter((p) => p.cty && p.by < COMPLETE_BEFORE)) { if (!by.has(p.cty)) by.set(p.cty, []); by.get(p.cty).push(p); }
      const rowsC = [...by].filter(([, l]) => l.length >= 15).map(([c, l]) => [c, l, stats(l).mean]).sort((a, b) => b[2] - a[2] || (a[0] < b[0] ? -1 : 1));
      if (rowsC.length >= 2) {
        const t = rowsC[0];
        out.push("Of the countries people were born in (before " + COMPLETE_BEFORE + "), the longest average life was in " + esc(t[0]) + ": " + Math.round(t[2]) + " years.");
      }
    }
    return out;
  }

  // The decades whose survival estimate (km: {decade: [people, median, p25, p75, living]}) is shown, as a list of decades from COMPLETE_BEFORE - 10
  // on: it runs while the median is known, at least half of the decade is known to have died, and (past the first decade after the cut, which sets
  // the level) the median does not fall below that level. Recent births are recorded unevenly (early deaths are known, the living are not
  // all in the tree), so an estimate there could read as a fall in lives that is only a gap in the records; the line stops before it.
  function trusted(km) {
    const out = [], ref = km && km[COMPLETE_BEFORE + 10];
    for (let d = COMPLETE_BEFORE - 10; km && km[d]; d += 10) {
      const [n, med, , , living] = km[d];
      if (med === null || (n - living) * 2 < n) break;
      if (d > COMPLETE_BEFORE + 10 && ref && ref[1] !== null && med < ref[1]) break;
      out.push(d);
    }
    return out;
  }

  // ---------- the chart ----------
  const SVG_PAD = { l: 34, r: 10, t: 10, b: 30 };
  function niceStep(span, px, minPx) { // the smallest of 10, 25, 50, 100 whose ticks are at least minPx apart
    for (const s of [10, 25, 50, 100]) if ((px * s) / span >= minPx) return s;
    return 100;
  }
  // the plot geometry shared by the drawing and the tapping: dots keep their position so a tap finds the nearest one
  function layout(list, W, H, dots) {
    const x0 = Math.min(...list.map((p) => p.by), 1900), x1 = Math.max(...list.map((p) => p.by), 1900);
    const lo = Math.floor(x0 / 10) * 10, hi = Math.floor(x1 / 10) * 10 + 10;
    const maxAge = Math.max(100, Math.ceil(Math.max(...list.map((p) => p.age), 0) / 10) * 10);
    const pw = W - SVG_PAD.l - SVG_PAD.r, ph = H - SVG_PAD.t - SVG_PAD.b;
    const X = (y) => SVG_PAD.l + ((y - lo) / (hi - lo)) * pw;
    const Y = (a) => SVG_PAD.t + ph - (a / maxAge) * ph;
    return { lo, hi, maxAge, pw, ph, X, Y, dots };
  }
  function jitter(id) { // the same small sideways nudge every time, so dots in one year do not sit on one line
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
    return ((h >>> 0) % 1000) / 1000 - 0.5;
  }
  function chart(list, W, kmAll, kmPts, stopAt) {
    const H = Math.max(300, Math.min(520, Math.round(W * 0.6)));
    if (!list.length) return { svg: "", g: null, hits: [], decs: [] };
    const g = layout(list, W, H), r = W < 600 ? 2.3 : 2.9, hits = [];
    const yearW = g.pw / (g.hi - g.lo);
    let s = '<svg viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="Age at death of each person against the year they were born">';
    for (let a = 0; a <= g.maxAge; a += 10) {
      const y = g.Y(a);
      s += '<line class="grid' + (a % 20 ? " fine" : "") + '" x1="' + SVG_PAD.l + '" x2="' + (W - SVG_PAD.r) + '" y1="' + y + '" y2="' + y + '"/>';
      if (a % 20 === 0) s += '<text class="tick" x="' + (SVG_PAD.l - 5) + '" y="' + (y + 4) + '" text-anchor="end">' + a + "</text>";
    }
    const step = niceStep(g.hi - g.lo, g.pw, 54);
    for (let yr = Math.ceil(g.lo / step) * step; yr <= g.hi; yr += step) {
      const x = g.X(yr);
      s += '<line class="grid vert" x1="' + x + '" x2="' + x + '" y1="' + SVG_PAD.t + '" y2="' + (H - SVG_PAD.b) + '"/>' +
        '<text class="tick" x="' + x + '" y="' + (H - SVG_PAD.b + 16) + '" text-anchor="middle">' + yr + "</text>";
    }
    // each decade's spread (the middle half) as a band and its average as a bar; consecutive decades are joined by a thin line
    const dec = [...decades(list)].filter(([d, l]) => d < COMPLETE_BEFORE && l.length >= MIN_DECADE).map(([d, l]) => [d, stats(l)]);
    let prev = null, line = "";
    if (g.hi > COMPLETE_BEFORE) { // the generations still being lived: the dead among them are only the early dead
      const xc = g.X(COMPLETE_BEFORE);
      s += '<rect class="cut" x="' + xc + '" y="' + SVG_PAD.t + '" width="' + (g.X(g.hi) - xc) + '" height="' + g.ph + '"/>' +
        '<text class="cutnote" x="' + (g.X(g.hi) - 6) + '" y="' + (SVG_PAD.t + 16) + '" text-anchor="end">most still living</text>';
      if (kmPts && stopAt < g.hi) { // later decades: the estimate is not trusted, so they are greyed further
        const xs2 = g.X(stopAt);
        s += '<rect class="cut deep" x="' + xs2 + '" y="' + SVG_PAD.t + '" width="' + (g.X(g.hi) - xs2) + '" height="' + g.ph + '"/>' +
          '<text class="cutnote" x="' + (g.X(g.hi) - 6) + '" y="' + (SVG_PAD.t + 32) + '" text-anchor="end">too many still living to tell</text>';
      }
    }
    // nobody born in a year can be older than this line: the dots cannot rise above it
    const yTop = NOW - g.maxAge, xs = Math.max(g.lo, yTop);
    s += '<line class="limit" x1="' + g.X(xs) + '" y1="' + g.Y(NOW - xs) + '" x2="' + g.X(Math.min(g.hi, NOW)) + '" y2="' + g.Y(Math.max(0, NOW - Math.min(g.hi, NOW))) + '"/>';
    for (const [d, st] of dec) {
      const xa = g.X(d), xb = g.X(d + 10), ym = g.Y(st.mean);
      s += '<rect class="band" x="' + xa + '" y="' + g.Y(st.p75) + '" width="' + (xb - xa) + '" height="' + Math.max(1, g.Y(st.p25) - g.Y(st.p75)) + '"/>';
      line += '<line class="mean" x1="' + xa + '" x2="' + xb + '" y1="' + ym + '" y2="' + ym + '"/>';
      if (prev && prev[0] + 10 === d) line += '<line class="join" x1="' + g.X(prev[0] + 5) + '" x2="' + g.X(d + 5) + '" y1="' + g.Y(prev[1].mean) + '" y2="' + ym + '"/>';
      prev = [d, st];
    }
    const decs = [...decades(list)].map(([d, l]) => ({ decade: d, xa: g.X(d), xb: g.X(d + 10), st: stats(l), km: kmAll && kmAll[d], ok: !!kmPts && d < stopAt }));
    let dots = "";
    for (const p of list) {
      const x = g.X(p.by + 0.5) + jitter(p.id) * Math.min(yearW, 4), y = g.Y(p.age);
      dots += '<circle class="dot ' + (p.sex || "u") + (p.approx ? " ap" : "") + '" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r + '"/>';
      hits.push({ x, y, p, r: 14 });
    }
    let est = "";
    if (kmPts) { // the survival-aware median (the living counted), dashed, up to the last decade where at least half have died
      const xy = kmPts.map(([d, e]) => [g.X(d + 5), g.Y(e[1])]);
      est = '<polyline class="kmline" points="' + xy.map((q) => q[0].toFixed(1) + "," + q[1].toFixed(1)).join(" ") + '"/>' +
        xy.map((q) => '<circle class="kmdot" cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="4"/>').join("");
      const last = xy[xy.length - 1], room = W - SVG_PAD.r - last[0];
      if (room >= 170) est += '<text class="kmnote" x="' + (last[0] + 9) + '" y="' + (last[1] - 9).toFixed(1) + '">estimated, many still living</text>';
      else est += '<text class="kmnote" x="' + (W - SVG_PAD.r - 2) + '" y="' + (last[1] + 26).toFixed(1) + '" text-anchor="end">estimated,<tspan x="' + (W - SVG_PAD.r - 2) + '" dy="14">many still living</tspan></text>';
    }
    s += dots + line + est + '<g id="ls-sel"></g></svg>';
    return { svg: s, g, hits, decs, H };
  }

  // ---------- the page ----------
  function show(state) {
    document.title = "Lifespans - Family tree";
    const all = people(state.idx);
    const view_ = document.getElementById("view");
    const countries = [...all.reduce((m, p) => (p.cty ? m.set(p.cty, (m.get(p.cty) || 0) + 1) : m), new Map())]
      .filter(([, n]) => n >= MIN_COUNTRY).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    if (view.cty && !countries.some(([c]) => c === view.cty)) view.cty = "";
    const seg = (name, items) => '<div class="ls-seg" role="group" data-k="' + name + '">' +
      items.map(([v, label]) => '<button type="button" data-v="' + esc(v) + '">' + label + "</button>").join("") + "</div>";
    view_.innerHTML = '<div class="ls">' +
      "<h1>How long people lived</h1>" +
      '<p class="note" id="ls-intro"></p>' +
      '<div class="ls-controls">' +
      seg("sex", [["", "Everyone"], ["M", "Men"], ["F", "Women"]]) +
      '<label class="ls-cty">Born in <select id="ls-cty"><option value="">any country</option>' +
      countries.map(([c, n]) => '<option value="' + esc(c) + '">' + esc(c) + " (" + n.toLocaleString("en-CA") + ")</option>").join("") + "</select></label>" +
      seg("kids", [["1", "With children"], ["0", "Adults only (15 and over)"]]) + "</div>" +
      '<p class="ls-legend"><span class="sw dot M"></span> men <span class="sw dot F"></span> women <span class="sw dot u"></span> not known ' +
      '<span class="sw dot ap"></span> a year is approximate <span class="sw mean"></span> average <span class="sw band"></span> the middle half <span class="sw cut"></span> most still living <span class="sw est" id="ls-estsw"></span><span id="ls-esttxt">estimated median, counting the living</span></p>' +
      '<p class="note" id="ls-kmnote" hidden>The dashed estimate is for everyone, so it is hidden while a sex, country or adults-only choice is on.</p>' +
      '<div class="ls-plot" id="ls-plot"></div>' +
      '<div class="ls-pick" id="ls-pick" aria-live="polite"></div>' +
      '<h2>Highlights</h2><ul class="ls-high" id="ls-high"></ul>' +
      '<details class="ls-table"><summary>The numbers, decade by decade</summary><div id="ls-rows"></div></details>' +
      '<p class="note" id="ls-foot"></p></div>';
    const $ = (s) => view_.querySelector(s);
    $("#ls-cty").value = view.cty;
    let sel = null, drawn = null, drawnW = 0, hasKm = false, trust = new Set();

    function current() {
      const base = all.filter((p) => (!view.sex || p.sex === view.sex) && (!view.cty || p.cty === view.cty));
      return { base, shown: view.kids ? base : base.filter((p) => p.age >= 15) };
    }
    function pickHint() {
      $("#ls-pick").innerHTML = '<span class="hint">Tap a dot to see who it is. Tap the years along the bottom for a decade\'s figures.</span>';
    }
    function pick(h) {
      sel = h && h.p ? h.p.id : null;
      const g = $("#ls-sel");
      if (!h) { if (g) g.innerHTML = ""; pickHint(); return; }
      if (h.p) {
        const p = h.p;
        if (g) g.innerHTML = '<circle class="ring" cx="' + h.x.toFixed(1) + '" cy="' + h.y.toFixed(1) + '" r="7"/>';
        $("#ls-pick").innerHTML = '<a class="go" href="#p=' + esc(p.id) + '"><b>' + esc(p.n) + "</b><span> " + esc(p.d) + ", " + (p.age === 0 ? "died in the first year" : "died aged " + p.age) +
          (p.cty ? ", born in " + esc(p.cty) : "") + (p.approx ? " (a year is approximate)" : "") + '</span><span class="open">Open page ›</span></a>';
      } else {
        const s = h.st;
        if (g) g.innerHTML = '<rect class="decade" x="' + h.xa + '" y="' + SVG_PAD.t + '" width="' + (h.xb - h.xa) + '" height="' + (drawn.H - SVG_PAD.t - SVG_PAD.b) + '"/>';
        const k = h.decade >= COMPLETE_BEFORE ? h.km : null;
        if (k) { // a generation still being lived: the estimate that counts the living (lifespans_km.py), where it can be trusted
          $("#ls-pick").innerHTML = "<b>Born in the " + h.decade + "s</b><span> " + plural(k[0], "person", "people") + " in the tree, " + (k[0] - k[4]).toLocaleString("en-CA") + " known to have died and " + k[4].toLocaleString("en-CA") + " still living. " +
            (h.ok ? "Estimated median age at death " + k[1] + (k[2] !== null && k[3] !== null ? ", the middle half between " + k[2] + " and " + k[3] : "") + "."
              : "Too many are still living to tell, so no estimate is shown.") + "</span>";
          return;
        }
        $("#ls-pick").innerHTML = "<b>Born in the " + h.decade + "s</b><span> " + plural(s.n, "person", "people") +
          (h.decade < COMPLETE_BEFORE && s.n >= MIN_DECADE ? ": average " + Math.round(s.mean) + " years, the middle half between " + Math.round(s.p25) + " and " + Math.round(s.p75) : "") +
          (h.decade < COMPLETE_BEFORE ? "; " + s.u15 + " (" + Math.round((100 * s.u15) / s.n) + "%) died before 15." : " have died. Most people born then are still living, so no average or share is worked out for them.") + "</span>";
      }
    }
    function nearest(e) {
      const svg = $("#ls-plot svg");
      if (!svg || !drawn) return null;
      const b = svg.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
      if (y > drawn.H - SVG_PAD.b) return drawn.decs.find((d) => x >= d.xa && x < d.xb) || null; // the year labels: that decade
      let best = null, bd = Infinity;
      for (const h of drawn.hits) { // the nearest dot within a finger's width
        const d = Math.hypot(h.x - x, h.y - y);
        if (d <= h.r && d < bd) { best = h; bd = d; }
      }
      return best;
    }
    function draw() {
      const { base, shown } = current();
      const W = Math.max(280, Math.floor($("#ls-plot").clientWidth || root.clientWidth || 320));
      drawnW = W;
      const k = state.km || null;
      const ok = k && !view.sex && !view.cty && view.kids ? trusted(k) : [];
      const pts = ok.map((d) => [d, k[d]]);
      trust = new Set(ok);
      drawn = chart(shown, W, k, pts.length >= 2 ? pts : null, ok.length ? ok[ok.length - 1] + 10 : 0);
      hasKm = pts.length >= 2;
      $("#ls-plot").innerHTML = drawn.svg || '<p class="note">Nobody in this selection has both a birth year and a death year.</p>';
      const kept = drawn.hits.find((h) => h.p && h.p.id === sel);
      pick(kept || null);
      return { base, shown };
    }
    function fill() {
      const { base, shown } = draw();
      const st = stats(shown.filter((p) => p.by < COMPLETE_BEFORE));
      $("#ls-intro").textContent = all.length
        ? plural(shown.length, "person", "people") + " shown" + (st.n ? "; those born before " + COMPLETE_BEFORE + " lived " + Math.round(st.mean) + " years on average" : "") + ". Each dot is one person: the year they were born across, the age they died up. " +
          "Dots are people who have died; for those born from " + COMPLETE_BEFORE + " on that is only the early dead, so the shaded part is cut short and does not mean lives are getting shorter. The dashed line is an estimate, worked out when the site is built, that also counts people still alive (their birth years are never shown) and stops where too many of a decade are still living to tell."
        : "Nobody you can see has both a birth year and a death year yet.";
      $("#ls-estsw").hidden = $("#ls-esttxt").hidden = !hasKm;
      $("#ls-kmnote").hidden = hasKm || !state.km || (!view.sex && !view.cty && view.kids);
      const ul = $("#ls-high");
      ul.innerHTML = highlights(base, shown, countries.length > 1).map((h) => "<li>" + h + "</li>").join("");
      const rows = [...decades(shown)].map(([d, l]) => [d, stats(l)]);
      const latest = (d, s) => { // a generation still being lived: what died so far, and the estimate where there is one
        const k = (state.km || {})[d];
        return "<tr><td>" + d + "s</td><td>" + s.n + " died</td>" + (k && trust.has(d) && !view.sex && !view.cty
          ? "<td>about " + k[1] + " (estimate)</td><td>" + (k[2] !== null && k[3] !== null ? k[2] + " to " + k[3] : "–") + "</td><td>" + k[4] + " still living</td></tr>"
          : '<td colspan="3">' + (k ? "too many still living to tell" : "most still living") + "</td></tr>");
      };
      $("#ls-rows").innerHTML = rows.length
        ? '<table><thead><tr><th>Born</th><th>People</th><th>Average age</th><th>Middle half</th><th>Died before 15</th></tr></thead><tbody>' +
          rows.map(([d, s]) => d >= COMPLETE_BEFORE ? latest(d, s) :
            "<tr><td>" + d + "s</td><td>" + s.n + "</td><td>" + (s.n >= MIN_DECADE ? Math.round(s.mean) : "–") + "</td><td>" +
            (s.n >= MIN_DECADE ? Math.round(s.p25) + " to " + Math.round(s.p75) : "–") + "</td><td>" + Math.round((100 * s.u15) / s.n) + "%</td></tr>").join("") + "</tbody></table>"
        : "";
      $("#ls-foot").textContent = "Age is the year of death minus the year of birth, so it can be a year out. People born from " + COMPLETE_BEFORE +
        " on are only counted if they have died, so no average is worked out for them, and the highlights leave them out. A country is the one named for the birthplace as it was when the person was born.";
      for (const b of view_.querySelectorAll(".ls-seg button")) b.setAttribute("aria-pressed", String(String(b.dataset.v) === (b.parentNode.dataset.k === "sex" ? view.sex : view.kids ? "1" : "0")));
    }
    const root = $(".ls");
    root.addEventListener("click", (e) => {
      const b = e.target.closest(".ls-seg button");
      if (b) { const k = b.parentNode.dataset.k; if (k === "sex") view.sex = b.dataset.v; else view.kids = b.dataset.v === "1"; fill(); return; }
      if (e.target.closest("#ls-plot svg")) pick(nearest(e));
    });
    root.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse" && e.target.closest("#ls-plot svg")) pick(nearest(e)); });
    $("#ls-cty").addEventListener("change", (e) => { view.cty = e.target.value; fill(); });
    const redraw = () => {
      if (!root.isConnected) return window.removeEventListener("resize", redraw);
      const w = Math.floor($("#ls-plot").clientWidth);
      if (w && w !== drawnW) draw();
    };
    if (window.ResizeObserver) new ResizeObserver(redraw).observe(root);
    window.addEventListener("resize", redraw);
    pickHint();
    fill();
    window.scrollTo(0, 0);
  }

  return { show, people, stats, highlights, countryOf, trusted, view };
})();
if (typeof module !== "undefined") module.exports = Lifespans;
