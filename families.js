"use strict";
// Families through time (#viz=families): one word-sized sparkline per surname, after Tufte: how many people of that name were alive
// in each year from 1700 to today, with the busiest year marked in red. Also the small life bar beside every name in the Everyone list.
// The yearly counts come from the reader's own decrypted index (`fs`, made at build time by tools/site/families_data.py, where the
// living are counted in decade steps so no birth year is ever published); the people and names come from state.idx, so a share link
// only ever sees its own. Nothing here is stored or sent anywhere. Pure part: Families.span(dates) (for the Everyone life bar),
// Families.model(idx, fs); drawing: Families.show(view, idx, fs); Families.add(state, fs) merges an index's counts.
const Families = (function () {
  const FIRST = 1700;                       // the left edge of every line: the same years in every row, so rows compare
  const NOW = new Date().getFullYear();
  const SPAN = NOW - FIRST + 1;
  const GUESS = 65;                         // a person with a birth year and no death year counts for this many years from birth
  const MIN_LIVING = 3;                     // fewest living people for a line to count them (families_data.py)
  const GREY = 60;                          // years at the end of a line drawn grey when its living people are left out (families_data.py)
  const PARTICLES = new Set(["van", "von", "de", "der", "den", "del", "della", "di", "da", "du", "la", "le", "ten", "ter", "st", "st.", "mac", "mc"]);
  const { esc, num, fold, sayDates } = typeof Viz !== "undefined" ? Viz : require("./viz_kit.js");
  const view = { sort: "size", up: false, open: new Set() }; // kept while the reader comes back to the page

  // "A B Surname" -> "Surname"; "A van Surname" -> "van Surname"; null when the name carries no surname (a lone word, a placeholder)
  function surnameOf(n) {
    const s = String(n || "").split(",")[0].replace(/\([^)]*\)|"[^"]*"/g, " ").trim();
    const w = s.split(/\s+/).filter(Boolean);
    if (w.length < 2) return null;
    let i = w.length - 1;
    while (i > 1 && PARTICLES.has(w[i - 1].toLowerCase())) i--;
    const sur = w.slice(i).join(" ");
    return /[?\d]|^(unknown|nn|n\.n\.)$/i.test(sur) ? null : sur;
  }

  const LIFE = /^(?:(?:c\.|bap\.|bef\.|aft\.) )?(\d{4})(?:–(?:(?:c\.|bef\.|aft\.) )?(\d{4}|\?)?)?$/;
  const DIED = /^d\. (?:(?:c\.|bef\.|aft\.) )?(\d{4})$/;
  // {from, to, guess} for a card's dates line: the first and last year the person is known (or, with no death year, taken) to be
  // alive; guess is true when `to` is the birth year plus GUESS. null for "living", "dates unknown" and anything with no year.
  function span(d) {
    d = String(d || "").trim();
    let m = DIED.exec(d);
    if (m) return { from: +m[1], to: +m[1], guess: false };
    m = LIFE.exec(d);
    if (!m) return null;
    const b = +m[1];
    if (m[2] && m[2] !== "?") return +m[2] >= b ? { from: b, to: +m[2], guess: false } : null;
    return { from: b, to: Math.min(b + GUESS, NOW), guess: true };
  }

  // the rows, one for each surname the index holds counts for: {key, name, spellings, n, dated, series (alive per year from FIRST to
  // end), end, grey, first, last, peak, top, people}. A grey line has no living people in it, so its busiest year is looked for before
  // the grey years only.
  function model(idx, fs) {
    const counts = fs && fs.s ? fs.s : {}, end = fs && fs.e ? fs.e : NOW, n = end - FIRST + 1;
    const groups = new Map();
    for (const [id, c] of Object.entries(idx || {})) {
      const sur = surnameOf(c.n);
      if (!sur) continue;
      const key = fold(sur);
      if (!counts[key]) continue;
      let g = groups.get(key);
      if (!g) groups.set(key, g = { key, spell: new Map(), people: [] });
      g.spell.set(sur, (g.spell.get(sur) || 0) + 1);
      g.people.push({ id, n: c.n, d: c.d || "", s: span(c.d) });
    }
    const rows = [];
    for (const g of groups.values()) {
      const spell = [...g.spell].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
      const [grey, y0, ...run] = counts[g.key];
      const series = new Int32Array(n);
      run.forEach((v, i) => { if (y0 - FIRST + i < n) series[y0 - FIRST + i] = v; });
      const upto = grey ? end - GREY : end;
      let peak = null, top = 0, first = null, last = null;
      for (let i = 0; i < n; i++) {
        if (series[i] && first === null) first = FIRST + i;
        if (series[i]) last = FIRST + i;
        if (FIRST + i <= upto && series[i] > top) { top = series[i]; peak = FIRST + i; }
      }
      const dated = g.people.filter((p) => p.s).length;
      g.people.sort((a, b) => (a.s ? a.s.from : 9999) - (b.s ? b.s.from : 9999) || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0) || (a.id < b.id ? -1 : 1));
      const old = g.people[0].s;              // the line starts at FIRST, but the "First" column names the real year of anyone earlier
      if (old && old.from < FIRST) { first = old.from; if (last === null) last = Math.max(...g.people.map((p) => p.s ? p.s.to : 0)); }
      rows.push({ key: g.key, name: spell[0][0], spellings: spell, n: g.people.length, dated, series, end, grey: !!grey, first, last, peak, top, people: g.people });
    }
    return rows.sort((a, b) => b.n - a.n || (a.key < b.key ? -1 : 1));
  }

  // several indexes on one device add up: for a surname the fuller line (the one holding more people) wins
  function add(S, fs) {
    if (!fs || !fs.s) return;
    const mine = S.fs = S.fs || { e: fs.e, s: {} };
    mine.e = Math.max(mine.e, fs.e);
    const total = (a) => a.slice(2).reduce((x, v) => x + v, 0);
    for (const [k, a] of Object.entries(fs.s)) if (!mine.s[k] || total(a) > total(mine.s[k])) mine.s[k] = a;
  }

  const ORDER = {
    size: (a, b) => b.n - a.n,
    earliest: (a, b) => (a.first === null) - (b.first === null) || a.first - b.first,
    peak: (a, b) => (a.peak === null) - (b.peak === null) || a.peak - b.peak,
    name: (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  };
  const sorted = (rows, by, up) => {
    const f = ORDER[by] || ORDER.size, nameThen = ORDER.name;
    const l = rows.slice().sort((a, b) => f(a, b) || nameThen(a, b));
    return up ? l.reverse() : l;
  };

  const W = 300, H = 24, PAD = 3;            // the line's own box; it is stretched to the column, the dot is placed in percent
  function line(r) {
    if (r.peak === null) return '<span class="fm-sp none">no years known</span>';
    const N = r.series.length, max = Math.max(...r.series);
    const x = (i) => (i / (N - 1) * W).toFixed(1), y = (v) => (H - PAD - v / max * (H - 2 * PAD)).toFixed(1);
    const cut = r.grey ? N - 1 - GREY : N;     // a grey line's last GREY years are drawn apart, lighter
    // a point wherever the count changes: the middle of a flat run adds nothing to the line
    const pts = (from, to) => {
      const l = [];
      for (let i = from; i <= to; i++) if (i === from || i === to || r.series[i] !== r.series[i - 1] || r.series[i] !== r.series[i + 1]) l.push(x(i) + "," + y(r.series[i]));
      return l.join(" ");
    };
    const dx = (r.peak - FIRST) / (N - 1) * 100, dy = (H - PAD - r.top / max * (H - 2 * PAD)) / H * 100;
    return '<span class="fm-sp"><svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
      '<polyline points="' + pts(0, Math.min(cut, N - 1)) + '"/>' + (r.grey ? '<polyline class="grey" points="' + pts(cut, N - 1) + '"/>' : "") +
      '</svg><i class="fm-dot" style="left:' + dx.toFixed(2) + "%;top:" + dy.toFixed(2) + '%"></i></span>';
  }

  const yearText = (y, end) => (y === null ? "–" : y >= end ? "today" : String(y));
  function rowHTML(r, i) {
    const open = view.open.has(r.key);
    const sub = r.spellings.length > 1 ? "Spelled " + r.spellings.map(([s, n]) => esc(s) + " (" + num(n) + ")").join(", ") + ". " : "";
    const undated = r.n - r.dated;
    return '<li class="fm-row"><button type="button" class="fm-line" aria-expanded="' + open + '" data-k="' + esc(r.key) + '" aria-label="' +
      esc(r.name) + ", " + num(r.n) + ' people">' +
      '<span class="fm-name">' + esc(r.name) + (r.grey ? "*" : "") + '</span><span class="fm-n">' + num(r.n) + "</span>" +
      '<span class="fm-a">' + yearText(r.first, r.end) + "</span>" + line(r) + '<span class="fm-z">' + yearText(r.last, r.end) + "</span>" +
      '<span class="fm-pk">' + (r.peak === null ? "–" : "<b>" + r.peak + "</b> " + num(r.top) + " alive") + "</span></button>" +
      '<div class="fm-people"' + (open ? "" : " hidden") + ">" +
      '<p class="fm-sub">' + sub + (r.grey ? "Fewer than " + MIN_LIVING + " living people: they are left out and the last " + GREY + " years are grey. " : "") + (undated ? num(undated) + " of " + num(r.n) + " have no year on their card." : "Every one has a year on the card.") + "</p>" +
      '<ul class="fm-ul">' + r.people.map((p) => '<li><a href="#p=' + esc(p.id) + '">' + esc(p.n) + '</a> <span class="d">' + esc(sayDates(p.d)) + "</span></li>").join("") + "</ul></div></li>";
  }

  function axis(end) { // the century marks; today's year is the line's right end and is named in the "Last" column
    const ticks = [];
    for (let y = FIRST; y <= end; y += 100) ticks.push(y);
    return ticks.map((y) => '<span style="left:' + ((y - FIRST) / (end - FIRST) * 100).toFixed(2) + '%">' + y + "</span>").join("");
  }

  function show(view_, idx, fs) {
    document.title = "Families through time - Family tree";
    const rows = model(idx, fs), end = rows.length ? rows[0].end : NOW;
    const seg = [["size", "Size"], ["earliest", "Earliest"], ["peak", "Peak year"], ["name", "Name"]];
    view_.innerHTML = '<div class="fm"><h1>Families through time</h1>' +
      '<p class="note">One line for each of the ' + rows.length + " most common surnames: the number of people of that name alive in each year from " + FIRST +
      " to today, drawn on the same years in every row. Accents and capitals are folded together. The red dot is the busiest year. " +
      "A person counts for the years between the birth and death years, and with no death year for " + GUESS +
      " years from birth. A living person counts from the start of their birth decade to today (their birth date is on the card, but they are still counted as living). " +
      "* A surname with fewer than " + MIN_LIVING + " living people leaves them out, so its line is grey for the last " + GREY + " years: it falls there only because they are not counted. " +
      "Tap a name to list its people.</p>" +
      '<div class="fm-sort" role="group" aria-label="Sort by"><span>Sort by</span>' +
      seg.map(([k, l]) => '<button type="button" data-s="' + k + '">' + l + "</button>").join("") + "</div>" +
      '<div class="fm-head" aria-hidden="true"><span class="fm-name">Surname</span><span class="fm-n">People</span><span class="fm-a">First</span>' +
      '<span class="fm-sp fm-axis">' + axis(end) + '</span><span class="fm-z">Last</span><span class="fm-pk">Busiest year</span></div>' +
      '<ol class="fm-list" id="fm-list"></ol></div>';
    const list = view_.querySelector("#fm-list");
    const draw = () => {
      for (const b of view_.querySelectorAll(".fm-sort button")) {
        const on = b.dataset.s === view.sort;
        b.setAttribute("aria-pressed", on);
        b.textContent = seg.find(([k]) => k === b.dataset.s)[1] + (on ? (view.up ? " ↑" : " ↓") : "");
      }
      list.innerHTML = sorted(rows, view.sort, view.up).map(rowHTML).join("");
    };
    view_.querySelector(".fm-sort").addEventListener("click", (e) => {
      const b = e.target.closest("button[data-s]");
      if (!b) return;
      if (view.sort === b.dataset.s) view.up = !view.up; else { view.sort = b.dataset.s; view.up = false; }
      draw();
    });
    list.addEventListener("click", (e) => {
      const b = e.target.closest(".fm-line");
      if (!b) return;
      const k = b.dataset.k, open = !view.open.has(k);
      if (open) view.open.add(k); else view.open.delete(k);
      b.setAttribute("aria-expanded", open);
      b.nextElementSibling.hidden = !open;
    });
    draw();
    window.scrollTo(0, 0);
  }

  // A small bar for the Everyone list: the years a person lived on the same 1700-to-today line; a lighter bar when the end is the
  // GUESS-year rule's. "" for a card with no year.
  function lifeBar(d) {
    const s = span(d);
    if (!s) return "";
    const a = Math.max(s.from, FIRST), b = Math.min(s.to, NOW);
    if (b < FIRST) return "";
    const left = (a - FIRST) / SPAN * 100, w = Math.max((b - a + 1) / SPAN * 100, 1.5);
    return '<span class="lb' + (s.guess ? " est" : "") + '" aria-hidden="true"><i style="left:' + left.toFixed(1) + "%;width:" + w.toFixed(1) + '%"></i></span>';
  }

  const api = { show, add, span, model, surnameOf, lifeBar, sorted, view };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
