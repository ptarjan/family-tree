// Origins river (#viz=origins): which countries the home person's ancestors were born in, generation by generation, with a
// "by surname" switch for the same river cut by surname. Each parent carries 1/2, each grandparent 1/4, each ancestor of
// generation n carries 1/2^n. Built in the browser from the reader's own index (the {id: {n, d, fa, mo, o}} app.js holds;
// o is the birth country by today's map), so it shows only people this reader may see; a relative the reader cannot see is
// counted as "not shown", a missing one as "not known", one with no usable birthplace as "no birthplace recorded".
// Pure part: SurnameRiver.model(idx, home). Drawing: SurnameRiver.show(view, idx, home).
"use strict";
(function () {
  const MAXGEN = 12;                       // deepest generation ever expanded (2^12 slots)
  const PALETTE = ["#c8553d", "#2f6b4f", "#d79a2b", "#4a7fb5", "#8e5ea2", "#d9784c", "#3f9aa0", "#9a9a2e", "#b5527f", "#6b7f3a", "#7a6a53", "#5c6bc0"];
  const PARTICLES = new Set(["van", "von", "de", "der", "den", "del", "della", "di", "da", "du", "la", "le", "ten", "ter", "st", "st.", "mac", "mc"]);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const fold = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const first = (n) => n.split(/[ ,]/)[0];

  // "A B Surname" -> "Surname"; "Surname, father of A Surname" -> "Surname"; "A van Surname" -> "van Surname".
  // null when the name carries no surname (no name at all, or a placeholder).
  function surnameOf(n) {
    let s = String(n || "").split(",")[0].replace(/\([^)]*\)|"[^"]*"/g, " ").trim();
    const w = s.split(/\s+/).filter(Boolean);
    if (w.length < 2) return null;                    // a lone word is a given name, not a surname
    let i = w.length - 1;
    while (i > 1 && PARTICLES.has(w[i - 1].toLowerCase())) i--;
    const sur = w.slice(i).join(" ");
    return /[?\d]|^(unknown|nn|n\.n\.)$/i.test(sur) ? null : sur;
  }

  const ordinal = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
  function genName(g) {
    if (g === 0) return "Home person";
    if (g === 1) return "Parents";
    if (g === 2) return "Grandparents";
    if (g === 3) return "Great-grandparents";
    return ordinal(g - 2) + " great-grandparents";
  }
  const pct = (x) => { const p = x * 100; return (p >= 9.95 ? Math.round(p) : p >= 0.995 ? Math.round(p * 10) / 10 : Math.round(p * 100) / 100) + "%"; };

  // Every ancestor slot of the home person down to MAXGEN: {gen, id, lo, hi, key} where [lo, hi) is the slot's slice of
  // the unit interval (so hi - lo is its blood share and the middle orders slots father-side first). A slot that is
  // unknown ("") or hidden ("?") stops there and its share carries on in later generations as unknown / hidden.
  function model(idx, home) {
    const slots = [], gone = [];
    const who = new Map();                // key -> display spellings
    let level = [{ id: home, lo: 0, hi: 1, from: null, role: "" }], deepest = 0;
    for (let gen = 0; gen <= MAXGEN && level.length; gen++) {
      const next = [];
      for (const e of level) {
        const c = e.id && e.id !== "?" ? idx[e.id] : null;
        if (!c) {
          gone.push({ gen, lo: e.lo, hi: e.hi, from: e.from, role: e.role, kind: e.id === "" || e.id === null ? "u" : "h" });
          continue;
        }
        const sur = surnameOf(c.n);
        const key = sur ? fold(sur) : null;
        if (key) { const m = who.get(key) || new Map(); m.set(sur, (m.get(sur) || 0) + 1); who.set(key, m); }
        slots.push({ gen, id: e.id, lo: e.lo, hi: e.hi, key: key || "\0", sur: sur || "", reg: c.o || "" });
        deepest = Math.max(deepest, gen);
        if (gen === MAXGEN) continue;
        const mid = (e.lo + e.hi) / 2;
        next.push({ id: c.fa || "", lo: e.lo, hi: mid, from: e.id, role: "father" }, { id: c.mo || "", lo: mid, hi: e.hi, from: e.id, role: "mother" });
      }
      level = next;
    }
    const name = new Map();
    for (const [k, m] of who) name.set(k, [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]);
    return { slots, gone, name, deepest: Math.max(1, deepest) };
  }

  // west-bound order for the origins bands (top to bottom): the east of Europe first, North America last
  const ROUTE = ["Russia", "Ukraine", "Poland", "Romania", "Slovakia", "Hungary", "Czechia", "Austria", "Germany", "France", "Ireland", "Scotland", "England", "Wales", "Canada", "USA"];
  const COLORS = { Hungary: "#2f6b4f", Slovakia: "#6b9a3a", Germany: "#d79a2b", Austria: "#c8553d", Czechia: "#b5527f", Poland: "#8e5ea2", Ukraine: "#3f9aa0",
    Russia: "#7a6a53", Romania: "#9a9a2e", France: "#5c6bc0", England: "#4a7fb5", Scotland: "#6f8fd0", Wales: "#a06a9a", Ireland: "#3d8f5f", Canada: "#d9784c", USA: "#b8433f" };
  const DEMONYM = { Hungary: "Hungarian", Slovakia: "Slovak", Germany: "German", Austria: "Austrian", Czechia: "Czech", Poland: "Polish", Ukraine: "Ukrainian", Russia: "Russian",
    Romania: "Romanian", France: "French", England: "English", Scotland: "Scottish", Wales: "Welsh", Ireland: "Irish", Canada: "Canadian", USA: "American" };
  const regLabel = (k) => (k === "Slovakia" ? "Slovakia (Upper Hungary)" : k === "Ukraine" ? "Ukraine" : k);

  // Everything for one drawing: the bands (in stacking order) with their share at each generation 1..G. mode "o" cuts the
  // slots by birth country, "s" by surname. A slot with no country (or no surname) counts in its own generation only.
  function layout(m, G, topN, mode) {
    const orig = mode === "o", keyOf = (s) => (orig ? s.reg || "\0" : s.key);
    const share = new Map(), mean = new Map(), none = new Array(G + 1).fill(0);
    for (const s of m.slots) {
      if (s.gen < 1 || s.gen > G) continue;
      const w = s.hi - s.lo, k = keyOf(s);
      if (k === "\0") { none[s.gen] += w; continue; }
      let r = share.get(k); if (!r) { r = new Array(G + 1).fill(0); share.set(k, r); mean.set(k, [0, 0]); }
      r[s.gen] += w;
      const q = mean.get(k); q[0] += w * (s.lo + s.hi) / 2; q[1] += w;
    }
    const area = (k) => share.get(k).reduce((a, b) => a + b, 0);
    const keys = [...share.keys()].sort((a, b) => area(b) - area(a) || (a < b ? -1 : 1));
    const top = keys.slice(0, topN), rest = keys.slice(topN);
    const pos = (k) => mean.get(k)[0] / mean.get(k)[1];
    const rank = (k) => (ROUTE.includes(k) ? ROUTE.indexOf(k) : ROUTE.indexOf("Canada") - 0.5 + pos(k) * 0.01);
    top.sort(orig ? (a, b) => rank(a) - rank(b) : (a, b) => pos(a) - pos(b));
    const bands = top.map((k, i) => ({ id: k, label: orig ? regLabel(k) : m.name.get(k), kind: "s", color: orig && COLORS[k] ? COLORS[k] : PALETTE[i % PALETTE.length], v: share.get(k), keys: [k] }));
    if (rest.length) {
      const v = new Array(G + 1).fill(0);
      for (const k of rest) share.get(k).forEach((x, g) => { v[g] += x; });
      bands.push({ id: "\x01other", label: "Other (" + rest.length + (orig ? " place" : " surname") + (rest.length === 1 ? "" : "s") + ")", kind: "o", color: "#8a8478", v, keys: rest });
    }
    const gv = { h: new Array(G + 1).fill(0), u: new Array(G + 1).fill(0) };
    for (const x of m.gone) for (let g = Math.max(x.gen, 1); g <= G && x.gen <= G; g++) gv[x.kind][g] += x.hi - x.lo;
    if (orig) { if (none.some((x) => x > 1e-12)) bands.push({ id: "\x03n", label: "No birthplace recorded", short: "No birthplace", kind: "n", color: "#b9b2a4", v: none, keys: [] }); }
    else none.forEach((x, g) => { gv.u[g] += x; });
    for (const [kind, label] of [["h", "Not shown to you"], ["u", "Not known"]]) {
      if (gv[kind].some((x) => x > 1e-12)) bands.push({ id: "\x02" + kind, label, kind, color: "#8a8478", v: gv[kind], keys: [] });
    }
    return { gens: Array.from({ length: G + 1 }, (_, g) => g), bands, orig };
  }

  // The headline counts each family line by its first North American's old country, not by where people were born: from
  // the home person it walks up every line until someone born outside Canada/USA (that country gets the line's share), and a
  // line that stays in North America to the top of the known tree is "Canada/USA (earlier origin not known)". A person with no
  // recorded birthplace passes to their parents; a line with nobody left to walk to counts as no birthplace or not known.
  const NA = new Set(["Canada", "USA"]), NA_UNKNOWN = "Canada/USA (earlier origin not known)";
  function origins(idx, home) {
    const out = new Map(), add = (k, w) => out.set(k, (out.get(k) || 0) + w);
    (function walk(id, w, depth) {
      const c = id && id !== "?" ? idx[id] : null;
      if (!c) return add(id === "?" ? "\x02hidden" : "\x02unknown", w);
      if (c.o && !NA.has(c.o)) return add(c.o, w);
      const kids = depth < MAXGEN ? [c.fa, c.mo].filter((x) => x !== undefined) : [];
      if (!kids.length || (!c.fa && !c.mo)) return add(c.o ? NA_UNKNOWN : "\x02noplace", w);
      walk(c.fa || "", w / 2, depth + 1); walk(c.mo || "", w / 2, depth + 1);
    })(home, 1, 0);
    return out;
  }
  function headline(idx, home, first) {
    const o = origins(idx, home), r = [...o.entries()].filter(([k]) => k[0] !== "\x02").sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    if (!r.length) return "";
    const lost = ["\x02noplace", "\x02unknown", "\x02hidden"].reduce((a, k) => a + (o.get(k) || 0), 0);
    const named = (k, w) => Math.round(w * 100) + "% " + (k === NA_UNKNOWN ? "Canada/USA with no earlier origin known" : DEMONYM[k] || "from " + k);
    const shown = r.slice(0, 4), rest = r.slice(4).reduce((a, x) => a + x[1], 0);
    const parts = shown.map(([k, w]) => named(k, w)).concat(rest >= 0.005 ? [Math.round(rest * 100) + "% from elsewhere"] : []);
    return "On paper " + first + " is about " + parts.join(", ").replace(/, ([^,]*)$/, " and $1") + ", counting each line of the family by the country its first North American ancestor came from" +
      (lost >= 0.005 ? "; " + Math.round(lost * 100) + "% of the lines stop at someone whose birthplace or parents are not known" : "") + ".";
  }

  // the ancestors a band stands for: [{gen, id, share, count, spots: [[from id, role]]}] grouped by generation
  function members(m, band, G, orig) {
    const out = [];
    if (band.kind === "u" || band.kind === "h") {
      for (const x of m.gone) if (x.kind === band.kind && x.gen <= G && x.gen >= 1) out.push({ gen: x.gen, from: x.from, role: x.role, lo: x.lo, share: x.hi - x.lo });
      return out.sort((a, b) => a.gen - b.gen || a.lo - b.lo);
    }
    const want = new Set(band.keys), by = new Map();
    for (const s of m.slots) {
      if (s.gen < 1 || s.gen > G) continue;
      if (band.kind === "n" ? (s.reg || "").length : !want.has(orig ? s.reg : s.key)) continue;
      const k = s.gen + "|" + s.id;
      const e = by.get(k) || { gen: s.gen, id: s.id, lo: s.lo, share: 0, count: 0, sur: s.sur, reg: s.reg };
      e.share += s.hi - s.lo; e.count++; e.lo = Math.min(e.lo, s.lo);
      by.set(k, e);
    }
    return [...by.values()].sort((a, b) => a.gen - b.gen || a.lo - b.lo);
  }

  const ST = { G: null, top: 12, sel: null, mode: "o" };
  let drawn = null, watcher = null;

  function show(view, idx, home) {
    const m = model(idx, home);
    const deepest = Math.min(MAXGEN, m.deepest);
    if (ST.G === null) ST.G = Math.min(deepest, innerWidth < 600 ? 5 : 7);
    ST.G = Math.max(1, Math.min(deepest, ST.G));
    view.innerHTML = '<section class="sr"><h1 id="sr-h1"></h1><p class="sr-head1" id="sr-headline"></p><details class="sr-intro"><summary>How to read this</summary><p id="sr-intro"></p></details>' +
      '<div class="sr-bar"><span class="sr-grp" role="group" aria-label="Cut the river by"><button type="button" class="sr-mode" data-mode="o">By origin</button><button type="button" class="sr-mode" data-mode="s">By surname</button></span>' +
      '<span class="sr-grp"><button type="button" data-act="gless">− generation</button><b class="sr-val" id="sr-g"></b><button type="button" data-act="gmore">+ generation</button></span>' +
      '<span class="sr-grp"><button type="button" data-act="sless">Fewer</button><button type="button" data-act="smore">More</button></span></div>' +
      '<div class="sr-wrap" id="sr-wrap"></div><div class="sr-legend" id="sr-legend"></div><div class="sr-list" id="sr-list" aria-live="polite"></div></section>';
    drawn = { view, idx, home, m, deepest };
    redraw();
    view.querySelector(".sr-bar").addEventListener("click", (e) => {
      const mb = e.target.closest("button[data-mode]");
      if (mb) { ST.mode = mb.dataset.mode; ST.sel = null; redraw(); return; }
      const b = e.target.closest("button[data-act]"); if (!b) return;
      const a = b.dataset.act;
      if (a === "gless") ST.G = Math.max(1, ST.G - 1);
      if (a === "gmore") ST.G = Math.min(deepest, ST.G + 1);
      if (a === "sless") ST.top = Math.max(2, ST.top - 4);
      if (a === "smore") ST.top = Math.min(40, ST.top + 4);
      redraw();
    });
    view.querySelector("#sr-wrap").addEventListener("click", pick);
    view.querySelector("#sr-legend").addEventListener("click", pick);
    view.querySelector("#sr-wrap").addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(e); } });
    if (watcher) watcher.disconnect();
    if (window.ResizeObserver) {                          // a rotation or a resize redraws at the new width
      let last = view.querySelector("#sr-wrap").clientWidth;
      watcher = new ResizeObserver(() => {
        const w = view.querySelector("#sr-wrap");
        if (!w) { watcher.disconnect(); return; }         // another page replaced this one
        if (w.clientWidth !== last) { last = w.clientWidth; redraw(); }
      });
      watcher.observe(view);
    }
  }

  function pick(e) {
    const t = e.target.closest("[data-band]");
    const id = t ? t.dataset.band : null;
    ST.sel = id === ST.sel ? null : id;
    redraw();
    const l = drawn && drawn.view.querySelector("#sr-list");
    if (ST.sel && l && l.getBoundingClientRect().top > innerHeight - 120) l.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function redraw() {
    if (!drawn || !drawn.view.querySelector("#sr-wrap")) return;
    const { view, idx, home, m, deepest } = drawn;
    const G = ST.G, L = layout(m, G, ST.top, ST.mode), hn = esc(first(idx[home].n)), orig = ST.mode === "o";
    if (ST.sel && !L.bands.some((b) => b.id === ST.sel)) ST.sel = null;
    view.querySelector("#sr-h1").textContent = orig ? "Origins river" : "Surname river";
    const hl = orig ? headline(idx, home, first(idx[home].n)) : "";
    view.querySelector("#sr-headline").textContent = hl; view.querySelector("#sr-headline").hidden = !hl;
    view.querySelector("#sr-intro").innerHTML = (orig ? "Where " + hn + "'s ancestors were born, by today's map, going only by the paper trail (the birthplace each person's record names). " : "Where " + hn + "'s surnames come from. ") +
      "Each parent gives half of " + hn + "'s ancestry, each grandparent a quarter, and so on: an ancestor <i>n</i> generations back carries 1/2<sup><i>n</i></sup>. " +
      "Read right to left: the river starts with the oldest generation and flows into " + hn + ". A band's height is its share of that generation, by where those ancestors were born. " +
      (orig ? "The headline is different: it follows each line up to the first ancestor born outside Canada and the USA, so it tells where the family came from, not where each person was born. " : "") + "Tap a band to list those ancestors.";
    for (const b of view.querySelectorAll("button[data-mode]")) b.classList.toggle("on", b.dataset.mode === ST.mode);
    view.querySelector("#sr-g").textContent = G + (G === 1 ? " generation" : " generations");
    view.querySelector('[data-act="gless"]').disabled = G <= 1;
    view.querySelector('[data-act="gmore"]').disabled = G >= deepest;
    view.querySelector('[data-act="sless"]').disabled = ST.top <= 2;
    view.querySelector('[data-act="smore"]').disabled = ST.top >= 40 || L.bands.every((b) => b.kind !== "o");
    const wrap = view.querySelector("#sr-wrap");
    wrap.innerHTML = svg(m, L, G, wrap.clientWidth || 360, idx, home);
    view.querySelector("#sr-legend").innerHTML = L.bands.map((b) =>
      '<button type="button" class="sr-chip' + (b.id === ST.sel ? " on" : "") + '" data-band="' + esc(b.id) + '"><i style="background:' + b.color + '" class="sw ' + b.kind + '"></i>' + esc(b.label) + "</button>").join("");
    list(view.querySelector("#sr-list"), m, L, G, idx, orig);
  }

  function svg(m, L, G, W, idx, home) {
    const minStep = 52, padL = 40, barW = 34, padR = 10, top = 46, bot = 10;
    const need = padL + padR + barW + G * minStep;
    const SW = Math.max(W, need);
    const H = Math.round(Math.max(300, Math.min(470, SW * 0.42)));
    const step = (SW - padL - padR - barW) / G, x0 = padL + G * step;
    const X = (g) => padL + (G - g) * step;
    const th = H - top - bot;
    const y = new Map();                                  // band id -> [top y per gen, bottom y per gen]
    for (let g = 1; g <= G; g++) {
      let acc = top;
      for (const b of L.bands) {
        const h = b.v[g] * th, ys = y.get(b.id) || [[], []];
        ys[0][g] = acc; ys[1][g] = acc + h; acc += h;
        y.set(b.id, ys);
      }
    }
    const curve = (xs, ys) => {                           // smooth S curves between columns, ending flat into the home bar
      let d = "M" + xs[0] + "," + ys[0];
      for (let i = 1; i < xs.length; i++) { const xm = (xs[i - 1] + xs[i]) / 2; d += "C" + xm + "," + ys[i - 1] + " " + xm + "," + ys[i] + " " + xs[i] + "," + ys[i]; }
      return d;
    };
    const cols = []; for (let g = G; g >= 1; g--) cols.push(g);
    const xs = cols.map(X).concat([x0]);
    let out = '<svg class="sr-svg" viewBox="0 0 ' + SW + " " + H + '" width="' + SW + '" height="' + H + '" role="group" aria-label="Surname river">' +
      '<defs><pattern id="sr-hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="#8a847855"/><line x1="0" y1="0" x2="0" y2="7" style="stroke:var(--muted)" stroke-width="2" stroke-opacity=".55"/></pattern></defs>';
    for (let g = G; g >= 1; g--) {                        // column heads and guides
      const slots = Math.pow(2, g), knownN = m.slots.filter((s) => s.gen === g).length;
      out += '<line class="sr-guide" x1="' + X(g) + '" x2="' + X(g) + '" y1="' + (top - 6) + '" y2="' + (H - bot) + '"/>' +
        '<text class="sr-head" x="' + X(g) + '" y="14" text-anchor="middle">' + (step >= 130 && g <= 3 ? genName(g) : "Gen " + g) + "</text>" +
        '<text class="sr-sub" x="' + X(g) + '" y="29" text-anchor="middle">' + (g <= 10 ? knownN + " of " + slots : (knownN + " known")) + "</text>";
    }
    out += '<text class="sr-head" x="' + (x0 + barW / 2) + '" y="14" text-anchor="middle">Gen 0</text>';
    const labels = [];
    for (const b of L.bands) {
      const [ya, yb] = y.get(b.id);
      if (!b.v.some((v) => v > 1e-12)) continue;
      const ty = cols.map((g) => ya[g]).concat([ya[1]]), by = cols.map((g) => yb[g]).concat([yb[1]]);
      const d = curve(xs, ty) + "L" + xs[xs.length - 1] + "," + by[by.length - 1] +
        curve(xs.slice().reverse(), by.slice().reverse()).replace(/^M[^C]*/, "") + "Z";
      const dim = ST.sel && ST.sel !== b.id ? " dim" : "";
      const fill = b.kind === "u" ? "url(#sr-hatch)" : b.color;
      out += '<path class="sr-band ' + b.kind + (b.id === ST.sel ? " on" : "") + dim + '" d="' + d + '" fill="' + fill + '" data-band="' + esc(b.id) + '" tabindex="0" role="button" aria-label="' + esc(b.label) + ': show the ancestors"><title>' + esc(b.label) + "</title></path>";
      let best = 1;
      for (let g = 1; g <= G; g++) if (b.v[g] > b.v[best]) best = g;
      labels.push({ b, best, ya, yb });
    }
    // text on top of the bands: names first (tallest bands first), then percentages; a label that would touch one already placed is left out
    const placed = [], cand = [];
    const free = (r) => !placed.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]);
    for (const { b, best, ya, yb } of labels) {
      const hb = yb[best] - ya[best];
      if (hb >= 13) {
        const fs = Math.max(10, Math.min(step < 70 ? 11 : 15, hb * 0.5));
        let text = b.label + " " + pct(b.v[best]);
        if (text.length * fs * 0.62 > step * 2.2) text = (b.short || b.label.replace(/ \(.*$/, "")) + " " + pct(b.v[best]);
        cand.push({ pri: 0, h: hb, text, cls: "sr-name", fs, g: best, ya, yb });
      }
      for (let g = 1; g <= G; g++) if (yb[g] - ya[g] >= 15) cand.push({ pri: 1, h: yb[g] - ya[g], text: pct(b.v[g]), cls: "sr-pct", fs: 10.5, g, ya, yb, band: b });
    }
    cand.sort((p, q) => p.pri - q.pri || q.h - p.h);
    for (const c of cand) {
      const w = c.text.length * c.fs * 0.62;
      let tx = X(c.g);
      tx = Math.max(w / 2 + 8, Math.min(x0 - w / 2 - 4, tx));
      const ty = (c.ya[c.g] + c.yb[c.g]) / 2, r = [tx - w / 2, ty - c.fs * 0.75, tx + w / 2, ty + c.fs * 0.75];
      if (!free(r)) continue;
      placed.push(r);
      out += '<text class="' + c.cls + '" x="' + tx + '" y="' + (ty + c.fs * 0.35) + '" text-anchor="middle" style="font-size:' + c.fs + 'px">' + esc(c.text) + "</text>";
    }
    out += '<rect class="sr-home" x="' + x0 + '" y="' + top + '" width="' + barW + '" height="' + th + '" rx="6"/>' +
      '<text class="sr-homet" transform="translate(' + (x0 + barW / 2 + 5) + "," + (top + th / 2) + ') rotate(-90)" text-anchor="middle">' + esc(first(idx[home].n)) + "</text></svg>";
    return out;
  }

  function list(el, m, L, G, idx, orig) {
    const b = L.bands.find((x) => x.id === ST.sel);
    if (!b) { el.innerHTML = '<p class="sr-hint">Tap a band, or a name below it, to see those ancestors.</p>'; return; }
    const mem = members(m, b, G, orig);
    const link = (id) => idx[id] ? '<a href="#p=' + id + '">' + esc(idx[id].n) + '</a> <span class="d">' + esc(idx[id].d || "") + "</span>" : "a relative";
    let h = '<h2>' + esc(b.label) + "</h2>";
    if (b.kind === "n") h += "<p>These ancestors' records name no birthplace this view can place (none recorded, or only \"Austria-Hungary\"):</p>";
    else if (b.kind === "u" || b.kind === "h") {
      h += "<p>" + (b.kind === "u" ? "Parents of these people are not known yet" : "Parents of these people are not part of what this link shows") + ". Share of the whole ancestry at the generation shown:</p>";
    } else {
      const people = new Set(mem.map((x) => x.id)).size, slots = mem.reduce((a, x) => a + x.count, 0);
      h += "<p>" + people + " ancestor" + (people === 1 ? "" : "s") + (slots > people ? " (" + slots + " places in the tree: the family tree loops back, so some count more than once)" : "") + " in " + G + " generations.</p>";
    }
    let gen = 0;
    for (const x of mem) {
      if (x.gen !== gen) { if (gen) h += "</ul>"; gen = x.gen; h += "<h3>" + genName(gen) + ' <span class="d">' + pct(Math.pow(2, -gen)) + " each</span></h3><ul>"; }
      if (b.kind === "u" || b.kind === "h") h += "<li>" + (x.role === "father" ? "Father" : "Mother") + " of " + link(x.from) + "</li>";
      else h += "<li>" + link(x.id) + (b.kind === "o" ? ' <span class="d">· ' + esc(orig ? x.reg : x.sur) + "</span>" : "") + (x.count > 1 ? ' <span class="d">· ' + x.count + " places, " + pct(x.share) + "</span>" : "") + "</li>";
    }
    el.innerHTML = h + (gen ? "</ul>" : "");
  }

  window.SurnameRiver = { show, model, layout, members, headline, origins, surnameOf, MAXGEN };
})();
