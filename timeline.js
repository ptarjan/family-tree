// Timeline with history (#viz=timeline): the home person's direct ancestors as horizontal bars, one life each from birth to death,
// grouped by generation, over shaded bands of general history (timeline-history.js). A bar's stretches are coloured by the country
// the person lived in; a diamond marks the first record in a new country. Everything is built here, in the browser, from the
// reader's own index (names, dates, family links) and from the `tl` field of each ancestor's person file, which loads one file at a
// time behind the bars (tools/site/timeline_data.py says what is in it). A tap on a bar opens that person (#p=<id>).
"use strict";
window.FamilyTimeline = (function () {
  const { esc, first, sayDates } = typeof Viz !== "undefined" ? Viz : require("./viz_kit.js");
  const NOW = new Date().getFullYear();
  const ZMIN = 0.6, ZMAX = 20, ZSTEP = 1.35, ZFIT_MAX = 6; // pixels per year: the smallest, the largest, a button's step, the largest first look
  const X0 = 14, LABEL_PAD = 250, LANE_H = 20, TICK_H = 20, GEN_H = 26, FIRST_GENS = 5, OPEN_YEARS = 60;
  const COLORS = { Hungary: "#c2493d", Canada: "#2f7fc1", USA: "#e0962b", England: "#3f9b6e", Scotland: "#27908f", Wales: "#8e9b2e",
    Ireland: "#5fae3a", "Northern Ireland": "#8bb55a", "United Kingdom": "#4fa27f", Germany: "#7d6c5a", Ukraine: "#d4bd1f", Russia: "#8e5bb5",
    Poland: "#d2679b", Slovakia: "#46a6cf", Romania: "#b9701f", Austria: "#a54a7a", Czechia: "#5c6bc0", Israel: "#21a398", France: "#6f86d6",
    Netherlands: "#e07b3c", Australia: "#c9a227", "New Zealand": "#2d9d62", Mexico: "#7a9e2b" };
  const colour = (c) => COLORS[c] || "hsl(" + ([...c].reduce((h, x) => (h * 31 + x.charCodeAt(0)) % 360, 7)) + " 45% 50%)";
  const UNKNOWN = "Place unknown";
  const memory = { tl: new Map(), pos: null, ppy: 0, gens: 0, hist: true }; // `tl`: person id -> rows or null, kept across visits

  // "1873–1938", "bap. 1772–1830", "1890–?", "d. 1923", "living", "dates unknown" -> {b, e, open, approx} (years), or {} / {living}
  function lifeSpan(d) {
    d = String(d || "");
    if (/^living/i.test(d)) return { living: true };
    const year = (s) => { const m = /\b(\d{4})\b/.exec(s || ""); return m ? +m[1] : 0; };
    const approx = /bef\.|aft\.|abt\.|c\.|bap\./.test(d);
    if (/^d\.\s*\d{4}/.test(d)) return { e: year(d), approx };
    if (!/\d{4}/.test(d)) return {};
    const [l, r] = d.split("–");
    const b = year(l), e = year(r);
    return { b, e: e || 0, open: !e, approx };
  }
  const genName = (g) => (g === 0 ? "" : g === 1 ? "Parents" : g === 2 ? "Grandparents" : g === 3 ? "Great-grandparents" : (g - 2) + "× great-grandparents");

  // generations of direct ancestors, each in father-then-mother order: [[home], [parents], [grandparents], ...]
  function generations(idx, home) {
    const seen = new Set([home]), levels = [[home]];
    for (let level = [home]; level.length;) {
      const next = [];
      for (const id of level) for (const p of [idx[id].fa, idx[id].mo]) if (p && p !== "?" && idx[p] && !seen.has(p)) { seen.add(p); next.push(p); }
      if (next.length) levels.push(next);
      level = next;
    }
    return levels;
  }

  // a person's bar: {id, g, name, d, start, end, open, approx, tl}; null when no year is known (or living)
  function model(idx, id, g) {
    const c = idx[id], s = lifeSpan(c.d);
    if (s.living || (!s.b && !s.e)) return null;
    const start = s.b || s.e;
    let end = s.e || Math.min(NOW, start + OPEN_YEARS);
    if (end < start) end = start;
    return { id, g, name: c.n, d: c.d, birthPlace: c.pl || "", start, end, open: !!s.open && !!s.b, approx: s.approx, tl: memory.tl.get(id) || null };
  }

  // stretches of one bar: [{from, to, country, place}] (years; `to` is where the next one starts), and the moves: [{year, country, place}]
  function stretches(m) {
    const rows = (m.tl || []).filter((r) => r[0] <= m.end);
    if (!rows.length) return { segs: [{ from: m.start, to: m.end, country: UNKNOWN }], moves: [] };
    const segs = rows.map((r, i) => ({ from: i ? Math.max(m.start, r[0]) : m.start, to: i + 1 < rows.length ? Math.max(m.start, rows[i + 1][0]) : m.end, country: r[1], place: r[2] }));
    return { segs, moves: rows.slice(1).filter((r) => r[0] > m.start).map((r) => ({ year: r[0], country: r[1], place: r[2] })) };
  }

  // the page's own height follows the header's (it wraps on a phone): CSS reads --hdr-h
  let headerWatch = false;
  function watchHeader() {
    const hdr = document.querySelector("header");
    if (headerWatch || !hdr) return;
    headerWatch = true;
    const set = () => document.documentElement.style.setProperty("--hdr-h", hdr.offsetHeight + "px");
    set();
    if (window.ResizeObserver) new ResizeObserver(set).observe(hdr); else addEventListener("resize", set);
  }

  function render(view, host) {
    watchHeader();
    const idx = host.idx, home = host.home;
    const levels = idx[home] ? generations(idx, home) : [[]];
    const living = new Set(), undated = new Set();
    const all = levels.map((ids, g) => ids.map((id) => {
      const m = model(idx, id, g);
      if (!m && g > 0) (lifeSpan(idx[id].d).living ? living : undated).add(id);
      return m;
    }).filter(Boolean));
    const maxGen = Math.max(0, ...all.map((l, g) => (l.length ? g : 0)));
    const S = { ppy: memory.ppy, gens: Math.min(memory.gens || FIRST_GENS, maxGen), hist: memory.hist, minYear: null, maxYear: 0, token: {} };
    const first1 = idx[home] ? first(idx[home].n) : "";
    view.innerHTML = '<section class="tl"><div class="tl-head"><h1>Timeline: ' + esc(first1) + "'s ancestors</h1>" +
      '<details class="tl-how"><summary>How to read this</summary><p>Each bar is a life, from birth to death, grouped by generation. The colour is the country they lived in; ' +
      'a diamond is the first record of them in a new country (a record, so the move itself may have been a little earlier). A faded end means the death year is not known. ' +
      'The shaded bands are the history they lived through: tap a band\'s name to read about it. Tap a bar to open that person.</p></details>' +
      '<div class="tl-bar-ctl"><span class="tl-grp" role="group" aria-label="Zoom"><button type="button" data-z="-1" aria-label="Zoom out">−</button><span class="tl-lab">Zoom</span><button type="button" data-z="1" aria-label="Zoom in">+</button></span>' +
      '<span class="tl-grp" role="group" aria-label="Generations"><button type="button" data-g="-1" aria-label="One generation fewer">−</button><span class="tl-lab" id="tl-gens"></span><button type="button" data-g="1" aria-label="One generation more">+</button></span>' +
      '<button type="button" class="tl-hist" aria-pressed="true">History</button><span class="tl-prog d" aria-live="polite"></span></div>' +
      '<div class="tl-legend" aria-label="Countries"></div><div class="tl-bandrow" aria-label="History" hidden></div></div>' +
      '<div class="tl-scroll" tabindex="0" role="region" aria-label="Timeline of ancestors"></div>' +
      '<div class="tl-note" role="status" hidden><button type="button" class="tl-x" aria-label="Close">×</button><span></span></div>' +
      '<p class="tl-foot d"></p></section>';
    const $ = (s) => view.querySelector(s);
    const root = $(".tl"), scroller = $(".tl-scroll"), note = $(".tl-note");
    const shown = () => all.slice(0, S.gens + 1);
    const yearsOf = () => { const ms = shown().flat(); return [Math.min(...ms.map((m) => m.start)), Math.max(...ms.map((m) => m.end))]; };

    const pad = () => Math.min(LABEL_PAD, Math.max(60, (scroller.clientWidth || innerWidth) * 0.2)); // room after the last bar for a name
    function fitPpy() { // the scale at which the whole span fits the width (up to ZFIT_MAX): no sideways scroll at the first look
      const [lo, hi] = yearsOf(), want = ((scroller.clientWidth || innerWidth) - pad() - X0 - 20) / (Math.ceil((hi + 4) / 10) * 10 - Math.floor((lo - 8) / 10) * 10);
      return Math.max(ZMIN, Math.min(ZFIT_MAX, want));
    }
    const px = (y) => X0 + (y - S.minYear) * S.ppy;

    function bandsHtml() { // chips for the bands in view, each on the first line where it fits; short names when the full ones need more than 4 lines
      const hist = (window.TimelineHistory || []).filter((b) => b.to >= S.minYear && b.from <= S.maxYear);
      const place = (name) => {
        const lanes = [];
        const chips = hist.map((b) => {
          const left = px(b.from), w = 16 + name(b).length * 6.6;
          let lane = lanes.findIndex((end) => end + 6 <= left);
          if (lane < 0) lane = lanes.push(0) - 1;
          lanes[lane] = left + w;
          return { b, left, lane, text: name(b) };
        });
        return { lanes: lanes.length, hist, chips };
      };
      const full = place((b) => b.label), short = place((b) => b.short || b.label);
      const best = [full, short].find((x) => x.lanes <= 3);
      return best ? best : Object.assign(short, { chips: [], lanes: 0, crowded: true }); // too crowded for the scale: the chips go in a row above it
    }

    function itemHtml(m) {
      const { segs, moves } = stretches(m);
      const left = px(m.start), w = Math.max(5, (m.end - m.start) * S.ppy);
      const places = segs.filter((s) => s.place).map((s) => s.country).filter((c, i, a) => a.indexOf(c) === i);
      const where = places.length ? "Lived in " + places.join(", then ") + ". " : m.birthPlace ? "Born in " + m.birthPlace + ". " : "";
      const movesText = moves.map((v) => "First record in " + v.country + ": " + v.year + (v.place ? " (" + v.place.split(",")[0] + ")" : "") + ".").join(" ");
      const title = m.name + ", " + sayDates(m.d) + ". " + where + movesText;
      const inner = segs.map((s) => '<i class="seg' + (s.country === UNKNOWN ? " unk" : "") + '" style="left:' + ((s.from - m.start) * S.ppy).toFixed(1) + "px;width:" +
        Math.max(0, (s.to - s.from) * S.ppy).toFixed(1) + "px;background:" + (s.country === UNKNOWN ? "" : colour(s.country)) + '"></i>').join("") +
        moves.map((v) => '<b class="mv" style="left:' + ((v.year - m.start) * S.ppy).toFixed(1) + 'px;border-color:' + colour(v.country) + '"></b>').join("");
      // the name goes after the bar; when it would run past the right edge and there is room before the bar, it goes before it
      const est = m.name.length * 7.2 + (innerWidth <= 600 ? 0 : m.d.length * 5.8) + 14, flip = left + w + est > S.trackW && left > est * 0.6;
      const pos = flip ? "right:" + Math.max(0, S.trackW - left - w).toFixed(1) + "px;max-width:" + Math.max(40, left + w).toFixed(1) + "px"
        : "left:" + left.toFixed(1) + "px;max-width:" + Math.max(40, S.trackW - left).toFixed(1) + "px";
      return '<a class="tl-item' + (flip ? " flip" : "") + (m.tl ? "" : " pending") + '" data-id="' + esc(m.id) + '" href="#p=' + esc(m.id) + '" style="' + pos + '" title="' + esc(title) + '" aria-label="' + esc(title) + '">' +
        '<span class="tl-life' + (m.open ? " open" : "") + (m.approx ? " approx" : "") + (m.end === m.start ? " dot" : "") + '" style="width:' + w.toFixed(1) + 'px">' + inner + '</span>' +
        '<span class="tl-name">' + esc(m.name) + ' <small>' + esc(m.d) + "</small></span></a>";
    }

    function tickStep() { return [5, 10, 20, 25, 50, 100].find((s) => s * S.ppy >= 58) || 100; }

    function draw(anchor) { // the scrolling content for the generations and scale in S; scroll kept on the same year (anchor: {year, x}, else the middle)
      const ms = shown();
      const [lo, hi] = yearsOf();
      const keep = S.minYear !== null && scroller.clientWidth ? S.minYear + (scroller.scrollLeft + scroller.clientWidth / 2 - X0) / S.ppy : null;
      S.minYear = Math.floor((lo - 8) / 10) * 10;
      S.maxYear = Math.ceil((hi + 4) / 10) * 10;
      const bands = bandsHtml();
      const axisH = (S.hist ? bands.lanes * LANE_H : 0) + TICK_H + 4;
      S.pad = pad();
      const width = S.trackW = Math.ceil(px(S.maxYear) + S.pad);
      const step = tickStep();
      let ticks = "", grid = "";
      for (let y = Math.ceil(S.minYear / step) * step; y <= S.maxYear; y += step) {
        if (px(y) < 20) continue;
        ticks += '<span class="tk" style="left:' + px(y).toFixed(1) + 'px">' + y + "</span>";
        grid += '<i class="gl" style="left:' + px(y).toFixed(1) + 'px"></i>';
      }
      const chips = S.hist ? bands.chips.map((c) => '<button type="button" class="tl-chip" data-b="' + esc(c.b.id) + '" style="left:' + c.left.toFixed(1) + "px;top:" + (c.lane * LANE_H + 1) + "px;--bh:" + c.b.hue + '">' + esc(c.text) + "</button>").join("") : "";
      const cols = S.hist ? bands.hist.map((b) => '<i class="band" style="left:' + px(b.from).toFixed(1) + "px;width:" + Math.max(3, (b.to + 1 - b.from) * S.ppy).toFixed(1) + "px;--bh:" + b.hue + '"></i>').join("") : "";
      const body = ms.map((list, g) => (list.length ? '<div class="tl-gen"><span>' + (g === 0 ? esc(first1) : genName(g)) + ' <small>' + list.length + "</small></span></div>" +
        list.map((m) => '<div class="tl-row">' + itemHtml(m) + "</div>").join("") : "")).join("");
      scroller.innerHTML = '<div class="tl-track" style="width:' + width + 'px"><div class="tl-axis" style="height:' + axisH + 'px">' + chips + '<div class="tl-ticks" style="top:' + (axisH - TICK_H - 2) + 'px">' + ticks + "</div></div>" +
        '<div class="tl-bands" style="top:' + axisH + 'px">' + grid + cols + '</div><div class="tl-body">' + body + "</div></div>";
      if (anchor) scroller.scrollLeft = Math.max(0, px(anchor.year) - anchor.x);
      else if (keep !== null) scroller.scrollLeft = Math.max(0, px(keep) - scroller.clientWidth / 2);
      const row = $(".tl-bandrow");
      row.hidden = !(S.hist && bands.crowded);
      row.innerHTML = row.hidden ? "" : bands.hist.map((b) => '<button type="button" class="tl-chip row" data-b="' + esc(b.id) + '" style="--bh:' + b.hue + '">' + esc(b.short || b.label) + "</button>").join("");
      $("#tl-gens").textContent = S.gens + (S.gens === 1 ? " generation" : " generations");
      $('[data-g="-1"]').disabled = S.gens <= 1;
      $('[data-g="1"]').disabled = S.gens >= maxGen;
      $('[data-z="-1"]').disabled = S.ppy <= ZMIN * 1.001;
      $('[data-z="1"]').disabled = S.ppy >= ZMAX * 0.999;
      $(".tl-hist").setAttribute("aria-pressed", S.hist);
      legend();
      foot();
    }

    function legend() {
      const box = $(".tl-legend");
      if (!box) return; // the chart was closed while its places were still loading
      const seen = [];
      let pending = false;
      for (const m of shown().flat()) {
        if (!m.tl) pending = true;
        for (const s of stretches(m).segs) if (s.country !== UNKNOWN && !seen.includes(s.country)) seen.push(s.country);
      }
      box.innerHTML = seen.map((c) => '<span class="lg"><i style="background:' + colour(c) + '"></i>' + esc(c) + "</span>").join("") +
        (pending ? '<span class="lg"><i class="unk"></i>' + UNKNOWN + "</span>" : "");
    }

    function foot() {
      const n = shown().flat().length, parts = [n + (n === 1 ? " life" : " lives") + " shown"];
      if (undated.size) parts.push(undated.size + " without a known birth or death year " + (undated.size === 1 ? "is" : "are") + " left out");
      if (living.size) parts.push(living.size + (living.size === 1 ? " living relative is" : " living relatives are") + " not shown");
      $(".tl-foot").textContent = parts.join("; ") + ".";
    }

    // the places of each shown person, six files at a time, nearest generation first; a bar is redrawn when its file is in
    async function loadPlaces() {
      const token = (S.token = {});
      const todo = shown().flat().filter((m) => !memory.tl.has(m.id));
      let done = 0;
      const total = todo.length, prog = $(".tl-prog");
      const upd = () => { prog.textContent = done < total ? "Loading places " + done + "/" + total : ""; };
      const lanes = Array.from({ length: Math.min(6, total) }, async () => {
        while (todo.length && S.token === token && root.isConnected) {
          const m = todo.shift();
          let rows = null;
          try { rows = (await host.page(m.id)).tl || null; } catch (_) { rows = null; }
          memory.tl.set(m.id, rows);
          done++; upd();
          if (S.token !== token) return;
          for (const ms of all) for (const x of ms) if (x.id === m.id) x.tl = rows;
          const el = scroller.querySelector('[data-id="' + CSS.escape(m.id) + '"]');
          if (el) { el.outerHTML = itemHtml(all[m.g].find((x) => x.id === m.id)); }
          schedule(legend);
        }
      });
      upd();
      await Promise.all(lanes);
      if (S.token === token) { prog.textContent = ""; legend(); }
    }
    let raf = 0;
    const schedule = (fn) => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; fn(); }); };
    for (const ms of all) for (const m of ms) if (memory.tl.has(m.id)) m.tl = memory.tl.get(m.id);

    function zoomTo(ppy, anchor) { // anchor: {year, x}: the year that stays under x (pixels from the pane's left edge)
      S.ppy = memory.ppy = Math.max(ZMIN, Math.min(ZMAX, ppy));
      draw(anchor);
    }
    const zoom = (dir) => zoomTo(S.ppy * (dir > 0 ? ZSTEP : 1 / ZSTEP));
    // two-finger pinch: while the fingers move the track is only stretched (scaleX about the point between them; redrawing would
    // remove the touched elements and end the gesture); when they lift the real scale is set and the year between them stays there
    let pinch = null;
    const spread = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY) || 1;
    const mid = (e) => (e.touches[0].clientX + e.touches[1].clientX) / 2 - scroller.getBoundingClientRect().left;
    const endPinch = () => {
      const q = pinch;
      pinch = null;
      if (!q) return;
      q.track.style.transform = "";
      if (q.r !== 1) zoomTo(q.ppy * q.r, { year: q.year, x: q.x });
    };
    scroller.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 2) return endPinch();
      const x = mid(e);
      pinch = { d: spread(e), ppy: S.ppy, r: 1, x, year: S.minYear + (scroller.scrollLeft + x - X0) / S.ppy, track: scroller.querySelector(".tl-track") };
      pinch.track.style.transformOrigin = (scroller.scrollLeft + x) + "px 0";
    }, { passive: true });
    scroller.addEventListener("touchmove", (e) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      pinch.r = Math.max(ZMIN / pinch.ppy, Math.min(ZMAX / pinch.ppy, spread(e) / pinch.d));
      pinch.track.style.transform = "scaleX(" + pinch.r + ")";
    }, { passive: false });
    scroller.addEventListener("touchend", (e) => { if (e.touches.length < 2) endPinch(); }, { passive: true });
    scroller.addEventListener("touchcancel", endPinch, { passive: true });
    root.addEventListener("click", (e) => {
      const z = e.target.closest("[data-z]"), g = e.target.closest("[data-g]"), c = e.target.closest(".tl-chip");
      if (z) zoom(+z.dataset.z);
      else if (g) {
        S.gens = Math.max(1, Math.min(maxGen, S.gens + +g.dataset.g));
        memory.gens = S.gens;
        draw();
        loadPlaces();
      } else if (e.target.closest(".tl-hist")) { S.hist = !S.hist; memory.hist = S.hist; draw(); note.hidden = true; }
      else if (c) {
        const b = window.TimelineHistory.find((x) => x.id === c.dataset.b);
        note.querySelector("span").textContent = b ? b.text : "";
        note.style.setProperty("--bh", b ? b.hue : 0);
        note.hidden = !b;
      } else if (e.target.closest(".tl-x")) note.hidden = true;
    });
    scroller.addEventListener("scroll", () => { memory.pos = [scroller.scrollLeft, scroller.scrollTop]; }, { passive: true });
    scroller.addEventListener("wheel", (e) => { // ctrl + wheel (or a trackpad pinch) zooms
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoom(e.deltaY < 0 ? 1 : -1);
    }, { passive: false });

    if (!shown().flat().length || !idx[home]) {
      scroller.innerHTML = '<p class="tl-empty">No ancestors with a known birth or death year are in this tree yet.</p>';
      $(".tl-bar-ctl").hidden = true;
      return;
    }
    if (!S.ppy) S.ppy = fitPpy();
    memory.ppy = S.ppy;
    draw();
    if (memory.pos) { scroller.scrollLeft = memory.pos[0]; scroller.scrollTop = memory.pos[1]; }
    loadPlaces();
  }
  return { render, lifeSpan, generations, stretches };
})();
