"use strict";
// What the family did for work (#viz=work): how the family's work divides into 15 kinds of job, decade by decade, as each decade's SHARE
// (bands stack to 100%, the default) or as a streamgraph of raw COUNTS, with the name of the job written on its band; the most unusual
// job titles; and a tap on a band lists the people and their exact titles. The share view cuts off the decades with fewer than 10 people
// at work, fades those under 40, and prints how many people were at work (n) under each year, so a thin decade is not read as a trend.
// Built in the browser from the reader's own decrypted index (state.idx for names and dates, state.work for the titles of work, filled
// from the index's `o` by tools/site/work_data.py), so a share link sees only its own people. A living person is never in `o`: the
// page counts the living from their cards and names none.
// A person is taken to have worked from age 15 to the death year or age 65, whichever is first; a person with two kinds of job
// shares each year between them (a job with a year on it holds only the years around that year, when those fall in the working
// life). Pure part: FamilyWork.model(work, idx), FamilyWork.unusual(model); drawing: FamilyWork.show(view, state).
const FamilyWork = (function () {
  const GROUPS = ["Farming", "Trades and crafts", "Railway and transport", "Mining and oil", "Merchant and business", "Teaching", "Clergy", "Medicine",
    "Military and police", "Office and government", "Homemaker", "Labour and service", "Engineering and technical", "Law, arts and sport", "Other / unclear"];
  const OTHER = GROUPS.length - 1, HOME = 10;
  // mid-tone fills that carry white writing on the light and the dark theme alike
  const COLOR = ["#6b8f3a", "#8b5a2b", "#3d6a99", "#4a4a4a", "#a8456b", "#7a5aa6", "#a8861b", "#c0392b", "#3f5f4a", "#2e9aa0", "#d0809f", "#8a7a6b", "#d9772b", "#2f8f5b", "#8a8f98"];
  const LAST = 1990, START = 15, END = 65, NOW = new Date().getFullYear();
  const SHARE_FROM = 10, SHARE_FADE = 40;  // share view: first decade with this many at work; decades below the second are faded
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const num = (n) => n.toLocaleString("en-CA");
  const view = { open: -1, mode: "share" };
  const span = (d) => (typeof Families !== "undefined" ? Families.span(d) : null);

  // { people: [{id, n, d, s, jobs: [[group, title, year]], groups: Set}], decades: [first decade...], layers: [{g, v: [people at work, by decade]}],
  //   total: [by decade], byGroup: [[people]], living }
  function model(work, idx) {
    const people = [];
    let living = 0;
    for (const c of Object.values(idx || {})) if (/^living/i.test(c.d || "")) living++;
    for (const [id, jobs] of Object.entries(work || {})) {
      const c = (idx || {})[id];
      if (!c || !jobs.length) continue;
      people.push({ id, n: c.n, d: c.d || "", s: span(c.d), jobs, groups: new Set(jobs.map((j) => j[0])) });
    }
    people.sort((a, b) => (a.s ? a.s.from : 9999) - (b.s ? b.s.from : 9999) || (a.n < b.n ? -1 : a.n > b.n ? 1 : 0));
    const byGroup = GROUPS.map(() => []);
    for (const p of people) for (const g of p.groups) byGroup[g].push(p);
    const D0 = 1700, N = Math.floor(NOW / 10) - D0 / 10 + 1;
    const acc = GROUPS.map(() => new Float64Array(N));
    for (const p of people) {
      if (!p.s) continue;
      const a = Math.min(p.s.from + START, p.s.to), b = Math.min(p.s.to, p.s.from + END);
      const range = new Map();  // group -> [from, to] of the years its dated titles hold, inside the working life
      for (const g of p.groups) {
        const ys = p.jobs.filter((j) => j[0] === g && j[2]).map((j) => j[2]);
        if (!ys.length) { range.set(g, [a, b]); continue; }
        const lo = Math.max(a, Math.min(...ys) - 5), hi = Math.min(b, Math.max(...ys) + 5);
        range.set(g, lo <= hi ? [lo, hi] : [a, b]);
      }
      for (let y = a; y <= b; y++) {
        if (y < D0 || y > NOW) continue;
        let on = [...p.groups].filter((g) => range.get(g)[0] <= y && y <= range.get(g)[1]);
        if (!on.length) on = [...p.groups];
        const i = Math.floor((y - D0) / 10);
        for (const g of on) acc[g][i] += 1 / on.length / 10;  // the decade's value: the average number at work in its years
      }
    }
    const total = new Float64Array(N);
    for (const v of acc) for (let i = 0; i < N; i++) total[i] += v[i];
    let lo = 0, hi = N - 1;
    const mx = Math.max(...total);
    while (lo < N && total[lo] < Math.max(0.5, mx * 0.015)) lo++;
    while (hi > lo && total[hi] < 0.5) hi--;
    hi = Math.min(hi, Math.floor((LAST - D0) / 10));  // the living are left out, so the last decades would only fade: stop at LAST
    const decades = [];
    for (let i = lo; i <= hi; i++) decades.push(D0 + i * 10);
    const layers = acc.map((v, g) => ({ g, v: Array.from(v.slice(lo, hi + 1)), n: byGroup[g].length }));
    return { people, byGroup, decades, layers, total: Array.from(total.slice(lo, hi + 1)), living, undated: people.filter((p) => !p.s).length };
  }

  // the most unusual titles: ones held by one person in the whole tree whose words are themselves rare, the rarest first, no more than
  // two from a group so the list is not one trade's oddities
  function unusual(m, max = 10) {
    const word = new Map(), title = new Map();
    const words = (t) => t.toLowerCase().match(/[a-z]{3,}/g) || [];
    for (const p of m.people) for (const j of p.jobs) {
      title.set(j[1].toLowerCase(), (title.get(j[1].toLowerCase()) || 0) + 1);
      for (const w of new Set(words(j[1]))) word.set(w, (word.get(w) || 0) + 1);
    }
    const c = [];
    for (const p of m.people) for (const j of p.jobs) {
      if (title.get(j[1].toLowerCase()) !== 1 || j[0] === HOME || j[0] === OTHER || j[1].endsWith("...")) continue;
      const w = words(j[1]);
      if (!w.length || j[1].split(/\s+/).length > 4 || /photo/i.test(j[1])) continue;  // a title, not a sentence
      c.push({ p, job: j, rare: Math.min(...w.map((x) => word.get(x))), len: j[1].length });
    }
    c.sort((a, b) => a.rare - b.rare || b.len - a.len || (a.p.id < b.p.id ? -1 : 1));
    const per = new Map(), out = [];
    for (const x of c) {
      if ((per.get(x.job[0]) || 0) >= 2) continue;
      per.set(x.job[0], (per.get(x.job[0]) || 0) + 1);
      out.push(x);
      if (out.length >= max) break;
    }
    return out.sort((a, b) => (a.p.s ? a.p.s.from : 9999) - (b.p.s ? b.p.s.from : 9999));
  }

  // inside-out order: the oldest kinds of work in the middle, later ones alternately above and below
  function order(m) {
    const c = m.layers.filter((l) => l.v.some((x) => x > 0)).map((l) => {
      const s = l.v.reduce((a, x) => a + x, 0);
      return { l, mid: l.v.reduce((a, x, i) => a + x * i, 0) / (s || 1) };
    }).sort((a, b) => a.mid - b.mid);
    const out = [];
    c.forEach((x, i) => (i % 2 ? out.unshift(x.l) : out.push(x.l)));
    return out;
  }

  // bottom-to-top order of the share view: the oldest kinds of work at the foot, "other / unclear" always on top
  function stackOrder(m) {
    const c = m.layers.filter((l) => l.v.some((x) => x > 0)).map((l) => {
      const s = l.v.reduce((a, x) => a + x, 0);
      return { l, mid: l.g === OTHER ? 1e9 : l.v.reduce((a, x, i) => a + x * i, 0) / (s || 1) };
    }).sort((a, b) => a.mid - b.mid);
    return c.map((x) => x.l);
  }

  // the model from decade index `from` on (the share view starts where there are enough people)
  function fromDecade(m, i) {
    return { decades: m.decades.slice(i), total: m.total.slice(i), layers: m.layers.map((l) => ({ g: l.g, n: l.n, v: l.v.slice(i) })), byGroup: m.byGroup };
  }

  // a smooth curve through the points (monotone cubic Hermite as an SVG path piece), so a band never swells between decades
  function curve(pts) {
    const n = pts.length;
    if (n < 2) return "";
    const dx = [], sl = [];
    for (let i = 0; i < n - 1; i++) { dx.push(pts[i + 1][0] - pts[i][0]); sl.push((pts[i + 1][1] - pts[i][1]) / dx[i]); }
    const t = [sl[0]];
    for (let i = 1; i < n - 1; i++) t.push(sl[i - 1] * sl[i] <= 0 ? 0 : (sl[i - 1] + sl[i]) / 2);
    t.push(sl[n - 2]);
    for (let i = 0; i < n - 1; i++) {
      if (sl[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
      const a = t[i] / sl[i], b = t[i + 1] / sl[i], h = Math.hypot(a, b);
      if (h > 3) { t[i] = 3 * a / h * sl[i]; t[i + 1] = 3 * b / h * sl[i]; }
    }
    let d = "";
    for (let i = 0; i < n - 1; i++) {
      const w = dx[i] / 3;
      d += "C" + (pts[i][0] + w).toFixed(1) + "," + (pts[i][1] + t[i] * w).toFixed(1) + " " + (pts[i + 1][0] - w).toFixed(1) + "," +
        (pts[i + 1][1] - t[i + 1] * w).toFixed(1) + " " + pts[i + 1][0].toFixed(1) + "," + pts[i + 1][1].toFixed(1);
    }
    return d;
  }

  // geometry of the stream for a width: bands [{g, top: [[x, y]], bot: [[x, y]], k: thickness px by decade}], scale, height
  function layout(m, W, H, mode) {
    const share = mode === "share", ls = share ? stackOrder(m) : order(m), n = m.decades.length;
    const L = share ? 34 : 8, R = 8, T = share ? 10 : 28, B = share ? 38 : 22;
    const max = Math.max(...m.total, 1), k = (H - T - B) / max, mid = T + (H - T - B) / 2;
    const x = (i) => L + (n === 1 ? (W - L - R) / 2 : i * (W - L - R) / (n - 1));
    // streamgraph: centred, the lowest edge `base`; share: every decade fills the full height, from the foot up
    const base = share ? m.total.map(() => H - B) : m.total.map((t) => mid + t * k / 2);
    const cur = base.slice(), bands = [];
    for (const l of ls) {
      const bot = cur.map((y, i) => [x(i), y]);
      const th = l.v.map((v, i) => (share ? v / (m.total[i] || 1) * (H - T - B) : v * k));
      for (let i = 0; i < n; i++) cur[i] -= th[i];
      bands.push({ g: l.g, bot, top: cur.map((y, i) => [x(i), y]), th });
    }
    return { bands, x, k, L, R, T, B, H, W, max };
  }

  function bandPath(b) {
    const top = b.top, bot = b.bot;
    if (top.length === 1) return "";
    const rev = bot.slice().reverse();
    return "M" + top[0][0].toFixed(1) + "," + top[0][1].toFixed(1) + curve(top) + "L" + rev[0][0].toFixed(1) + "," + rev[0][1].toFixed(1) + curve(rev) + "Z";
  }

  // where on a band to write its name: the x where the whole word (textW wide, fs tall) fits inside the band, at or right of minX, the
  // roomiest spot first. null when no spot fits
  function labelSpot(b, lay, textW, fs, minX) {
    const n = b.th.length, xs = b.top.map((p) => p[0]);
    const at = (arr, q) => {
      let i = 0;
      while (i < n - 2 && xs[i + 1] < q) i++;
      const f = Math.min(1, Math.max(0, (q - xs[i]) / (xs[i + 1] - xs[i] || 1)));
      return arr[i] * (1 - f) + arr[i + 1] * f;
    };
    const top = b.top.map((p) => p[1]), bot = b.bot.map((p) => p[1]);
    let best = null;
    for (let px = Math.max(lay.L, minX || 0) + textW / 2; px <= lay.W - lay.R - textW / 2; px += 4) {
      const y = (at(top, px) + at(bot, px)) / 2;
      let room = 1e9;
      for (let q = px - textW / 2; q <= px + textW / 2; q += 5) room = Math.min(room, at(bot, q) - (y + fs * 0.62), (y - fs * 0.62) - at(top, q));
      if (!best || room > best.room) best = { x: px, y, room };
    }
    return best && best.room >= 1 ? { x: best.x, y: best.y } : null;
  }

  const titleList = (jobs) => jobs.map((j) => esc(j[1]) + (j[2] ? " (" + j[2] + ")" : "")).join("; ");
  const years = (p) => (p.s ? "" : " · no years on the card");

  function detail(m, g) {
    const ps = m.byGroup[g], counts = new Map();
    for (const p of ps) for (const j of p.jobs) if (j[0] === g) { const k = j[1].toLowerCase(); const c = counts.get(k) || [j[1], 0]; c[1]++; counts.set(k, c); }
    const common = [...counts.values()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 6).map((c) => esc(c[0]) + (c[1] > 1 ? " (" + c[1] + ")" : "")).join(", ");
    return '<h2><span class="wk-sw" style="background:' + COLOR[g] + '"></span>' + GROUPS[g] + ' <span class="wk-n">' + num(ps.length) + (ps.length === 1 ? " person" : " people") + "</span></h2>" +
      '<p class="wk-sub">Most common titles: ' + common + ".</p>" +
      '<ul class="wk-ul">' + ps.map((p) => '<li><a href="#p=' + esc(p.id) + '">' + esc(p.n) + '</a> <span class="d">' + esc(p.d) + "</span>" + years(p) +
        '<br><span class="wk-t">' + titleList(p.jobs) + "</span></li>").join("") + "</ul>";
  }

  function show(root, S) {
    document.title = "What the family did for work - Family tree";
    const m = model(S.work, S.idx);
    if (!m.people.length) {
      root.innerHTML = '<div class="wk"><h1>What the family did for work</h1><p class="note">No jobs are recorded for the people this link shows.</p></div>';
      return;
    }
    const un = unusual(m);
    const first = Math.max(0, m.total.findIndex((t) => t >= SHARE_FROM));
    const sm = fromDecade(m, first);
    const other = m.byGroup[OTHER].length;
    root.innerHTML = '<div class="wk"><h1>What the family did for work</h1>' +
      '<p class="note">What kind of work the family did, decade by decade, from the job titles in the tree and its records: ' + num(m.people.length) +
      " people, " + num(m.people.reduce((a, p) => a + p.jobs.length, 0)) + ' titles. Each title was put in a kind by its words, so "coal miner" is mining and "cooper" is a trade; ' +
      num(other) + " people have only titles that name no kind of work (\"worked for IBM\") and sit in \"other / unclear\". The exact titles are listed under each band. " +
      "A person is taken to have worked from age 15 to the death year or age 65, whichever comes first, and a person with two kinds of job shares the years between them." +
      (m.undated ? " " + num(m.undated) + " with no years on their card are listed but not drawn." : "") +
      " The living are not shown (" + num(m.living) + " living in this tree), so the chart stops at the 1990s. Tap a band to see who held those jobs.</p>" +
      '<div class="wk-seg" role="group" aria-label="What the bands show"><button type="button" data-m="share">Share of each decade</button>' +
      '<button type="button" data-m="count">Number of people</button></div>' +
      '<div class="wk-chart" id="wk-chart"></div><p class="wk-nnote" id="wk-nnote"></p><p class="wk-chips" id="wk-chips"></p>' +
      '<h2 class="wk-h">The most unusual jobs</h2><ul class="wk-un">' + un.map((x) => '<li><b>' + esc(x.job[1]) + '</b> <span class="wk-k">' + GROUPS[x.job[0]].toLowerCase() + "</span><br>" +
        '<a href="#p=' + esc(x.p.id) + '">' + esc(x.p.n) + '</a> <span class="d">' + esc(x.p.d) + "</span></li>").join("") + "</ul>" +
      '<div class="wk-detail" id="wk-detail" tabindex="-1"></div></div>';
    const chart = root.querySelector("#wk-chart"), chips = root.querySelector("#wk-chips"), det = root.querySelector("#wk-detail"), nnote = root.querySelector("#wk-nnote");
    const seg = root.querySelector(".wk-seg");
    const pick = (g) => {
      view.open = view.open === g ? -1 : g;
      det.innerHTML = view.open < 0 ? "" : detail(m, view.open);
      paint(true);
      if (view.open >= 0) det.scrollIntoView({ block: "start", behavior: "smooth" });
    };
    let lastW = 0;
    function paint(force) {
      const W = Math.max(280, Math.floor(chart.clientWidth || 600));
      if (!force && W === lastW) return;
      lastW = W;
      const share = view.mode === "share", mm = share ? sm : m;
      for (const b of seg.querySelectorAll("button")) b.setAttribute("aria-pressed", String(b.dataset.m === view.mode));
      const H = W < 520 ? 340 : W < 800 ? 380 : 420;
      const lay = layout(mm, W, H, view.mode);
      const dim = (g) => (view.open >= 0 && view.open !== g ? " dim" : "");
      let svg = '<svg viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' +
        (share ? "Share of the family at work in each kind of job, by decade" : "Streamgraph of the number of people at work in each kind of job, by decade") + '">';
      const small = [];
      let labels = "";
      const put = [];
      const fs = W < 520 ? 11 : 12.5;
      if (share) for (const f of [0.25, 0.5, 0.75]) svg += '<line class="wk-grid" x1="' + lay.L + '" x2="' + (W - lay.R) + '" y1="' + (H - lay.B - f * (H - lay.T - lay.B)).toFixed(1) + '" y2="' + (H - lay.B - f * (H - lay.T - lay.B)).toFixed(1) + '"></line>';
      let thin = 0;
      if (share) while (thin < mm.decades.length - 1 && mm.total[thin] < SHARE_FADE) thin++;
      const minX = share && thin > 0 ? lay.x(thin) : 0;  // labels stay out of the washed-out decades
      for (const b of lay.bands) {
        svg += '<path class="wk-band' + dim(b.g) + '" data-g="' + b.g + '" fill="' + COLOR[b.g] + '" d="' + bandPath(b) + '" tabindex="0" role="button" aria-label="' + GROUPS[b.g] + ", " + m.byGroup[b.g].length + ' people"></path>';
      }
      for (const b of lay.bands) {
        const tw = GROUPS[b.g].length * fs * 0.6 + 6, sp = labelSpot(b, lay, tw, fs, minX);
        const clash = sp && put.some((q) => Math.abs(q.y - sp.y) < fs + 2 && Math.abs(q.x - sp.x) < (q.w + tw) / 2);
        if (sp && !clash) { put.push({ x: sp.x, y: sp.y, w: tw }); labels += '<text class="wk-lab' + dim(b.g) + '" x="' + sp.x.toFixed(1) + '" y="' + (sp.y + fs * 0.35).toFixed(1) + '" font-size="' + fs + '">' + GROUPS[b.g] + "</text>"; }
        else small.push(b.g);
      }
      svg += labels;
      const dec = mm.decades;
      // share view: the decades with few people are washed out, and the percent scale is written on the left
      if (share) {
        if (thin > 0) {
          const x1 = lay.x(thin);
          svg += '<rect class="wk-fade" x="' + lay.L + '" y="' + lay.T + '" width="' + (x1 - lay.L).toFixed(1) + '" height="' + (H - lay.T - lay.B) + '"></rect>';
        }
        for (const f of [0, 0.5, 1]) svg += '<text class="wk-ax" x="' + (lay.L - 5) + '" y="' + (H - lay.B - f * (H - lay.T - lay.B) + 4).toFixed(1) + '" text-anchor="end" font-size="10.5">' + Math.round(f * 100) + "%</text>";
      }
      // the decades on the foot, centuries in full; in the share view the people at work (n) under each year
      for (let i = 0; i < dec.length; i++) {
        const y = dec[i];
        if (y % 50 && !(W > 700 && y % 50 === 0)) continue;
        if (W < 520 && y % 100) continue;
        const near = i === dec.length - 1 && dec.some((d, j) => j !== i && d % 100 === 0 && lay.x(i) - lay.x(j) < 40);
        if (near) continue;
        const anchor = i === 0 ? "start" : i === dec.length - 1 ? "end" : "middle";
        svg += '<text class="wk-ax" x="' + lay.x(i).toFixed(1) + '" y="' + (share ? H - 20 : H - 6) + '" text-anchor="' + anchor + '" font-size="11">' + y + (i === dec.length - 1 ? "s" : "") + "</text>";
        if (share) svg += '<text class="wk-n2" x="' + lay.x(i).toFixed(1) + '" y="' + (H - 7) + '" text-anchor="' + anchor + '" font-size="10">n=' + num(Math.round(mm.total[i])) + "</text>";
      }
      if (!share) {
        // the busiest decade and how many were at work then
        const pk = m.total.indexOf(Math.max(...m.total));
        svg += '<text class="wk-pk" x="' + (lay.x(pk) > W - 150 ? W - 8 : lay.x(pk)).toFixed(1) + '" y="12" text-anchor="' + (lay.x(pk) > W - 150 ? "end" : "middle") + '" font-size="11">busiest: ' + dec[pk] + "s, about " + num(Math.round(m.total[pk])) + " at work</text>";
      }
      svg += "</svg>";
      chart.innerHTML = svg;
      nnote.textContent = share
        ? "Each decade's bands add up to 100%. n is the number of people at work in that decade" + (thin ? "; the greyed decades (before " + dec[thin] + ") have fewer than " + SHARE_FADE + " people, and decades before " + dec[0] + " have fewer than " + SHARE_FROM + " and are not drawn." : ".") +
          " The latest decades hold only people who have already died, so they lean towards those who died young."
        : "Thickness is the number of people at work. It falls after the 1950s because the living are left out, not because fewer people worked: use the share view to compare decades.";
      const gl = lay.bands.filter((b) => small.includes(b.g)).map((b) => b.g);
      chips.innerHTML = (gl.length ? "Too thin to label: " : "") + gl.map((g) => '<button type="button" class="wk-chip' + (view.open === g ? " on" : "") + '" data-g="' + g + '"><i style="background:' + COLOR[g] + '"></i>' + GROUPS[g] + " " + num(m.byGroup[g].length) + "</button>").join(" ");
    }
    seg.addEventListener("click", (e) => { const b = e.target.closest("[data-m]"); if (b && b.dataset.m !== view.mode) { view.mode = b.dataset.m; paint(true); } });
    chart.addEventListener("click", (e) => { const b = e.target.closest("[data-g]"); if (b) pick(+b.dataset.g); });
    chart.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { const b = e.target.closest("[data-g]"); if (b) { e.preventDefault(); pick(+b.dataset.g); } } });
    chips.addEventListener("click", (e) => { const b = e.target.closest("[data-g]"); if (b) pick(+b.dataset.g); });
    if (view.open >= 0 && !m.byGroup[view.open].length) view.open = -1;
    det.innerHTML = view.open < 0 ? "" : detail(m, view.open);
    paint(true);
    if (!show.wired) { show.wired = true; addEventListener("resize", () => { const c = document.getElementById("wk-chart"); if (c && c.__paint) c.__paint(); }); }
    chart.__paint = () => paint(false);
    window.scrollTo(0, 0);
  }

  function add(S, o) { S.work = Object.assign(S.work || {}, o); }

  const api = { show, add, model, unusual, layout, fromDecade, stackOrder, GROUPS, view };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
