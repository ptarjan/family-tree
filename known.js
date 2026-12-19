"use strict";
// How much we know about each ancestor (#viz=known): the home person in the middle and their ancestors round them in an H-tree, one
// small square for every place in the family tree up to generation 8 (father's line on the left, mother's on the right; sideways and
// up-and-down steps alternate and shrink, so the squares keep to a grid and 510 places fit on a phone). A square is shaded by how many
// of six things the tree holds on that person: a birth date and place, a death date and place, a fact from a record of the time,
// a life photo, a life story, both parents. A missing ancestor is an empty dashed square. A tap opens the person.
// Built in the browser from the reader's own decrypted index, so only people that reader may see are ever drawn: a parent they cannot see
// ("?") is an empty square, as if missing. The first three things arrive as a bit mask on the card (c.kn, made by known.py from the
// GEDCOM and the evidence store); the other three are read off the card: c.np (life pictures), c.s (a life story), c.fa and c.mo.
// Pure part: Known.score(c), Known.model(idx, home, gens), Known.layout(gens, portrait), Known.worst(model, n); drawing: Known.show(view, idx, home).
const Known = (function () {
  const NS = "http://www.w3.org/2000/svg";
  const GENS = 8;
  const THINGS = ["birth date and place", "death date and place", "a record of their time", "a life photo", "a life story", "both parents"];
  const MISSING = ["a birth date or place", "a death date or place", "a record-sourced fact", "a life photo", "a life story", "a parent"];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const first = (n) => String(n || "").split(/\s+/)[0] || "";

  // the six things for one card, as a list of six booleans
  function things(c) {
    const k = c.kn || 0;
    return [!!(k & 1), !!(k & 2), !!(k & 4), (c.np || 0) > 0, !!c.s, !!c.fa && !!c.mo];
  }
  const score = (c) => things(c).filter(Boolean).length;

  // Slots 1..2^(gens+1)-1 in the order of a heap: 1 the home person, 2i the father of slot i, 2i+1 the mother. gen(i) = floor(log2 i).
  // {i, gen, id, c, t, score, state} for every place of generations 1..gens; state: "known", "hidden" (a relative this reader cannot see)
  // or "empty" (no one on record). A person met twice through a family loop fills two slots.
  function model(idx, home, gens) {
    gens = gens || GENS;
    const slots = [], root = idx[home];
    if (!root) return { slots, gens, home, root: null };
    const put = (i, id, gen) => {
      const c = id && id !== "?" ? idx[id] : null;
      const st = c ? "known" : id === "?" ? "hidden" : "empty";
      const s = { i, gen, id: c ? id : "", c, state: st, t: c ? things(c) : [], score: c ? score(c) : 0 };
      slots.push(s);
      if (gen < gens && c) { // nothing is drawn above a missing ancestor: its own square stands for the whole line
        put(2 * i, c ? c.fa : "", gen + 1);
        put(2 * i + 1, c ? c.mo : "", gen + 1);
      }
    };
    put(1, home, 0);
    return { slots: slots.slice(1), gens, home, root };
  }

  // H-tree positions in grid units. The step from a parent in generation g-1 to their children in g is d_g = 2^((gens-g)/2), the
  // last step 1; odd generations step across (father to the left, mother to the right), even ones up and down (father above), turned a
  // quarter for a portrait screen. Returns {pos: {i: [x, y]}, w, h, r: {gen: radius}}; the home person is at [0, 0].
  function layout(gens, portrait) {
    gens = gens || GENS;
    const pos = { 1: [0, 0] };
    let ext = [0, 0];
    for (let g = 1; g <= gens; g++) {
      const d = Math.pow(2, (gens - g) / 2), across = (g % 2 === 1) !== !!portrait;
      for (let i = 1 << g; i < 2 << g; i++) {
        const p = pos[i >> 1], s = i % 2 ? 1 : -1;
        pos[i] = across ? [p[0] + s * d, p[1]] : [p[0], p[1] + s * d];
      }
    }
    const xs = Object.values(pos).map((p) => Math.abs(p[0])), ys = Object.values(pos).map((p) => Math.abs(p[1]));
    ext = [Math.max(...xs), Math.max(...ys)];
    // a square's half-side: 0.37 of the distance from the nearest square of any generation to the nearest square of this one, so squares never touch
    const nn = (a) => { let m = Infinity; for (const b in pos) if (+b !== a) m = Math.min(m, Math.hypot(pos[a][0] - pos[b][0], pos[a][1] - pos[b][1])); return m; };
    const r = {};
    for (let g = 0; g <= gens; g++) {
      let m = Infinity;
      for (let i = 1 << g; i < 2 << g; i++) m = Math.min(m, nn(i));
      r[g] = g === 0 ? 1 : m * 0.37;
    }
    return { pos, ext, r };
  }

  // "father", "grandmother", "great-grandfather", "3x great-grandmother"...
  function relation(i, gen) {
    const male = i % 2 === 0;
    if (gen === 1) return male ? "father" : "mother";
    const base = male ? "grandfather" : "grandmother";
    if (gen === 2) return base;
    if (gen === 3) return "great-" + base;
    if (gen === 4) return "great-great-" + base;
    return (gen - 2) + "x great-" + base;
  }

  // the n known people with the least on record, a score and a distance weighed together (a missing thing counts as much as 1.7 generations), so near people with little rank above far people with nothing; one row per person
  function worst(m, n) {
    const seen = new Map();
    for (const s of m.slots) {
      if (s.state !== "known" || s.score >= 6 || seen.has(s.id)) continue;
      seen.set(s.id, s);
    }
    return [...seen.values()].sort((a, b) => (a.score + 0.6 * a.gen) - (b.score + 0.6 * b.gen) || a.i - b.i).slice(0, n || 10);
  }

  function stats(m) {
    const known = m.slots.filter((s) => s.state === "known");
    const people = new Set(known.map((s) => s.id));
    return {
      places: (2 << m.gens) - 2, known: known.length, people: people.size,
      photo: known.filter((s) => s.t[3]).length, photoPeople: new Set(known.filter((s) => s.t[3]).map((s) => s.id)).size,
      four: known.filter((s) => s.score >= 4).length,
      byGen: Array.from({ length: m.gens }, (_, g) => { return [m.slots.filter((s) => s.gen === g + 1 && s.state === "known").length, 2 << g]; }),
    };
  }

  const num = (n) => n.toLocaleString("en-CA");
  const LEVELS = 7;
  const shade = (n) => (0.1 + 0.9 * n / 6).toFixed(2); // ink opacity: a person with nothing is a faint tint, six of six is solid

  function show(host, idx, home) {
    const m = model(idx, home);
    if (!m.root) { host.innerHTML = '<div class="kn"><h1>How much we know</h1><p class="note">This tree has no one to start from.</p></div>'; return; }
    const st = stats(m), who = first(m.root.n) || "the home person";
    const bad = worst(m, 10);
    const head = "We know " + num(st.known) + " of " + esc(who) + "’s " + num(st.places) + " ancestors back to generation " + m.gens + "; " +
      num(st.photo) + (st.photo === 1 ? " has" : " have") + " a photo.";
    host.innerHTML = '<div class="kn"><h1>How much we know</h1><p class="kn-head">' + head + "</p>" +
      '<p class="note">' + (st.people < st.known ? "Some ancestors fill two places (cousins married), so these are " + num(st.people) + " different people. " : "") +
      num(st.four) + " have four or more of the six things below. Each square is one ancestor, darker the more we hold: " +
      THINGS.join(", ") + ". Empty dashed squares are ancestors not found yet. Tap a square to open that person.</p>" +
      '<div class="kn-chart"></div><div class="kn-legend" aria-hidden="true"></div>' +
      '<h2>Where to look next</h2><p class="note">The ten nearest ancestors with the least on record.</p><ol class="kn-list">' +
      bad.map((s) => '<li><a href="#p=' + esc(s.id) + '">' + esc(s.c.n) + '</a> <span class="d">' + esc(relation(s.i, s.gen)) + ", " + esc(s.c.d) + "</span>" +
        '<span class="kn-miss">' + s.score + " of 6; missing " + s.t.map((v, k) => v ? "" : MISSING[k]).filter(Boolean).join(", ") + "</span></li>").join("") +
      "</ol>" + generations(st) + "</div>";
    host.querySelector(".kn-legend").innerHTML = Array.from({ length: LEVELS }, (_, n) =>
      '<span><i style="opacity:' + shade(n) + '"></i>' + n + "</span>").join("") + '<span class="kn-ph"><i></i>photo</span><span class="kn-em"><i></i>not found</span>';
    const el = host.querySelector(".kn-chart");
    const draw = () => {
      if (!el.isConnected) { window.removeEventListener("resize", draw); return; }
      const portrait = el.clientWidth > 0 && window.innerHeight > window.innerWidth;
      el.innerHTML = svg(m, portrait);
    };
    window.addEventListener("resize", draw);
    draw();
    window.scrollTo(0, 0);
  }

  function generations(st) {
    return '<h2>By generation</h2><p class="note">Places filled, out of the 2, 4, 8 ... places of each generation.</p><ul class="kn-gens">' +
      st.byGen.map(([a, b], g) => '<li><span>' + (g + 1) + '</span><b style="width:' + (b ? 100 * a / b : 0).toFixed(1) + '%"></b><em>' + num(a) + " of " + num(b) + "</em></li>").join("") + "</ul>";
  }

  function svg(m, portrait) {
    const L = layout(m.gens, portrait), pad = 2.4;
    const W = 2 * (L.ext[0] + pad), H = 2 * (L.ext[1] + pad);
    const out = ['<svg xmlns="' + NS + '" viewBox="' + (-W / 2) + " " + (-H / 2) + " " + W + " " + H + '" role="img" aria-label="Ancestors shaded by how much is known">'];
    const edges = [], boxes = [], labels = [];
    const at = (i) => L.pos[i];
    const node = (s, i, gen) => {
      const [x, y] = at(i), r = L.r[gen], side = 2 * r;
      if (gen > 0) { const p = at(i >> 1); edges.push('<line x1="' + p[0] + '" y1="' + p[1] + '" x2="' + x + '" y2="' + y + '"/>'); }
      let g;
      if (!s || s.state !== "known") {
        g = '<rect class="e' + (s && s.state === "hidden" ? " h" : "") + '" x="' + (x - r) + '" y="' + (y - r) + '" width="' + side + '" height="' + side + '"/>';
      } else {
        const c = s.c;
        g = '<a href="#p=' + esc(s.id) + '"><title>' + esc(c.n + (c.d ? ", " + c.d : "") + ": " + s.score + " of 6") + '</title>' +
          '<rect class="f" style="opacity:' + shade(s.score) + '" x="' + (x - r) + '" y="' + (y - r) + '" width="' + side + '" height="' + side + '"/>' +
          '<rect class="o" x="' + (x - r) + '" y="' + (y - r) + '" width="' + side + '" height="' + side + '"/>' +
          (s.t[3] ? '<circle class="ph" cx="' + (x + r * 0.62) + '" cy="' + (y - r * 0.62) + '" r="' + Math.max(r * 0.3, 0.22) + '"/>' : "") + "</a>";
        if (gen <= 2) labels.push('<text x="' + x + '" y="' + (y + r + 0.02 * H * 0 + (gen <= 1 ? 1.15 : 0.95)) + '" font-size="' + (gen <= 1 ? 1.05 : gen === 2 ? 0.9 : 0.75) + '">' + esc(first(c.n) + " " + (String(c.n).split(/\s+/).slice(-1)[0] === first(c.n) ? "" : String(c.n).split(/\s+/).slice(-1)[0])) + "</text>");
      }
      boxes.push(g);
    };
    const rs = { state: "known", id: m.home, c: m.root, score: score(m.root), t: things(m.root) };
    node(rs, 1, 0);
    for (const s of m.slots) node(s, s.i, s.gen);
    out.push('<g class="kn-edges">' + edges.join("") + "</g><g>" + boxes.join("") + '</g><g class="kn-lab">' + labels.join("") + "</g></svg>");
    return out.join("");
  }

  const api = { show, model, layout, score, things, worst, stats, relation, shade };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
