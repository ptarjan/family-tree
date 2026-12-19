"use strict";
// Names handed down (#viz=names): how given names recur through the generations. Language variants of one name count as one
// name, by a small table the reader's index carries (setVariants); accents and capitals
// are folded. The top names each get one row: a dot at every bearer's birth year, coloured by which side of the home person's family
// the bearer is on, and a thin arc from a parent to a child wherever the child has the name the parent bore. Tapping a row gives the
// longest unbroken runs of bearers.
// Built in the browser from the reader's own decrypted index (idx: id -> {n, d, fa, mo, ...}); nothing is stored or sent. The birth
// year comes from the card's dates line, and a living person's card says only "living": they are drawn in a separate "living" strip
// at the right with no year, and their chain entries show no year either.
// Pure part: Names.model(idx, home), Names.givenOf(name); drawing: Names.show(view, idx, home).
const Names = (function () {
  const NOW = new Date().getFullYear();
  const TOP = 15;
  const PARTICLES = new Set(["van", "von", "de", "der", "den", "del", "della", "di", "da", "du", "la", "le", "ten", "ter", "st", "st.", "mac", "mc"]);
  const TITLES = new Set(["mr", "mrs", "ms", "dr", "sr", "jr", "rev", "sir", "dame", "mme", "ifj", "id", "ozv", "dr."]);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const fold = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const num = (n) => n.toLocaleString("en-CA");

  // English name first (the one shown for the row), then the spellings that mean the same name in Hungarian, German, Slavic, French,
  // Latin and the short forms. Unknown names are their own name.
  let CANON = new Map();   // folded spelling -> {key, label}
  // The table of variants (each row: the English name first, then its spellings in other languages) is not in this file: it holds
  // given names of the tree, so the build puts it in each reader's encrypted index (cf.nv, tools/site/names_variants.json) and the
  // app hands it over here (setVariants) when an index opens. Until then every name is its own name.
  function setVariants(table) {
    CANON = new Map();
    for (const g of table || []) {
      const key = fold(g[0]);
      for (const v of g) if (!CANON.has(fold(v)) || fold(v) === key) CANON.set(fold(v), { key, label: g[0] });
    }
  }
  const canon = (tok) => CANON.get(fold(tok)) || null;

  // the words of a name that are given names: everything before the surname (the same rule as the surname views). [] with no surname.
  function words(n) {
    const s = String(n || "").split(",")[0].replace(/\([^)]*\)|"[^"]*"/g, " ").trim();
    const w = s.split(/\s+/).filter(Boolean);
    if (w.length < 2) return { w, ng: 0 };
    let i = w.length - 1;
    while (i > 1 && PARTICLES.has(w[i - 1].toLowerCase())) i--;
    const sur = w.slice(i).join(" ");
    if (/[?\d]|^(unknown|nn|n\.n\.)$/i.test(sur)) return { w, ng: 0 };
    return { w, ng: i };
  }
  // [{form, key, label}] for every given name on a card, a hyphenated name counted as its parts; initials and titles dropped
  function givenOf(n) {
    const { w, ng } = words(n), out = [];
    for (const word of w.slice(0, ng)) for (const t of word.split("-")) {
      if (t.length < 2 || /[.\d?]/.test(t) || TITLES.has(t.toLowerCase())) continue;
      const c = canon(t);
      out.push({ form: t, key: c ? c.key : fold(t), label: c ? c.label : t });
    }
    return out;
  }

  const BIRTH = /^(?:(?:c\.|bap\.|bef\.|aft\.) )?(\d{4})(?:–|$)/;
  const birthYear = (d) => { const m = BIRTH.exec(String(d || "").trim()); return m ? +m[1] : null; };

  // side of the home person's family for everyone: "p" father's side, "m" mother's side, "b" on both (or the home person and their
  // brothers and sisters), "o" neither (married in, or no parents in the tree).
  function sides(idx, home) {
    const up = (start) => { const seen = new Set(), st = [start]; while (st.length) { const x = st.pop(); if (!x || seen.has(x) || !idx[x]) continue; seen.add(x); st.push(idx[x].fa, idx[x].mo); } return seen; };
    const h = idx[home] || {}, P = up(h.fa), M = up(h.mo), memo = new Map();
    const of = (id, path) => {
      if (memo.has(id)) return memo.get(id);
      let r = "o";
      if (P.has(id) && M.has(id)) r = "b";
      else if (P.has(id)) r = "p";
      else if (M.has(id)) r = "m";
      else if (id !== home && !path.has(id)) {
        path.add(id);
        const c = idx[id] || {}, a = [c.fa, c.mo].filter((x) => x && idx[x]).map((x) => of(x, path)).filter((s) => s !== "o");
        if (a.length) r = a.every((s) => s === a[0]) ? a[0] : "b";
        path.delete(id);
      } else if (id === home) r = "b";
      memo.set(id, r);
      return r;
    };
    return (id) => of(id, new Set());
  }

  // the model: rows for the TOP names, each with its people, the arcs between parent and child, the unbroken runs.
  function model(idx, home) {
    idx = idx || {};
    const side = sides(idx, home), by = new Map();
    for (const [id, c] of Object.entries(idx)) {
      const seen = new Set();
      for (const g of givenOf(c.n)) {
        if (seen.has(g.key)) continue;
        seen.add(g.key);
        let r = by.get(g.key);
        if (!r) by.set(g.key, r = { key: g.key, labels: new Map(), forms: new Map(), has: new Map() });
        r.labels.set(g.label, (r.labels.get(g.label) || 0) + 1);
        r.forms.set(g.form, (r.forms.get(g.form) || 0) + 1);
        r.has.set(id, g.form);
      }
    }
    const rowOf = (r) => {
      const living = (id) => String(idx[id].d || "").trim() === "living";
      const people = [...r.has].map(([id, form]) => ({ id, n: idx[id].n, d: idx[id].d || "", y: birthYear(idx[id].d), living: living(id), side: side(id), form }));
      people.sort((a, b) => (a.y === null) - (b.y === null) || a.y - b.y || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0) || (a.id < b.id ? -1 : 1));
      const at = new Map(people.map((p) => [p.id, p]));
      const par = (id) => [idx[id].fa, idx[id].mo].filter((x) => x && at.has(x));
      for (const p of people) p.par = par(p.id);
      const depth = new Map();
      const dep = (id, path) => {
        if (depth.has(id)) return depth.get(id);
        if (path.has(id)) return 1;
        path.add(id);
        const d = 1 + Math.max(0, ...at.get(id).par.map((x) => dep(x, path)));
        path.delete(id); depth.set(id, d); return d;
      };
      for (const p of people) dep(p.id, new Set());
      // components (a parent and child who both bear the name are joined), then each one's longest run, earliest bearer first
      const comp = new Map();
      const root = (x) => { while (comp.get(x) !== x) { comp.set(x, comp.get(comp.get(x))); x = comp.get(x); } return x; };
      for (const p of people) comp.set(p.id, p.id);
      for (const p of people) for (const q of p.par) comp.set(root(p.id), root(q));
      const best = new Map();
      for (const p of people) { const k = root(p.id), b = best.get(k); if (!b || depth.get(p.id) > depth.get(b) || (depth.get(p.id) === depth.get(b) && p.id < b)) best.set(k, p.id); }
      const runs = [];
      for (const leaf of best.values()) {
        const run = [leaf];
        for (let cur = leaf; ;) {
          const ps = at.get(cur).par;
          if (!ps.length) break;
          const nx = ps.slice().sort((a, b) => depth.get(b) - depth.get(a) || (a === idx[cur].fa ? -1 : 1))[0];
          run.unshift(nx); cur = nx;
        }
        if (run.length >= 2) runs.push(run);
      }
      runs.sort((a, b) => b.length - a.length || (a[0] < b[0] ? -1 : 1));
      const label = [...r.labels].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0][0];
      const known = CANON.get(r.key);
      const forms = [...r.forms].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
      return { key: r.key, name: known ? known.label : label, forms, n: people.length, people, runs, longest: runs.length ? runs[0].length : 1, depth, at,
        undated: people.filter((p) => p.y === null && !p.living).length };
    };
    const rows = [...by.values()].filter((r) => r.has.size >= 2).sort((a, b) => b.has.size - a.has.size || (a.key < b.key ? -1 : 1)).slice(0, TOP).map(rowOf);
    return { rows, side, idx, home, rowOf: (key) => (by.has(key) ? rowOf(by.get(key)) : null) };
  }

  // the name's words with the matching given name in bold
  function nameHTML(n, key) {
    const { w, ng } = words(n);
    if (!ng) return esc(n);
    const hit = (t) => { const c = canon(t); return (c ? c.key : fold(t)) === key; };
    return w.map((word, i) => (i < ng && word.split("-").some(hit) ? "<b>" + esc(word) + "</b>" : esc(word))).join(" ");
  }
  const yearText = (p) => (p.living ? "living" : p.y === null ? "" : String(p.y));

  // ---- drawing
  const LIVING_FROM = 94;                    // percent: the strip of living people begins here; birth years use 0..92
  const LANE = 8, MAXLANES = 5, GAP = 1.15;
  const SIDE_NAME = { p: "father's side", m: "mother's side", b: "both sides", o: "other" };
  const view = { open: new Set() };
  const personLink = (m, id, key, d) => {
    const c = m.idx[id];
    return '<a href="#p=' + esc(id) + '">' + nameHTML(c.n, key) + "</a>" + (d ? ' <span class="d">' + esc(d) + "</span>" : "");
  };

  function layout(row, minY) {
    const span = NOW - minY, X = (y) => (y - minY) / span * 92;
    const dots = [], lastX = [];
    let livingI = 0;
    for (const p of row.people) {
      let x;
      if (p.living) { x = LIVING_FROM + (livingI % 4) * 1.6; livingI++; }
      else if (p.y !== null) x = X(p.y);
      else continue;
      let lane = 0;
      if (p.living) lane = Math.floor((livingI - 1) / 4) % MAXLANES;
      else { while (lane < MAXLANES - 1 && lastX[lane] !== undefined && x - lastX[lane] < GAP) lane++; lastX[lane] = x; }
      dots.push({ p, x, lane });
    }
    return dots;
  }

  function rowHTML(m, row, minY, axis) {
    const dots = layout(row, minY), at = new Map(dots.map((d) => [d.p.id, d]));
    const lanes = Math.max(1, ...dots.map((d) => d.lane + 1)), H = lanes * LANE + 6, yOf = (l) => 3 + l * LANE + LANE / 2;
    let arcs = "", n = 0;
    for (const d of dots) for (const q of d.p.par) {
      const e = at.get(q);
      if (!e) continue;
      const x1 = e.x * 10, x2 = d.x * 10, y1 = yOf(e.lane), y2 = yOf(d.lane), lift = 3 + Math.min(7, Math.abs(x2 - x1) / 25);
      arcs += '<path class="s-' + d.p.side + '" d="M' + x1.toFixed(1) + " " + y1 + "Q" + ((x1 + x2) / 2).toFixed(1) + " " + (Math.min(y1, y2) - lift).toFixed(1) + " " + x2.toFixed(1) + " " + y2 + '"/>';
      n++;
    }
    const open = view.open.has(row.key);
    const mark = dots.map((d) => '<i class="s-' + d.p.side + (d.p.living ? " lv" : "") + '" style="left:' + d.x.toFixed(2) + "%;top:" + yOf(d.lane).toFixed(1) + 'px"></i>').join("");
    const alt = row.forms.filter(([f]) => fold(f) !== fold(row.name));
    const forms = alt.length ? " (also " + alt.slice(0, 4).map(([f]) => esc(f)).join(", ") + ")" : "";
    return '<li class="nm-row"><button type="button" class="nm-line" aria-expanded="' + open + '" data-k="' + esc(row.key) + '" aria-label="' + esc(row.name) + ", " + row.n + ' people">' +
      '<span class="nm-h"><span class="nm-name">' + esc(row.name) + '</span><span class="nm-n">' + num(row.n) + '</span><span class="nm-run">' +
      (row.longest > 1 ? "longest run " + row.longest + " in a row" : "never handed down") + "</span></span>" +
      '<span class="nm-plot" style="height:' + H + 'px"><svg viewBox="0 0 1000 ' + H + '" preserveAspectRatio="none" aria-hidden="true" focusable="false">' + arcs + "</svg>" + mark + "</span></button>" +
      '<div class="nm-more"' + (open ? "" : " hidden") + ">" + more(m, row, forms) + "</div></li>";
  }

  function chainHTML(m, items, key) {
    return '<ol class="nm-chain">' + items.map((it) => {
      const p = it.p || it;
      return '<li' + (it.bears === false ? ' class="gap"' : "") + ">" + (it.bears === false ? '<a href="#p=' + esc(it.id) + '">' + esc(m.idx[it.id].n) + "</a>" : personLink(m, it.id, key, yearText(p))) + "</li>";
    }).join("") + "</ol>";
  }

  function more(m, row, forms) {
    const lines = row.runs.slice(0, 3).map((run) => '<div class="nm-r"><p class="nm-cap">' + run.length + " in a row, " + esc(row.name) + forms.replace(/^ \(also .*\)$/, "") + "</p>" +
      chainHTML(m, run.map((id) => ({ id, p: row.at.get(id), bears: true })), row.key) + "</div>").join("");
    const rest = row.people.length - new Set(row.runs.slice(0, 3).flat()).size;
    const everyone = '<details class="nm-all"><summary>All ' + num(row.n) + " bearers</summary><ul class=\"nm-ul\">" + row.people.map((p) => "<li>" + personLink(m, p.id, row.key, yearText(p)) + "</li>").join("") + "</ul></details>";
    const sidesN = {};
    for (const p of row.people) sidesN[p.side] = (sidesN[p.side] || 0) + 1;
    const sub = "<p class=\"nm-sub\">" + num(row.n) + " people" + forms + ". " + ["p", "m", "b", "o"].filter((s) => sidesN[s]).map((s) => sidesN[s] + " on the " + SIDE_NAME[s]).join(", ").replace("on the other", "other") + ". " +
      (row.undated ? num(row.undated) + " with no birth year are not on the line. " : "") + "</p>";
    return sub + (lines || '<p class="nm-sub">Nobody here had a parent who bore the name.</p>') + (rest > 0 ? everyone : "");
  }

  function show(view_, idx, home) {
    document.title = "Names handed down - Family tree";
    const m = model(idx, home);
    if (!m.rows.length) { view_.innerHTML = '<div class="nm"><h1>Names handed down</h1><p class="note">No given name comes round twice among the people you can see yet.</p></div>'; return; }
    const births = m.rows.flatMap((r) => r.people.filter((p) => p.y !== null).map((p) => p.y));
    const minY = births.length ? Math.floor(Math.min(...births) / 50) * 50 : 1700;
    const ticks = [];
    for (let y = Math.ceil(minY / 50) * 50; y <= NOW; y += 50) ticks.push(y);
    const axis = ticks.map((y) => '<span style="left:' + ((y - minY) / (NOW - minY) * 92).toFixed(2) + '%">' + y + "</span>").join("") + '<span class="nm-lv" style="left:' + LIVING_FROM + '%">living</span>';
    view_.innerHTML = '<div class="nm"><h1>Names handed down</h1>' +
      '<p class="note">Which given names come round again in the family, with spellings in other languages counted as one name. ' +
      'Each row is one of the ' + m.rows.length + " most common names, with a dot at each bearer's birth year (blue on the father's side, orange on the mother's, grey neither or both; the living stand together at the right); tap a row for its longest runs.</p>" +
      '<div class="nm-axis" aria-hidden="true">' + axis + '</div><ol class="nm-list">' + m.rows.map((r) => rowHTML(m, r, minY, axis)).join("") + "</ol></div>";
    view_.querySelector(".nm-list").addEventListener("click", (e) => {
      const b = e.target.closest(".nm-line");
      if (!b) return;
      const k = b.dataset.k, open = !view.open.has(k);
      if (open) view.open.add(k); else view.open.delete(k);
      b.setAttribute("aria-expanded", open);
      b.parentNode.querySelector(".nm-more").hidden = !open;
    });
    window.scrollTo(0, 0);
  }

  const api = { setVariants, show, model, givenOf, birthYear, canon, view };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
