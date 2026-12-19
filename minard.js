"use strict";
// Minard chart (#viz=minard): how the family crossed from the old country to North America, drawn on a map in the manner of
// Minard's map of Napoleon's march. One band for each family line (the birth-place groups tools/site/minard.py works out at build
// time); a band is as wide as the people who made the move. Both ends sit on real geography: each band starts in the villages the
// people were born in, at their true latitude and longitude on a map of Europe, is bundled into one stretch across the Atlantic
// (the ocean is cut short: the two maps share one scale and one latitude, only the water between them is shortened), passes the
// ports their own records name, and ends in the towns where each first turns up in North America, again at true positions over
// Canada and the United States. Under the map, a zoom for the densest stretch at each end (the dashed boxes), and, on the same
// width, a strip with the years: each band's people by the decade of their first North American record.
// The data are the reader's own (index.m, merged by Minard.add from app.js): a share link only ever draws its own people and a
// living person is never in it. Land and borders: world.js and provinces.js, drawn offline (no names in them).
const Minard = (function () {
  const REGIONS = ["Prairie provinces", "Ontario", "Rest of Canada", "United States"], SHORT = ["Prairies", "Ontario", "Canada", "USA"];
  const REGION_AT = [[52.6, -108.5], [47.5, -80], [50.5, -72], [39.5, -98]];  // where a person with no known town in a region is marked
  const PAD_X = 6, PAD_T = 26, PAD_B = 24;
  const HUES = [212, 24, 150, 336, 48, 268, 188, 6, 96, 300];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const plural = (n, one, many) => n.toLocaleString("en-CA") + " " + (n === 1 ? one : many);
  const dec = (y) => Math.floor(y / 10) * 10;
  const f1 = (v) => v.toFixed(1);

  // merge one index's `m` into S.minard: {page id: {band, o: place, port: place | null, reg, y, w: place}}
  // merge one index's `m` into S.minard: {page id: {band, o: place, port: place | null, reg, y, w: place}}
  function add(S, m) {
    const rows = (S.minard = S.minard || {});
    const ps = (m.s || []).map((a) => ({ lat: a[0], lon: a[1], lvl: a[2], label: a[3] }));
    for (const [id, r] of Object.entries(m.p || {})) {
      rows[id] = { band: m.b[r[0]], o: ps[r[1]], port: r[2] >= 0 ? ps[r[2]] : null, reg: r[3], y: r[4], w: r[5] >= 0 ? ps[r[5]] : null };
    }
  }

  const town = (label) => String(label || "").split(",")[0];
  const km = (a, b) => Math.hypot((a.lon - b.lon) * 111 * Math.cos((a.lat + b.lat) / 2 * Math.PI / 180), (a.lat - b.lat) * 111);
  const LAND = 25;  // towns within LAND km of a bigger one in the same region are one landing

  // the bands and what is drawn from the rows: villages near each other become one origin; bands run north to south by where they begin
  function model(rows) {
    const ids = Object.keys(rows), by = new Map();
    for (const id of ids) {
      const r = rows[id];
      if (!by.has(r.band)) by.set(r.band, []);
      by.get(r.band).push(id);
    }
    // origins: places within 0.7 degrees of a bigger one fold into it
    const count = new Map();
    for (const id of ids) { const o = rows[id].o, k = o.lat + "," + o.lon; count.set(k, (count.get(k) || 0) + 1); }
    const places = [...new Map(ids.map((id) => [rows[id].o.lat + "," + rows[id].o.lon, rows[id].o])).entries()].sort((a, b) => count.get(b[0]) - count.get(a[0]) || (a[0] < b[0] ? -1 : 1));
    const heads = [], head = new Map();
    for (const [k, o] of places) {
      let h = heads.find((x) => Math.abs(x.lat - o.lat) < 0.7 && Math.abs(x.lon - o.lon) < 0.9);
      if (!h) heads.push((h = { lat: o.lat, lon: o.lon, label: o.label, n: 0, id: heads.length }));
      head.set(k, h);
    }
    const bands = [...by.entries()].map(([name, list]) => {
      const lat = list.reduce((a, id) => a + rows[id].o.lat, 0) / list.length;
      const years = list.map((id) => rows[id].y).filter(Boolean).sort((a, b) => a - b);
      return { name, ids: list, n: list.length, lat, years, med: years.length ? years[years.length >> 1] : 0, other: /^Other/.test(name) };
    }).sort((a, b) => (a.other - b.other) || b.lat - a.lat || b.n - a.n || (a.name < b.name ? -1 : 1));
    bands.forEach((b, i) => { b.i = i; b.hue = HUES[i % HUES.length]; });
    // landings: where each person first turns up in North America, towns within 25 km folded into the biggest of them
    const lc = new Map();
    for (const id of ids) { const r = rows[id]; if (r.w && r.w.lvl >= 2) { const k = r.reg + "," + r.w.lat + "," + r.w.lon; lc.set(k, (lc.get(k) || 0) + 1); } }
    const lands = [], lhead = new Map();
    for (const [k, c] of [...lc.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
      const [reg, lat, lon] = k.split(",").map(Number), p = { lat, lon };
      let h = lands.find((x) => x.reg === reg && km(x, p) < LAND);
      if (!h) {
        const r = ids.map((id) => rows[id]).find((q) => q.reg === reg && q.w && q.w.lat === lat && q.w.lon === lon);
        lands.push((h = { lat, lon, reg, label: r.w.label, n: 0, id: lands.length }));
      }
      lhead.set(k, h);
    }
    for (const id of ids) { const r = rows[id]; r.land = r.w && r.w.lvl >= 2 ? lhead.get(r.reg + "," + r.w.lat + "," + r.w.lon) : null; if (r.land) r.land.n++; }
    const bi = new Map(bands.map((b) => [b.name, b.i]));
    for (const id of ids) { const r = rows[id]; r.bi = bi.get(r.band); r.head = head.get(r.o.lat + "," + r.o.lon); r.head.n++; }
    // the finer places for the zoom panels: every distinct place with its people by band
    const fine = (get) => {
      const m = new Map();
      for (const id of ids) {
        const r = rows[id], p = get(r);
        if (!p) continue;
        const k = p.lat + "," + p.lon;
        let f = m.get(k);
        if (!f) m.set(k, (f = { lat: p.lat, lon: p.lon, label: p.label, n: 0, by: new Map() }));
        f.n++; f.by.set(r.bi, (f.by.get(r.bi) || 0) + 1);
      }
      return [...m.values()].sort((a, b) => b.n - a.n || (a.label < b.label ? -1 : 1));
    };
    return { rows, bands, heads, lands, n: ids.length, fineO: fine((r) => r.o), fineL: fine((r) => (r.w && r.w.lvl >= 2 ? r.w : null)) };
  }

  // the decade strip: per band the people by decade of their first North American record
  function strip(md) {
    let lo = 9999, hi = 0;
    for (const b of md.bands) for (const y of b.years) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
    if (!hi) return null;
    lo = dec(lo); hi = dec(hi) + 10;
    const rows = md.bands.map((b) => {
      const c = new Map();
      for (const y of b.years) c.set(dec(y), (c.get(dec(y)) || 0) + 1);
      let peak = 0, pk = 0;
      for (const [d, n] of c) if (n > peak || (n === peak && d < pk)) { peak = n; pk = d; }
      return { band: b, c, peak, pk, undated: b.n - b.years.length };
    });
    return { lo, hi, rows };
  }


  // the map's frame for a chart W wide: the two continents' longitudes, one shared latitude range, one scale (px per degree of
  // latitude; a degree of longitude is that times the cosine of the middle latitude), and the water between them
  function frame(md, W, Hmax) {
    const eu = md.heads.map((h) => ({ lat: h.lat, lon: h.lon })), na = md.lands.map((h) => ({ lat: h.lat, lon: h.lon }));
    const seen = new Set();
    for (const id of Object.keys(md.rows)) {
      const r = md.rows[id];
      if (r.port && !seen.has(r.port.lat + "," + r.port.lon)) { seen.add(r.port.lat + "," + r.port.lon); na.push({ lat: r.port.lat, lon: r.port.lon }); }
      if (!r.land) { r.fb = REGION_AT[r.reg]; if (!seen.has("r" + r.reg)) { seen.add("r" + r.reg); na.push({ lat: r.fb[0], lon: r.fb[1] }); } }
    }
    if (!na.length) na.push({ lat: 50, lon: -105 });
    const ext = (pts, key, pad, min) => {
      let lo = Math.min(...pts.map((p) => p[key])) - pad, hi = Math.max(...pts.map((p) => p[key])) + pad;
      if (hi - lo < min) { const m = (lo + hi) / 2; lo = m - min / 2; hi = m + min / 2; }
      return [lo, hi];
    };
    const nl = ext(na, "lon", 4, 24), el = ext(eu, "lon", 3.5, 20), la = ext(na.concat(eu), "lat", 2.8, 14);
    let lat0 = la[0], lat1 = Math.min(76, la[1]);
    const dLat = lat1 - lat0;
    const cos = Math.cos(((lat0 + lat1) / 2) * Math.PI / 180), small = W < 820;
    const gapMin = small ? 120 : 170, innerH = Hmax - PAD_T - PAD_B;
    const sW = (W - 2 * PAD_X - gapMin) / ((nl[1] - nl[0] + el[1] - el[0]) * cos), sH = innerH / (lat1 - lat0);
    const s = Math.min(sW, sH), xs = s * cos;
    // the height: what the latitudes need, at least 440; more land to the south and north when the data are flat
    const Hmin = Math.min(Hmax, 440);
    let H = Math.max(Hmin, (lat1 - lat0) * s + PAD_T + PAD_B);
    const extra = (H - PAD_T - PAD_B) / s - (lat1 - lat0);
    if (extra > 0) { lat0 -= extra * 0.45; lat1 += extra * 0.55; }
    H = Math.round(H);
    const naW = (nl[1] - nl[0]) * xs, euW = (el[1] - el[0]) * xs, euX = W - PAD_X - euW;
    const gapX0 = PAD_X + naW, gapX1 = euX;
    const x = (lon) => (lon < -35 ? PAD_X + (lon - nl[0]) * xs : euX + (lon - el[0]) * xs);
    const y = (lat) => PAD_T + (lat1 - lat) * s;
    return { W, H, s, xs, dLat, na: nl, eu: el, lat0, lat1, naX: [PAD_X, gapX0], euX: [euX, W - PAD_X], gapX: [gapX0, gapX1], cx: (gapX0 + gapX1) / 2, x, y };
  }

  // the geometry: nodes {x, y, h} and links {a, b, w, band} in pixels for a map W wide; every origin, port and landing sits at its own
  // longitude and latitude (nudged up or down only as far as needed to keep neighbours from lying on one another)
  function layout(md, W, Hmax) {
    const fr = frame(md, W, Hmax || Math.round(Math.min(640, Math.max(440, W * 0.52)))), H = fr.H, X = fr.x, Y = fr.y;
    const N = Math.max(1, md.n), nb = md.bands.length, gapB = 16;
    const k = Math.min(3, Math.max(0.8, ((H - PAD_T - PAD_B) * 0.84 - gapB * (nb - 1)) / N));
    const nodes = {}, links = [], byKey = {};
    const node = (key, x, y, kind, extra) => (nodes[key] = nodes[key] || Object.assign({ key, x, y, gy: y, kind, inn: [], out: [], h: 0 }, extra || {}));
    const link = (a, b, n, band) => {
      const f = a.key + ">" + b.key + ">" + band, l = byKey[f];
      if (l) { l.n++; return; }
      const nl = { a, b, n: 1, band };
      byKey[f] = nl; links.push(nl); a.out.push(nl); b.inn.push(nl);
    };
    // the Atlantic stretch: one flat band per line, stacked north to south, centred on where the flows begin and end
    let sum = 0;
    for (const id of Object.keys(md.rows)) { const r = md.rows[id]; sum += Y(r.head.lat) + Y(r.land ? r.land.lat : REGION_AT[r.reg][0]); }
    const total = md.n * k + gapB * (nb - 1), tw = Math.min(90, Math.max(50, (fr.gapX[1] - fr.gapX[0]) * 0.45));
    let ty = Math.max(PAD_T + 12, Math.min(H - PAD_B - total, sum / (2 * N) - total / 2));
    for (const b of md.bands) {
      const t = node("T" + b.i, fr.cx, ty + b.n * k / 2, "trunk", { band: b, w: tw });
      t.h = b.n * k; ty += b.n * k + gapB;
    }
    const ports = new Map(), dests = new Map();
    for (const id of Object.keys(md.rows)) {
      const r = md.rows[id];
      const o = node("O" + r.head.id, X(r.head.lon), Y(r.head.lat), "origin", { head: r.head });
      const t = nodes["T" + r.bi];
      link(o, t, 1, r.bi);
      let from = t;
      if (r.port) {
        const key = r.port.lat + "," + r.port.lon;
        if (!ports.has(key)) ports.set(key, node("P" + ports.size, X(r.port.lon), Y(r.port.lat), "port", { place: r.port }));
        const p = ports.get(key);
        link(t, p, 1, r.bi); from = p;
      }
      const tn = r.land, dk = tn ? "L" + tn.id : "R" + r.reg;
      if (!dests.has(dk)) dests.set(dk, node(dk, X(tn ? tn.lon : REGION_AT[r.reg][1]), Y(tn ? tn.lat : REGION_AT[r.reg][0]), "dest", { reg: r.reg, town: tn }));
      link(from, dests.get(dk), 1, r.bi);
    }
    const free = Object.values(nodes).filter((n) => n.kind !== "trunk");
    for (const n of free) n.h = Math.max(1.5, Math.max(n.inn.reduce((a, l) => a + l.n, 0), n.out.reduce((a, l) => a + l.n, 0)) * k);
    // neighbours that would overlap are pushed apart in latitude only, as little as it takes
    const clamp = (n) => { n.y = Math.max(PAD_T + n.h / 2, Math.min(H - PAD_B - n.h / 2, n.y)); };
    free.forEach(clamp);
    for (let it = 0; it < 120; it++) {
      let moved = false;
      for (let i = 0; i < free.length; i++) {
        for (let j = i + 1; j < free.length; j++) {
          const a = free[i], b = free[j];
          if (Math.abs(a.x - b.x) > 30) continue;
          const need = (a.h + b.h) / 2 + 3 - Math.abs(a.y - b.y);
          if (need > 0.4) { const d = a.y <= b.y ? 1 : -1; a.y -= d * need / 2; b.y += d * need / 2; moved = true; }
        }
      }
      free.forEach(clamp);
      if (!moved) break;
    }
    // the slots on each node: ribbons that leave upwards sit above those that go downwards
    for (const n of Object.values(nodes)) {
      let y = n.y - n.h / 2;
      for (const l of n.inn.sort((p, q) => p.a.y - q.a.y || p.band - q.band)) { l.y1 = y; y += l.n * k; }
      y = n.y - n.h / 2;
      for (const l of n.out.sort((p, q) => p.b.y - q.b.y || p.band - q.band)) { l.y0 = y; y += l.n * k; }
    }
    for (const l of links) l.w = l.n * k;
    return { nodes, links, k, W, H, fr };
  }

  // a ribbon runs leftwards from node a to node b; a trunk is a flat stretch, so it is entered at its right edge and left at its left
  function ribbon(l) {
    const sx = l.a.kind === "trunk" ? l.a.x - l.a.w / 2 : l.a.x, tx = l.b.kind === "trunk" ? l.b.x + l.b.w / 2 : l.b.x;
    const m = (sx + tx) / 2, w = l.w, y0 = l.y0, y1 = l.y1, f = f1;
    return "M" + f(sx) + "," + f(y0) + "C" + f(m) + "," + f(y0) + " " + f(m) + "," + f(y1) + " " + f(tx) + "," + f(y1) + "L" + f(tx) + "," + f(y1 + w) +
      "C" + f(m) + "," + f(y1 + w) + " " + f(m) + "," + f(y0 + w) + " " + f(sx) + "," + f(y0 + w) + "Z";
  }

  // the land of one window as one path: the country outlines of world.js that touch the box, each point mapped by fx, fy
  function landD(box, fx, fy) {
    if (typeof MAP_WORLD === "undefined") return "";
    const cl = (v, a, b) => Math.max(a, Math.min(b, v));
    let d = "";
    for (const rings of MAP_WORLD) {
      for (const r of rings) {
        let lo = 1e9, hi = -1e9, la = 1e9, ha = -1e9;
        for (let i = 0; i < r.length; i += 2) { lo = Math.min(lo, r[i]); hi = Math.max(hi, r[i]); la = Math.min(la, r[i + 1]); ha = Math.max(ha, r[i + 1]); }
        if (hi / 10 < box.lon[0] || lo / 10 > box.lon[1] || ha / 10 < box.lat[0] || la / 10 > box.lat[1]) continue;
        let px = null, py = null, n = 0;
        for (let i = 0; i < r.length; i += 2) {
          const x = fx(cl(r[i] / 10, box.lon[0] - 5, box.lon[1] + 5)), y = fy(cl(r[i + 1] / 10, box.lat[0] - 5, box.lat[1] + 5));
          if (px !== null && Math.abs(x - px) + Math.abs(y - py) < 0.8 && i < r.length - 2) continue;
          d += (n++ ? "L" : "M") + f1(x) + " " + f1(y); px = x; py = y;
        }
        d += "Z";
      }
    }
    return d;
  }

  // the state and province borders of Canada and the United States (provinces.js) inside a window
  function borderD(box, fx, fy) {
    if (typeof MAP_PROVINCES === "undefined") return "";
    let d = "";
    for (const r of MAP_PROVINCES) {
      let px = null, py = null, n = 0;
      for (let i = 0; i < r.length; i += 2) {
        const lon = r[i] / 20, lat = r[i + 1] / 20;
        if (lon < box.lon[0] - 2 || lon > box.lon[1] + 2 || lat < box.lat[0] - 2 || lat > box.lat[1] + 2) { px = null; n = 0; continue; }
        const x = fx(lon), y = fy(lat);
        if (px !== null && Math.abs(x - px) + Math.abs(y - py) < 0.6) continue;
        d += (n++ ? "L" : "M") + f1(x) + " " + f1(y); px = x; py = y;
      }
    }
    return d;
  }

  // the densest window at one end, to be shown larger: {box, pts} or null when the end is too thin for a zoom to add anything
  function densest(pts, lonSpan, latSpan) {
    if (pts.length < 6) return null;
    const total = pts.reduce((a, p) => a + p.n, 0), wLon = lonSpan / 3.4, wLat = latSpan / 2.6;
    let best = null;
    for (const p of pts) {
      for (const fx of [0.15, 0.5, 0.85]) {
        for (const fy of [0.15, 0.5, 0.85]) {
          const lo = p.lon - wLon * fx, top = p.lat + wLat * fy;
          let sc = 0, c = 0, b0 = 1e9, b1 = -1e9, c0 = 1e9, c1 = -1e9;
          for (const q of pts) {
            if (q.lon < lo || q.lon > lo + wLon || q.lat > top || q.lat < top - wLat) continue;
            sc += q.n; c++; b0 = Math.min(b0, q.lon); b1 = Math.max(b1, q.lon); c0 = Math.min(c0, q.lat); c1 = Math.max(c1, q.lat);
          }
          if (!best || sc > best.sc || (sc === best.sc && c > best.c)) best = { sc, c, lon: (b0 + b1) / 2, lat: (c0 + c1) / 2 };
        }
      }
    }
    if (!best || best.sc < total * 0.3 || best.c < 4) return null;
    return { lon: best.lon, lat: best.lat, wLon, wLat };
  }

  const view = { sel: null };
  let live = null;
  function stop() {
    if (!live) return;
    window.removeEventListener("resize", live.onResize); clearTimeout(live.t);
    live = null;
  }
  if (typeof window !== "undefined") window.addEventListener("hashchange", () => { if (location.hash !== "#viz=minard") stop(); });



  const col = (hue, dark, a) => "hsla(" + hue + "," + (dark ? 52 : 46) + "%," + (dark ? 64 : 42) + "%," + (a == null ? 1 : a) + ")";

  // a pie of the bands at one place, centred on x, y with radius r
  function pie(x, y, r, parts, total, fill, cls) {
    if (parts.length === 1) return '<circle class="' + cls + '" data-b="' + parts[0][0] + '" cx="' + f1(x) + '" cy="' + f1(y) + '" r="' + f1(r) + '" fill="' + fill(parts[0][0]) + '"/>';
    let a0 = -Math.PI / 2, out = "";
    for (const [b, n] of parts) {
      const a1 = a0 + (n / total) * Math.PI * 2, big = a1 - a0 > Math.PI ? 1 : 0;
      out += '<path class="' + cls + '" data-b="' + b + '" fill="' + fill(b) + '" d="M' + f1(x) + " " + f1(y) + "L" + f1(x + r * Math.cos(a0)) + " " + f1(y + r * Math.sin(a0)) +
        "A" + f1(r) + " " + f1(r) + " 0 " + big + " 1 " + f1(x + r * Math.cos(a1)) + " " + f1(y + r * Math.sin(a1)) + 'Z"/>';
      a0 = a1;
    }
    return out;
  }

  // collision-free text: a text goes in the first of its positions that lies inside the picture and on no text placed before it
  function labeller(W, H) {
    const placed = [];
    const rect = (x, y, s, anchor, size, bold) => {
      const w = s.length * size * (bold ? 0.64 : 0.58) + 4, bx = anchor === "end" ? x - w : anchor === "middle" ? x - w / 2 : x;
      return [bx, y - size, w, size + 3];
    };
    const hit = (r) => r[0] < 1 || r[0] + r[2] > W - 1 || r[1] < 1 || r[1] + r[3] > H - 1 || placed.some((p) => r[0] < p[0] + p[2] && r[0] + r[2] > p[0] && r[1] < p[1] + p[3] && r[1] + r[3] > p[1]);
    return {
      // spots: [[x, y, anchor], ...]; returns the svg or "" when no spot is free
      put(spots, s, cls, size, bold, extra) {
        for (const [x, y, anchor] of spots) {
          const r = rect(x, y, s, anchor, size, bold);
          if (hit(r)) continue;
          placed.push(r);
          return '<text class="' + cls + '" x="' + f1(x) + '" y="' + f1(y) + '" text-anchor="' + anchor + '"' + (extra || "") + ">" + esc(s) + "</text>";
        }
        return "";
      },
    };
  }

  function show(state) {
    stop();
    document.title = "Minard chart - Family tree";
    const root = document.getElementById("view"), rows = state.minard || {};
    if (!Object.keys(rows).length) {
      root.innerHTML = '<div class="mn"><h1>How the family crossed</h1><p class="note">No one you can see was born in Europe and is on record in North America yet.</p></div>';
      return;
    }
    const md = model(rows), st = strip(md);
    root.innerHTML = '<div class="mn"><h1>How the family crossed</h1>' +
      '<p class="note">A map of the crossings. Each band is a family line, as wide as the people who made the move: it starts where they were born in Europe, bundles across the Atlantic (cut short here: the two maps share one scale, only the water between them is shortened), passes the ports their records name, and ends in the town where each first turns up in North America. The dashed boxes are shown larger below. Tap a band to see its people.</p>' +
      '<div class="mn-box"><div class="mn-scroll" id="mn-scroll"><div id="mn-map"></div></div><div class="mn-ins" id="mn-ins"></div><div class="mn-cap" id="mn-cap"></div><div id="mn-strip"></div></div><div class="mn-info" id="mn-info" aria-live="polite"></div></div>';
    const $ = (id) => document.getElementById(id);
    live = { t: 0, onResize: null };
    const dark = () => { const t = document.documentElement.getAttribute("data-theme"); return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches; };

    // a zoom panel for the densest stretch of one end: the land at about three times the scale, a pie of the bands at each place
    function zoom(side, fr, availW, sel, C, dk) {
      const pts = side === "na" ? md.fineL : md.fineO;
      const win = densest(pts, side === "na" ? fr.na[1] - fr.na[0] : fr.eu[1] - fr.eu[0], fr.dLat);
      if (!win) return null;
      const PW = availW >= 1000 ? Math.floor((availW - 8) / 2) : availW, cos = Math.cos(win.lat * Math.PI / 180);
      const xs = PW / win.wLon, s = xs / cos;
      let wLat = win.wLat;
      if (wLat * s > 430) wLat = 430 / s;
      const box = { lon: [win.lon - win.wLon / 2, win.lon + win.wLon / 2], lat: [win.lat - wLat / 2, win.lat + wLat / 2] }, PH = Math.round(wLat * s);
      const fx = (lon) => (lon - box.lon[0]) * xs, fy = (lat) => (box.lat[1] - lat) * s;
      const inside = pts.filter((p) => p.lon >= box.lon[0] && p.lon <= box.lon[1] && p.lat >= box.lat[0] && p.lat <= box.lat[1]);
      const people = inside.reduce((a, p) => a + p.n, 0);
      let sv = '<svg class="mn-zoom" viewBox="0 0 ' + PW + " " + PH + '" width="' + PW + '" height="' + PH + '" role="img" aria-label="Zoom on the busiest stretch">';
      sv += '<path class="mn-land" d="' + landD(box, fx, fy) + '"/>';
      if (side === "na") sv += '<path class="mn-prov" d="' + borderD(box, fx, fy) + '"/>';
      const lab = labeller(PW, PH);
      let labels = "", marks = "";
      const fill = (b) => C(b, sel == null || md.bands[b].name === sel ? 0.9 : 0.22);
      for (const p of inside) {
        const parts = [...p.by.entries()].sort((a, b) => a[0] - b[0]);
        const x = fx(p.lon), y = fy(p.lat), r = Math.min(24, 4.5 + 2.6 * Math.sqrt(p.n));
        marks += pie(x, y, r, parts, p.n, fill, "mn-pie");
        p.px = x; p.py = y; p.pr = r;
      }
      for (const p of inside.slice().sort((a, b) => b.n - a.n)) {
        const s2 = town(p.label) + " " + p.n;
        labels += lab.put([[p.px + p.pr + 3, p.py + 4, "start"], [p.px - p.pr - 3, p.py + 4, "end"], [p.px, p.py - p.pr - 3, "middle"], [p.px, p.py + p.pr + 12, "middle"]], s2, "mn-place", 11, true);
      }
      sv += marks + labels + "</svg>";
      const top = inside.slice().sort((a, b) => b.n - a.n)[0];
      return { box, svg: sv, title: "Zoom: around " + town(top.label) + ", " + plural(people, "person", "people") };
    }

    function paint() {
      const sc = $("mn-scroll"), availW = Math.max(300, sc.clientWidth || 600), W = Math.max(availW, 760);
      const lay = layout(md, W), fr = lay.fr, H = lay.H, dk = dark(), C = (b, a) => col(md.bands[b].hue, dk, a);
      const X = fr.x, Y = fr.y, sel = view.sel;
      let svg = '<svg class="mn-map" viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="Map of the crossings from Europe to North America, one band for each family line">';
      // land: each continent in its own window, fading out towards the cut Atlantic
      const nb = { lon: [fr.na[0], fr.na[1]], lat: [fr.lat0, fr.lat1] }, eb = { lon: [fr.eu[0], fr.eu[1]], lat: [fr.lat0, fr.lat1] };
      const fade = 28, fa = (id, x0, x1, left) => '<linearGradient id="mn-g' + id + '" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#fff"' + (left ? ' stop-opacity="0"' : "") + '/><stop offset="' + (left ? (fade / (x1 - x0)).toFixed(3) : (1 - fade / (x1 - x0)).toFixed(3)) + '" stop-color="#fff"/>' + (left ? "" : '<stop offset="1" stop-color="#fff" stop-opacity="0"/>') + "</linearGradient>";
      svg += "<defs>" + fa("n", fr.naX[0], fr.naX[1], false) + fa("e", fr.euX[0], fr.euX[1], true) +
        '<mask id="mn-mn" maskUnits="userSpaceOnUse" x="' + f1(fr.naX[0]) + '" y="0" width="' + f1(fr.naX[1] - fr.naX[0]) + '" height="' + H + '"><rect x="' + f1(fr.naX[0]) + '" y="0" width="' + f1(fr.naX[1] - fr.naX[0]) + '" height="' + H + '" fill="url(#mn-gn)"/></mask>' +
        '<mask id="mn-me" maskUnits="userSpaceOnUse" x="' + f1(fr.euX[0]) + '" y="0" width="' + f1(fr.euX[1] - fr.euX[0]) + '" height="' + H + '"><rect x="' + f1(fr.euX[0]) + '" y="0" width="' + f1(fr.euX[1] - fr.euX[0]) + '" height="' + H + '" fill="url(#mn-ge)"/></mask>' +
        '<clipPath id="mn-cn"><rect x="' + f1(fr.naX[0]) + '" y="0" width="' + f1(fr.naX[1] - fr.naX[0]) + '" height="' + H + '"/></clipPath>' +
        '<clipPath id="mn-ce"><rect x="' + f1(fr.euX[0]) + '" y="0" width="' + f1(fr.euX[1] - fr.euX[0]) + '" height="' + H + '"/></clipPath></defs>';
      svg += '<g mask="url(#mn-mn)"><g clip-path="url(#mn-cn)"><path class="mn-land" d="' + landD(nb, X, Y) + '"/><path class="mn-prov" d="' + borderD(nb, X, Y) + '"/></g></g>';
      svg += '<g mask="url(#mn-me)"><g clip-path="url(#mn-ce)"><path class="mn-land" d="' + landD(eb, X, Y) + '"/></g></g>';
      svg += '<text class="mn-cont" x="' + (fr.naX[0] + 6) + '" y="15">NORTH AMERICA</text><text class="mn-cont" x="' + (fr.euX[1] - 6) + '" y="15" text-anchor="end">EUROPE</text>';
      svg += '<text class="mn-sea" x="' + f1(fr.cx) + '" y="' + (H - 7) + '" text-anchor="middle">Atlantic Ocean (shortened)</text>';
      // the zoom windows
      const zooms = [zoom("na", fr, availW, sel, C, dk), zoom("eu", fr, availW, sel, C, dk)].filter(Boolean);
      for (const z of zooms) {
        const x0 = X(z.box.lon[0]), x1 = X(z.box.lon[1]), y0 = Y(z.box.lat[1]), y1 = Y(z.box.lat[0]);
        svg += '<rect class="mn-win" x="' + f1(x0) + '" y="' + f1(y0) + '" width="' + f1(x1 - x0) + '" height="' + f1(y1 - y0) + '" rx="3"/>';
      }
      // ribbons, the bigger first so small ones stay in sight
      const order = lay.links.slice().sort((a, b) => b.w - a.w);
      svg += '<g class="mn-ribbons">';
      for (const l of order) {
        const on = sel == null || md.bands[l.band].name === sel;
        svg += '<path class="mn-r" data-b="' + l.band + '" d="' + ribbon(l) + '" fill="' + C(l.band, on ? 0.78 : 0.18) + '" stroke="' + C(l.band, on ? 0.78 : 0.18) + '" stroke-width="0.5"/>';
      }
      for (const b of md.bands) {  // the stretch across the Atlantic: a flat band as wide as the people in it
        const t = lay.nodes["T" + b.i], on = sel == null || b.name === sel;
        svg += '<rect class="mn-r" data-b="' + b.i + '" x="' + f1(t.x - t.w / 2) + '" y="' + f1(t.y - t.h / 2) + '" width="' + f1(t.w) + '" height="' + f1(t.h) + '" fill="' + C(b.i, on ? 0.78 : 0.18) + '"/>';
      }
      svg += "</g>";
      // the true places: a dot where each is, with a thin line to its band end when the end had to be nudged
      let dots = "";
      for (const n of Object.values(lay.nodes)) {
        if (n.kind === "trunk" || (n.kind === "dest" && !n.town)) continue;
        if (Math.abs(n.y - n.gy) > 3) dots += '<line class="mn-lead" x1="' + f1(n.x) + '" y1="' + f1(n.y) + '" x2="' + f1(n.x) + '" y2="' + f1(n.gy) + '"/>';
        dots += '<circle class="mn-dot' + (n.kind === "port" ? " mn-portdot" : "") + '" cx="' + f1(n.x) + '" cy="' + f1(n.gy) + '" r="' + (n.kind === "port" ? 3 : 2.4) + '"/>';
      }
      svg += dots;
      // labels, most important first: the bands on their stretch, the landings, the origins, the ports
      const lab = labeller(W, H), cnt = (n) => Math.round(n.h / lay.k);
      for (const b of md.bands) {
        const t = lay.nodes["T" + b.i];
        svg += lab.put([[t.x - t.w / 2, t.y - t.h / 2 - 5, "start"], [t.x + t.w / 2, t.y - t.h / 2 - 5, "end"]], b.name + "  " + b.n.toLocaleString("en-CA") + (b.i === 0 ? " people" : ""), "mn-band", 12.5, true,
          ' fill="' + C(b.i, 1) + '" data-b="' + b.i + '"');
      }
      const all = Object.values(lay.nodes), by = (kind) => all.filter((n) => n.kind === kind).sort((a, b) => b.h - a.h);
      let shown = 0;
      const inZoom = (n) => {
        const p = n.kind === "dest" ? n.town : n.head;
        return !!p && zooms.some((z) => p.lon >= z.box.lon[0] && p.lon <= z.box.lon[1] && p.lat >= z.box.lat[0] && p.lat <= z.box.lat[1]);
      };
      for (const n of by("dest")) {
        if (inZoom(n) && cnt(n) < 6) continue;
        const s = (n.town ? town(n.town.label) : "Elsewhere in " + SHORT[n.reg]) + " " + cnt(n).toLocaleString("en-CA");
        const hh = n.h / 2 + 3;
        const t = lab.put([[n.x - 7, n.y + 4, "end"], [n.x - 4, n.y - hh - 1, "end"], [n.x + 8, n.y + 4, "start"], [n.x + 6, n.y + hh + 11, "start"], [n.x - 4, n.y + hh + 11, "end"]], s, "mn-place", 11.5, true);
        shown += t ? 1 : 0; svg += t;
      }
      shown = 0;
      for (const n of by("origin")) {
        if (shown >= 22) break;
        if (inZoom(n) && cnt(n) < 6) continue;
        const s = town(n.head.label) + " " + cnt(n), hh = n.h / 2 + 3;
        const t = lab.put([[n.x + 8, n.y + 4, "start"], [n.x + 6, n.y - hh - 1, "start"], [n.x + 6, n.y + hh + 11, "start"], [n.x - 7, n.y + 4, "end"]], s, "mn-origin", 11, false);
        shown += t ? 1 : 0; svg += t;
      }
      for (const n of by("port")) {
        const s = town(n.place.label) + " " + cnt(n);
        svg += lab.put([[n.x + 7, n.y + 3, "start"], [n.x + 7, n.y - n.h / 2 - 3, "start"], [n.x - 7, n.y + 3, "end"]], s, "mn-port", 10.5, false);
      }
      svg += "</svg>";
      // the strip of years
      let sv = "";
      if (st) {
        const SW = Math.max(300, availW), narrow = SW < 600, L = narrow ? 8 : Math.min(150, SW * 0.2), rowH = narrow ? 50 : 34, top = 6, SH = top + rowH * st.rows.length + 22;
        const xs = (y) => L + ((y - st.lo) / (st.hi - st.lo)) * (SW - L - 8);
        sv = '<svg class="mn-strip" viewBox="0 0 ' + SW + " " + SH + '" width="' + SW + '" height="' + SH + '" role="img" aria-label="When each band crossed, by decade">';
        for (let y = Math.ceil(st.lo / 20) * 20; y <= st.hi; y += 20) {
          sv += '<line class="mn-grid" x1="' + xs(y).toFixed(1) + '" x2="' + xs(y).toFixed(1) + '" y1="' + top + '" y2="' + (SH - 18) + '"/>' +
            '<text class="mn-tick" x="' + Math.max(14, xs(y)).toFixed(1) + '" y="' + (SH - 4) + '" text-anchor="middle">' + y + "</text>";
        }
        st.rows.forEach((r, i) => {
          const y0 = top + i * rowH, base = y0 + rowH - 4, hmax = rowH - (narrow ? 26 : 12), b = r.band;
          const on = sel == null || b.name === sel;
          sv += '<g class="mn-row" data-b="' + b.i + '"><rect x="0" y="' + y0 + '" width="' + SW + '" height="' + rowH + '" fill="transparent"/>';
          sv += '<line class="mn-base" x1="' + L + '" x2="' + (SW - 8) + '" y1="' + base + '" y2="' + base + '"/>';
          for (const [d, n] of r.c) {
            const h = Math.max(1.5, (n / r.peak) * hmax), bw = Math.max(1, xs(d + 10) - xs(d) - 1);
            sv += '<rect x="' + xs(d).toFixed(1) + '" y="' + (base - h).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="' + C(b.i, on ? 0.85 : 0.2) + '"/>';
          }
          if (r.peak) sv += '<text class="mn-num" x="' + (xs(r.pk) + (xs(r.pk + 10) - xs(r.pk)) / 2).toFixed(1) + '" y="' + (base - Math.max(1.5, hmax) - 1).toFixed(1) + '" text-anchor="middle">' + r.peak + "</text>";
          sv += '<text class="mn-band" x="2" y="' + (narrow ? y0 + 11 : base - 3) + '" fill="' + C(b.i, 1) + '">' + esc(b.name) + "</text></g>";
        });
        sv += "</svg>";
      }
      $("mn-map").innerHTML = svg;
      $("mn-ins").innerHTML = zooms.map((z) => '<figure class="mn-fig"><figcaption>' + esc(z.title) + "</figcaption>" + z.svg + "</figure>").join("");
      $("mn-cap").innerHTML = (W > availW + 4 ? "Swipe the map sideways to follow the bands to Europe. " : "") + "When each band crossed: people by decade of their first North American record; each band's bars are on its own scale, its busiest decade numbered." +
        (st && st.rows.some((r) => r.undated) ? " People with no dated record are on the map but not here." : "");
      $("mn-strip").innerHTML = sv;
      root.querySelectorAll("[data-b]").forEach((e) => e.addEventListener("click", () => pick(md.bands[+e.dataset.b].name)));
    }

    function pick(name) {
      view.sel = view.sel === name ? null : name;
      paint(); list();
      if (view.sel) $("mn-info").scrollIntoView({ block: "nearest", behavior: "smooth" });
    }

    function list() {
      const info = $("mn-info");
      if (view.sel == null) { info.innerHTML = '<p class="note">Tap a band, on the map or among the years, to list the people in it.</p>'; return; }
      const b = md.bands.find((x) => x.name === view.sel);
      if (!b) { view.sel = null; return list(); }
      const ids = b.ids.slice().sort((p, q) => (rows[p].y || 9999) - (rows[q].y || 9999) || (p < q ? -1 : 1));
      const dkey = {};
      for (const id of ids) { const r = rows[id]; dkey[REGIONS[r.reg]] = (dkey[REGIONS[r.reg]] || 0) + 1; }
      const where = Object.entries(dkey).sort((x, y) => y[1] - x[1]).map(([n, c]) => c + " to " + n).join(", ");
      const draw = (n) => {
        const line = (id) => {
          const r = rows[id], c = state.idx[id];
          return '<li><a href="#p=' + id + '">' + esc(c ? c.n : "A relative") + '</a> <span class="mn-yrs">' + esc(c ? c.d : "") + " · " + esc(town(r.o.label)) + " to " +
            esc(r.w ? town(r.w.label) : REGIONS[r.reg]) + (r.y ? ", " + r.y : "") + "</span></li>";
        };
        info.innerHTML = "<h2>" + esc(b.name) + "</h2><p class=\"note\">" + plural(b.n, "person", "people") + " (" + esc(where) + ")" + (b.med ? ", half of those with a date by " + b.med : "") +
          '. The year is their first record in North America.</p><ul class="mn-list">' + ids.slice(0, n).map(line).join("") + "</ul>" +
          (ids.length > n ? '<button type="button" id="mn-more">Show all ' + ids.length.toLocaleString("en-CA") + "</button>" : "") + ' <button type="button" id="mn-clear">Clear</button>';
        const m = $("mn-more"); if (m) m.addEventListener("click", () => draw(ids.length));
        $("mn-clear").addEventListener("click", () => pick(b.name));
      };
      draw(40);
    }
    live.onResize = () => { clearTimeout(live.t); live.t = setTimeout(paint, 120); };
    window.addEventListener("resize", live.onResize);
    paint(); list();
  }

  return { show, add, model, layout, frame, strip };
})();
if (typeof module !== "undefined") module.exports = Minard;
