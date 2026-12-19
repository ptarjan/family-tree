"use strict";
// Migration map (#viz=migration): where the people this reader can see were born and died, decade by decade.
// The places and years come from the reader's own decrypted index (index.g, built by tools/site/migration.py; merge() in app.js
// hands it to MigrationMap.add), so a share link only ever maps its own people and a living person is never in it. Leaflet
// (vendored) gives the pan and pinch and the tiles; the dots and the birth-to-death arcs are drawn on one canvas of our own over it,
// under a slider and a play button. A dot is a place, sized by the people born or died there so far, cut like a pie by side of
// the family; a tap on a place with one person opens that person, on a place with more lists them. Under the tiles a bundled
// Natural Earth outline (world.js) keeps land and borders on screen offline. Tiles: OpenStreetMap's own (no key), fetched
// by the browser only, with the page's origin as the referrer and nothing else of the reader; in the dark theme CSS dims them.
const MigrationMap = (function () {
  const SIDES = [["", "#8a8174"], ["", "#2f6fb0"], ["", "#d4642c"], ["", "#8a8174"]];
  const SIDE_DARK = ["#a79e8f", "#6fa6dc", "#f0915a", "#a79e8f"];
  const STEP_MS = 1100;   // one decade of the play button
  const LINE_MS = 800;    // how long the arcs of the new decade take to draw
  const VIEWS = [["Everything", null], ["Prairies and US", [[36, -125], [58, -85]]], ["Europe", [[43, -10], [58, 34]]]];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const plural = (n, one, many) => n.toLocaleString("en-CA") + " " + (n === 1 ? one : many);
  const dec = (y) => Math.floor(y / 10) * 10;

  // merge one index's `g` into S.geo: {page id: {by, dy, b: {k, lat, lon, lvl, label} | null, d: same, side}}
  function add(S, g) {
    const geo = (S.geo = S.geo || {});
    const place = (a) => (a ? { k: a[0] + "," + a[1] + "," + a[3], lat: a[0], lon: a[1], lvl: a[2], label: a[3] } : null);
    const ps = (g.s || []).map(place);
    for (const [id, r] of Object.entries(g.p || {})) {
      geo[id] = { by: r[0], dy: r[1], b: r[2] >= 0 ? ps[r[2]] : null, d: r[3] >= 0 ? ps[r[3]] : null, side: r[4] };
    }
    addLiving(S, g, ps);
  }

  // the living, as counts only (g.l: [[place, birth decade, side, how many]], g.lx: how many have no usable place or year): kept in
  // S.geoLive for the Decades view; no id, no name and no town, only a province, state or country. The fullest index wins.
  function addLiving(S, g, ps) {
    const rows = (g.l || []).map((r) => ({ p: r[0] >= 0 ? ps[r[0]] : null, dec: r[1], side: r[2], n: r[3] })), total = rows.reduce((a, r) => a + r.n, 0) + (g.lx || 0);
    if (total && (!S.geoLive || total > S.geoLive.total)) S.geoLive = { rows, lx: g.lx || 0, total };
  }

  // who is on the map by the end of year `to`: [{p: place, born: [id], died: [id], n, sides: [n x 4], now}] biggest first, and the journeys
  // (birth place to death place, the person's death year within the years) as [{id, a, b, side, now}]; `now` marks the decade [from, to]
  function upTo(geo, to, from) {
    const at = new Map(), trips = [];
    const get = (p) => {
      let o = at.get(p.k);
      if (!o) at.set(p.k, (o = { p, born: [], died: [], ids: new Set(), sides: [0, 0, 0, 0], now: false, bn: 0, dn: 0 }));
      return o;
    };
    const put = (o, id, g, kind, year) => {
      o[kind].push(id);
      if (!o.ids.has(id)) { o.ids.add(id); o.sides[g.side]++; }
      if (year >= from) { o.now = true; o[kind === "born" ? "bn" : "dn"]++; }
    };
    for (const [id, g] of Object.entries(geo)) {
      const b = g.b && g.by && g.by <= to ? g.b : null, d = g.d && g.dy && g.dy <= to ? g.d : null;
      if (b) put(get(b), id, g, "born", g.by);
      if (d) put(get(d), id, g, "died", g.dy);
      if (b && d && b.k !== d.k) trips.push({ id, a: b, b: d, side: g.side, now: g.dy >= from });
    }
    return { places: [...at.values()].sort((x, y) => y.ids.size - x.ids.size), trips };
  }

  function span(geo) {
    let lo = 9999, hi = 0;
    for (const g of Object.values(geo)) for (const [p, y] of [[g.b, g.by], [g.d, g.dy]]) if (p && y) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
    return hi ? [dec(lo), dec(hi)] : null;
  }

  const view = { dec: null, all: true, playing: false };
  let live = null; // the page now shown: {map, timer, ...}; one at a time

  function stop() {
    if (!live) return;
    clearTimeout(live.timer); cancelAnimationFrame(live.raf);
    if (live.map) live.map.remove();
    live = null; view.playing = false;
  }
  if (typeof window !== "undefined") window.addEventListener("hashchange", () => { if (!location.hash.startsWith("#viz=migration")) stop(); });

  function show(state) {
    stop();
    document.title = "Migration map - Family tree";
    const geo = state.geo || {}, sp = span(geo), root = document.getElementById("view");
    if (!sp) {
      root.innerHTML = '<div class="mm"><h1>Where the family lived</h1><p class="note">No birth or death places with a year could be put on a map for the people you can see yet.</p></div>';
      return;
    }
    if (view.dec === null || view.dec < sp[0] || view.dec > sp[1]) view.dec = sp[0];
    const want = /[&?]d=(\d{3,4})\b/.exec(location.hash);  // #viz=migration&d=1900, from the Decades view
    if (want) view.dec = Math.min(sp[1], Math.max(sp[0], dec(+want[1])));
    root.innerHTML = '<div class="mm"><h1>Where the family was born and died</h1>' +
      '<p class="note">Each dot is a place, bigger for more people born or died there so far, coloured by side of the family. A line runs from where someone was born to where they died. Slide through the decades or press Play; tap a dot to open the person.</p>' +
      '<div class="mm-wrap"><div class="mm-map" id="mm-map" role="application" aria-label="Map of births and deaths"></div>' +
      '<div class="mm-side"><div class="mm-bar"><button type="button" id="mm-play" aria-label="Play through the decades">Play</button>' +
      '<div class="mm-decade" id="mm-decade" aria-live="polite"></div></div>' +
      '<input type="range" id="mm-range" min="' + sp[0] + '" max="' + sp[1] + '" step="10" value="' + view.dec + '" aria-label="Decade">' +
      '<div class="mm-ends"><span>' + sp[0] + 's</span><span>' + sp[1] + 's</span></div>' +
      '<p class="mm-sum" id="mm-sum"></p>' +
      '<div class="mm-seg" role="group" aria-label="What to draw"><button type="button" data-all="1">Everything so far</button><button type="button" data-all="0">This decade only</button></div>' +
      '<div class="mm-seg" role="group" aria-label="Where to look" id="mm-views">' + VIEWS.map(([n], i) => '<button type="button" data-v="' + i + '">' + n + "</button>").join("") + "</div>" +
      '<ul class="mm-legend">' + [1, 2, 0].map((s) => '<li><span class="mm-sw" data-side="' + s + '"></span>' + ((state.cf || {}).sd ? state.cf.sd[s].replace(/&/g, "&amp;").replace(/</g, "&lt;") : "") + "</li>").join("") +
      '<li><span class="mm-sw ring"></span>a state or district only (place not exact)</li></ul>' +
      '<div class="mm-info" id="mm-info" aria-live="polite"><p class="note">Tap a dot to see who was born or died there.</p></div></div></div></div>';
    const $ = (id) => document.getElementById(id);
    const dark = () => { const t = document.documentElement.getAttribute("data-theme"); return t ? t === "dark" : matchMedia("(prefers-color-scheme: dark)").matches; };
    const color = (s) => (dark() ? SIDE_DARK[s] : SIDES[s][1]);
    root.querySelectorAll(".mm-sw[data-side]").forEach((e) => { e.style.background = color(+e.dataset.side); });
    const map = L.map("mm-map", { zoomSnap: 0.25, minZoom: 2, maxZoom: 12, zoomAnimation: false, worldCopyJump: false, attributionControl: true, zoomControl: true });
    map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a>');
    live = { map, timer: 0, raf: 0, data: null, dots: [], anim: 1, from: 0 };
    if (typeof MAP_WORLD !== "undefined") {  // the offline outline, under the tiles
      map.createPane("outline").style.zIndex = 150;
      const rend = L.svg({ pane: "outline" });
      const land = MAP_WORLD.map((rings) => rings.map((r) => r.reduce((a, v, i) => (i % 2 ? a : a.concat([[r[i + 1] / 10, v / 10]])), [])));
      land.forEach((polys) => L.polygon(polys, { renderer: rend, interactive: false, className: "mm-land", weight: 0.6 }).addTo(map));
    }
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 12, minZoom: 2, referrerPolicy: "origin", className: "mm-tiles",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
    const cv = document.createElement("canvas");
    cv.className = "mm-canvas"; map.getContainer().appendChild(cv);
    const all = Object.values(geo).flatMap((g) => [g.b, g.d]).filter(Boolean);
    // the view that holds nearly everyone: the middle 96% of the places each way, so a few in Australia do not push the rest apart
    const q = (v, f) => v[Math.min(v.length - 1, Math.floor(f * v.length))];
    const las = all.map((p) => p.lat).sort((a, b) => a - b), los = all.map((p) => p.lon).sort((a, b) => a - b);
    const bounds = L.latLngBounds([[q(las, 0.02), q(los, 0.02)], [q(las, 0.98), q(los, 0.98)]]);
    map.fitBounds(bounds, { padding: [30, 30], maxZoom: 6 });

    function draw() {
      live.raf = 0;
      const w = map.getSize().x, h = map.getSize().y, r = window.devicePixelRatio || 1;
      if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); }
      const ctx = cv.getContext("2d");
      ctx.setTransform(r, 0, 0, r, 0, 0); ctx.clearRect(0, 0, w, h);
      const d = live.data, pt = (p) => map.latLngToContainerPoint([p.lat, p.lon]);
      const trips = view.all ? d.trips : d.trips.filter((t) => t.now);
      // arcs: faint for the past, strong for the decade; one stroke per side and strength
      for (const now of [false, true]) {
        for (let s = 0; s < 4; s++) {
          const list = trips.filter((t) => t.now === now && t.side === s);
          if (!list.length) continue;
          ctx.beginPath();
          for (const t of list) {
            const a = pt(t.a), b = pt(t.b), dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
            if (len < 4) continue;
            const cx = (a.x + b.x) / 2 - dy * 0.18, cy = (a.y + b.y) / 2 + dx * 0.18 - len * 0.05, k = now ? live.anim : 1;
            ctx.moveTo(a.x, a.y);
            if (k >= 1) ctx.quadraticCurveTo(cx, cy, b.x, b.y);
            else for (let i = 1; i <= 24; i++) { const u = (i / 24) * k, v = 1 - u; ctx.lineTo(v * v * a.x + 2 * v * u * cx + u * u * b.x, v * v * a.y + 2 * v * u * cy + u * u * b.y); }
          }
          ctx.strokeStyle = color(s); ctx.globalAlpha = now ? 0.8 : view.all ? 0.2 : 0; ctx.lineWidth = now ? 1.8 : 1; ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
      live.dots = [];
      const grow = Math.min(1, Math.max(0.15, live.anim));
      for (const o of d.places) {
        if (!view.all && !o.now) continue;
        const c = pt(o.p), n = view.all ? o.ids.size : o.bn + o.dn, rad = Math.min(30, 3.5 + 2.8 * Math.sqrt(n)) * (o.now ? 0.6 + 0.4 * grow : 1);
        if (c.x < -40 || c.y < -40 || c.x > w + 40 || c.y > h + 40) continue;
        live.dots.push({ x: c.x, y: c.y, r: rad, o });
        if (o.now) {  // a ring that fades out around places with births or deaths in this decade
          ctx.beginPath(); ctx.arc(c.x, c.y, rad + 3 + 9 * live.anim, 0, 7); ctx.strokeStyle = dark() ? "#e8e0d2" : "#2b2620"; ctx.globalAlpha = 0.5 * (1 - live.anim) + 0.15; ctx.lineWidth = 1.5; ctx.stroke(); ctx.globalAlpha = 1;
        }
        const tot = o.sides.reduce((a, b) => a + b, 0) || 1;
        const sides = [o.sides[0] + o.sides[3], o.sides[1], o.sides[2]]; // the "both" side joins the grey
        let a0 = -Math.PI / 2;
        ctx.globalAlpha = o.p.lvl >= 3 ? 0.9 : 0.55;
        [0, 1, 2].forEach((s, i) => {
          if (!sides[i]) return;
          const a1 = a0 + (sides[i] / tot) * Math.PI * 2;
          ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.arc(c.x, c.y, rad, a0, sides[i] === tot ? a0 + 6.2832 : a1); ctx.closePath();
          ctx.fillStyle = color(s); ctx.fill(); a0 = a1;
        });
        ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(c.x, c.y, rad, 0, 7);
        ctx.strokeStyle = dark() ? "#1c1a17" : "#fff"; ctx.lineWidth = 1.2; if (o.p.lvl < 3) ctx.setLineDash([3, 2.5]); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    const redraw = () => { if (!live.raf) live.raf = requestAnimationFrame(draw); };
    map.on("move zoom resize", redraw);

    function setDecade(dc, animate) {
      view.dec = dc; live.from = dc;
      live.data = upTo(geo, dc + 9, dc);
      $("mm-range").value = dc; $("mm-decade").textContent = dc + "s";
      const places = live.data.places, born = places.reduce((a, o) => a + o.bn, 0), died = places.reduce((a, o) => a + o.dn, 0);
      const people = new Set(places.flatMap((o) => [...o.ids])).size, trips = live.data.trips.filter((t) => t.now).length;
      const top = places.filter((o) => o.bn).sort((x, y) => y.bn - x.bn).slice(0, 3).map((o) => esc(o.p.label.split(",")[0]) + " (" + o.bn + ")");
      $("mm-sum").innerHTML = "<strong>" + plural(people, "person", "people") + "</strong> on the map by the end of the " + dc + "s. This decade: " + plural(born, "birth", "births") + ", " +
        plural(died, "death", "deaths") + (trips ? ", " + plural(trips, "journey", "journeys") + " from birth place to death place" : "") + "." + (top.length ? " Most births: " + top.join(", ") + "." : "");
      live.anim = animate && !matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1;
      const t0 = performance.now();
      const tick = (now) => {
        live.anim = Math.min(1, (now - t0) / LINE_MS);
        draw();
        if (live.anim < 1) live.raf = requestAnimationFrame(tick);
      };
      cancelAnimationFrame(live.raf); live.raf = 0;
      if (live.anim < 1) live.raf = requestAnimationFrame(tick); else draw();
    }
    const modes = () => root.querySelectorAll(".mm-seg [data-all]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.all === (view.all ? "1" : "0"))));
    modes();
    root.querySelectorAll(".mm-seg [data-all]").forEach((b) => b.addEventListener("click", () => { view.all = b.dataset.all === "1"; modes(); setDecade(view.dec, false); }));
    $("mm-views").addEventListener("click", (e) => {
      const b = e.target.closest("[data-v]");
      if (b) { const v = VIEWS[+b.dataset.v][1]; map.fitBounds(v || bounds, { padding: [30, 30], maxZoom: v ? 8 : 6 }); }
    });
    $("mm-range").addEventListener("input", (e) => { pause(); setDecade(+e.target.value, true); });
    const pb = $("mm-play");
    function pause() { view.playing = false; clearTimeout(live.timer); pb.textContent = "Play"; pb.setAttribute("aria-label", "Play through the decades"); }
    function step() {
      if (view.dec + 10 > sp[1]) return pause();
      setDecade(view.dec + 10, true);
      live.timer = setTimeout(step, STEP_MS);
    }
    pb.addEventListener("click", () => {
      if (view.playing) return pause();
      view.playing = true; pb.textContent = "Pause"; pb.setAttribute("aria-label", "Pause");
      if (view.dec + 10 > sp[1]) setDecade(sp[0], false);
      live.timer = setTimeout(step, 250);
    });

    // a tap: the nearest dot within a finger's reach; one person opens their page, more are listed
    map.on("click", (e) => {
      const q = map.mouseEventToContainerPoint(e.originalEvent);
      let best = null, bd = 1e9;
      for (const dt of live.dots) { const dist = Math.hypot(dt.x - q.x, dt.y - q.y) - dt.r; if (dist < bd) { bd = dist; best = dt; } }
      if (!best || bd > 18) return;
      const o = best.o, ids = [...o.ids];
      if (ids.length === 1) { location.hash = "#p=" + ids[0]; return; }
      const yr = (id) => (geo[id].by || geo[id].dy || 0);
      ids.sort((a, b) => yr(a) - yr(b));
      const line = (id) => {
        const c = state.idx[id], g = geo[id];
        const what = [o.born.includes(id) ? "born here" : "", o.died.includes(id) ? "died here" : ""].filter(Boolean).join(", ");
        return '<li><span class="mm-sw" style="background:' + color(g.side) + '"></span><a href="#p=' + id + '">' + esc(c ? c.n : "A relative") + "</a> <span class=\"mm-yrs\">" + esc(c ? c.d : "") + " · " + what + "</span></li>";
      };
      const show = (n) => {
        $("mm-info").innerHTML = "<h2>" + esc(o.p.label) + "</h2><p class=\"note\">" + o.born.length.toLocaleString("en-CA") + " born here, " + o.died.length.toLocaleString("en-CA") + " died here, by the end of the " + view.dec + "s." +
          (o.p.lvl < 3 ? " Only the " + (o.p.lvl === 2 ? "district" : "state or province") + " is known, so the dot sits in its middle." : "") + "</p><ul class=\"mm-list\">" + ids.slice(0, n).map(line).join("") + "</ul>" +
          (ids.length > n ? '<button type="button" id="mm-more">Show all ' + ids.length.toLocaleString("en-CA") + "</button>" : "");
        const m = $("mm-more"); if (m) m.addEventListener("click", () => show(ids.length));
      };
      show(30);
      $("mm-info").scrollIntoView({ block: "nearest", behavior: "smooth" });
    });
    setDecade(view.dec, false);
    setTimeout(() => map.invalidateSize(), 50);
  }

  return { show, add, upTo, span };
})();
if (typeof module !== "undefined") module.exports = MigrationMap;
