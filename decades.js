"use strict";
// Decades (#viz=decades): Tufte-style small multiples. One small map per decade, every panel on the same projection and extent,
// so where the family lived can be compared at a glance. Drawn as plain SVG from the bundled Natural Earth outline (world.js);
// no tiles, no library. The data is the reader's own index `g` (state.geo, kept by MigrationMap.add), so only the people this
// reader can see appear and a living person never does. A dot is a place, sized by how many people were there that decade and
// coloured by side of the family; a tap on a panel opens the migration map at that decade (#viz=migration&d=1900).
const Decades = (function () {
  const SIDES = ["#8a8174", "#2f6fb0", "#d4642c"];
  const SIDE_DARK = ["#a79e8f", "#6fa6dc", "#f0915a"];
  // lon/lat boxes; x is stretched by cos(middle latitude) so a degree of longitude is as wide as it is at the middle of the view
  const EXTENTS = [
    { name: "Europe + North America", lon: [-132, 40], lat: [28, 64], mid: 46, fs: 8.5,
      marks: [["Canada", 58, -100], ["United States", 37, -100], ["Europe", 57, 14]] },
    { name: "Prairies close-up", lon: [-124, -92], lat: [43, 58], mid: 51, fs: 10, again: true,
      marks: [["Alberta", 55.6, -116.6], ["Saskatchewan", 54.6, -105.7], ["Manitoba", 55.3, -98.8], ["Montana", 46.9, -109.6], ["North Dakota", 47.4, -100.4], ["Minnesota", 46.5, -94.5],
        ["Calgary", 51.05, -114.07, 1], ["Edmonton", 53.55, -113.49, 1], ["Medicine Hat", 50.04, -110.68, 1], ["Regina", 50.45, -104.61, 1], ["Saskatoon", 52.13, -106.67, 1], ["Winnipeg", 49.9, -97.14, 1]] },
  ];
  const W = 360, FIRST = 1750;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const dec = (y) => Math.floor(y / 10) * 10;

  // the people placed in the years lo..hi (a decade, or the folded early years): one place each, where they died if that was in
  // the years, else where they were born (a person alive then and gone later sits at the last place we know before: birth)
  function placed(geo, lo, hi, live) {
    const out = [];
    // the living are only counts (no id, no name, no town): in every decade from their birth decade on, at a province, state or country
    for (const r of live ? live.rows : []) if (r.dec <= hi) out.push({ id: null, p: r.p, side: r.side, n: r.n });  // p is null: a birth year but no place we can map
    for (const [id, g] of Object.entries(geo)) {
      if (!g.by) continue;
      const died = g.dy && g.dy >= lo && g.dy <= hi, alive = g.by <= hi && g.dy && g.dy >= lo;
      if (!alive) continue;
      const p = (died && g.d) || (g.by <= hi && g.b) || null;
      if (p) out.push({ id, p, side: g.side });
    }
    return out;
  }

  // the panels: [{lo, hi, label, people}], decades with too few people folded into one "Before 18xx" panel at the start
  function panels(geo, live) {
    let first = 9999, last = 0;
    for (const g of Object.values(geo)) {
      if (g.by) { first = Math.min(first, g.by); last = Math.max(last, g.by); }
      if (g.dy) last = Math.max(last, g.dy);
    }
    if (live && live.rows.length) last = Math.max(last, new Date().getFullYear());  // the living are here now
    if (!last) return [];
    const rows = [];
    for (let d = FIRST; d <= dec(last); d += 10) rows.push({ lo: d, hi: d + 9, people: placed(geo, d, d + 9, live) });
    const out = [], early = placed(geo, 0, FIRST - 1, live);  // everything before the first panel, folded into one
    if (early.length) out.push({ lo: dec(first), hi: FIRST - 1, label: "Before " + FIRST, people: early, early: true });
    for (const r of rows) out.push({ lo: r.lo, hi: r.hi, label: r.lo + "s", people: r.people });
    // the decades after the last one with anyone placed are not shown
    while (out.length && !out[out.length - 1].people.length) out.pop();
    return out;
  }

  // a panel's dots for one extent: [{x, y, r, n, sides: [grey, blue, orange], lvl}] and the number placed outside the extent
  function project(ext) {
    const k = Math.cos((ext.mid * Math.PI) / 180), wDeg = (ext.lon[1] - ext.lon[0]) * k, hDeg = ext.lat[1] - ext.lat[0];
    const s = W / wDeg;
    return { W, H: Math.round(hDeg * s), x: (lon) => (lon - ext.lon[0]) * k * s, y: (lat) => (ext.lat[1] - lat) * s, s };
  }
  function dots(people, ext, pr) {
    const at = new Map();
    let outside = 0;
    let unplaced = 0;
    for (const q of people) {
      const p = q.p;
      if (!p) { unplaced += q.n || 1; continue; }
      if (p.lon < ext.lon[0] || p.lon > ext.lon[1] || p.lat < ext.lat[0] || p.lat > ext.lat[1]) { outside += q.n || 1; continue; }
      const k = p.lat + "," + p.lon;
      let o = at.get(k);
      if (!o) at.set(k, (o = { x: pr.x(p.lon), y: pr.y(p.lat), n: 0, sides: [0, 0, 0], lvl: p.lvl }));
      const w = q.n || 1; o.n += w; o.sides[q.side === 1 ? 1 : q.side === 2 ? 2 : 0] += w;
    }
    return { list: [...at.values()].sort((a, b) => b.n - a.n), outside, unplaced };
  }
  const radius = (n) => Math.min(16, 1.6 + 1.5 * Math.sqrt(n)); // the same scale on every panel: area follows the number of people

  function pie(o, r, i) {
    const tot = o.n, sides = o.sides;
    const base = 'class="dc-dot" data-lvl="' + (o.lvl < 3 ? 1 : 0) + '"';
    const one = sides.findIndex((v) => v === tot);
    if (one >= 0 || tot === 1) return '<circle ' + base + ' data-s="' + (one >= 0 ? one : 0) + '" cx="' + o.x.toFixed(1) + '" cy="' + o.y.toFixed(1) + '" r="' + r.toFixed(1) + '"/>';
    let a0 = -Math.PI / 2, out = "";
    sides.forEach((v, s) => {
      if (!v) return;
      const a1 = a0 + (v / tot) * Math.PI * 2, big = a1 - a0 > Math.PI ? 1 : 0;
      const x0 = o.x + r * Math.cos(a0), y0 = o.y + r * Math.sin(a0), x1 = o.x + r * Math.cos(a1), y1 = o.y + r * Math.sin(a1);
      out += '<path ' + base + ' data-s="' + s + '" d="M' + o.x.toFixed(1) + " " + o.y.toFixed(1) + "L" + x0.toFixed(1) + " " + y0.toFixed(1) + "A" + r.toFixed(1) + " " + r.toFixed(1) + " 0 " + big + " 1 " + x1.toFixed(1) + " " + y1.toFixed(1) + 'Z"/>';
      a0 = a1;
    });
    return out;
  }

  // the land of one extent as one path in panel units; rings that never touch the box are skipped, near points merged
  function land(ext, pr) {
    if (typeof MAP_WORLD === "undefined") return "";
    const pad = 4, x0 = ext.lon[0] - pad, x1 = ext.lon[1] + pad, y0 = ext.lat[0] - pad, y1 = ext.lat[1] + pad;
    let d = "";
    for (const rings of MAP_WORLD) {
      for (const r of rings) {
        let lo = 1e9, hi = -1e9, la = 1e9, ha = -1e9;
        for (let i = 0; i < r.length; i += 2) { lo = Math.min(lo, r[i]); hi = Math.max(hi, r[i]); la = Math.min(la, r[i + 1]); ha = Math.max(ha, r[i + 1]); }
        if (hi / 10 < x0 || lo / 10 > x1 || ha / 10 < y0 || la / 10 > y1) continue;
        let px = null, py = null, n = 0;
        for (let i = 0; i < r.length; i += 2) {
          const x = pr.x(r[i] / 10), y = pr.y(r[i + 1] / 10);
          if (px !== null && Math.abs(x - px) + Math.abs(y - py) < 0.6 && i < r.length - 2) continue;
          d += (n++ ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1); px = x; py = y;
        }
        d += "Z";
      }
    }
    return d;
  }

  // the state and province borders of Canada and the USA (provinces.js) as one path in panel units
  function borders(ext, pr) {
    if (typeof MAP_PROVINCES === "undefined") return "";
    let d = "";
    for (const r of MAP_PROVINCES) {
      let px = null, py = null, n = 0;
      for (let i = 0; i < r.length; i += 2) {
        const lon = r[i] / 20, lat = r[i + 1] / 20;
        if (lon < ext.lon[0] - 3 || lon > ext.lon[1] + 3 || lat < ext.lat[0] - 3 || lat > ext.lat[1] + 3) { px = null; n = 0; continue; }
        const x = pr.x(lon), y = pr.y(lat);
        if (px !== null && Math.abs(x - px) + Math.abs(y - py) < 0.5) continue;
        d += (n++ ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1); px = x; py = y;
      }
    }
    return d;
  }

  // names of places and areas for the panels that carry them, under the dots: a small dot and name for a city, an italic name for an area
  function labels(ext, pr) {
    return '<g class="dc-marks" font-size="' + ext.fs + '">' + ext.marks.map(([n, lat, lon, city]) => {
      const x = pr.x(lon), y = pr.y(lat);
      return city ? '<circle class="dc-city" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="1.1"/><text x="' + (x + 2.6).toFixed(1) + '" y="' + (y + ext.fs * 0.35).toFixed(1) + '">' + esc(n) + "</text>"
        : '<text class="dc-area" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" text-anchor="middle">' + esc(n) + "</text>";
    }).join("") + "</g>";
  }

  const view = { ext: 0 };
  const plural = (n, one, many) => n.toLocaleString("en-CA") + " " + (n === 1 ? one : many);
  const weight = (list) => list.reduce((a, q) => a + (q.n || 1), 0);

  function show(state) {
    document.title = "Decades - Family tree";
    const geo = state.geo || {}, live = state.geoLive || null, root = document.getElementById("view"), ps = panels(geo, live);
    if (!ps.length) {
      root.innerHTML = '<div class="dc"><h1>The family, decade by decade</h1><p class="note">No birth or death places with a year could be put on a map for the people you can see yet.</p></div>';
      return;
    }
    const ext = EXTENTS[view.ext], pr = project(ext), landD = land(ext, pr), provD = borders(ext, pr);
    const inView = (p) => p.people.some((q) => q.p && q.p.lon >= ext.lon[0] && q.p.lon <= ext.lon[1] && q.p.lat >= ext.lat[0] && q.p.lat <= ext.lat[1]);
    while (ps.length > 1 && !inView(ps[0])) ps.shift();  // a close-up starts at the first panel with anyone in it
    const marked = new Set([0, ext.again ? ps.findIndex((p) => p.lo === 1900) : -1].filter((i) => i >= 0));  // the first panel (and on the close-up the 1900s) carry the place names
    let outside = 0;
    const cells = ps.map((p, i) => {
      const d = dots(p.people, ext, pr);
      outside = Math.max(outside, d.outside);  // the same living people sit outside in every late panel: count them once
      const n = weight(p.people) - d.outside - d.unplaced, un = d.unplaced;
      const svg = '<svg viewBox="0 0 ' + pr.W + " " + pr.H + '" role="img" aria-label="' + esc(p.label + ": " + plural(n, "person", "people") + " on the map") + '" focusable="false">' +
        '<rect class="dc-sea" width="' + pr.W + '" height="' + pr.H + '"/><use href="#dc-land"/><use href="#dc-prov"/>' + (marked.has(i) ? labels(ext, pr) : "") + d.list.map((o) => pie(o, radius(o.n))).join("") + "</svg>";
      return '<a class="dc-cell" href="#viz=migration&amp;d=' + p.lo + '" title="Open the migration map at ' + esc(p.label) + '">' + svg +
        '<span class="dc-cap"><span class="dc-dec">' + esc(p.label) + '</span><span class="dc-n">' + n.toLocaleString("en-CA") + (un ? '<span class="dc-un" title="living, born this decade or earlier, with no birth place to map"> +' + un.toLocaleString("en-CA") + "</span>" : "") + "</span></span></a>";
    });
    const lx = live ? live.lx : 0, unp = live ? live.rows.some((r) => !r.p) : false;
    root.innerHTML = '<div class="dc"><h1>The family, decade by decade</h1>' +
      '<p class="note">One small map for each decade, all drawn the same way, so the spread can be compared. A dot is a place where people lived that decade: where they died or, if they lived on, where they were born. Living people count from the decade they were born, at the province, state or country of their birth and never a town. Bigger dot, more people; the number under each map is how many. Tap a map to open it on the migration map.</p>' +
      '<div class="dc-bar"><div class="dc-seg" role="group" aria-label="Where to look">' + EXTENTS.map((e, i) => '<button type="button" data-e="' + i + '" aria-pressed="' + (i === view.ext) + '">' + e.name + "</button>").join("") + "</div>" +
      '<ul class="dc-legend">' + [1, 2, 0].map((s) => '<li><span class="dc-sw" data-s="' + s + '"></span>' + esc((state.cf || {}).sd ? state.cf.sd[s] : "Side " + s) + "</li>").join("") + '<li><span class="dc-sw faint"></span>faint: only the province, state or country is known</li></ul></div>' +
      '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><path id="dc-land" class="dc-land" d="' + landD + '"/><path id="dc-prov" class="dc-prov" d="' + provD + '"/></defs></svg>' +
      '<div class="dc-grid">' + cells.join("") + "</div>" +
      (outside || lx || unp ? '<p class="note dc-foot">' + (outside ? plural(outside, "person is", "people are") + " counted in a decade but placed outside this view (Australia, say) and left off these maps. " : "") +
        (unp ? 'The small "+" figure under a map is living people alive by then whose birth place the tree does not give, so they are counted but have no dot. ' : "") + (lx ? plural(lx, "living person has", "living people have") + " no birth year and " + (lx === 1 ? "is" : "are") + " left out." : "") + "</p>" : "") + "</div>";
    root.querySelectorAll(".dc-seg [data-e]").forEach((b) => b.addEventListener("click", () => { view.ext = +b.dataset.e; show(state); }));
  }

  return { show, panels, placed, project, dots, EXTENTS };
})();
if (typeof module !== "undefined") module.exports = Decades;
