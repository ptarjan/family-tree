"use strict";
// Faces across the generations (#viz=faces): the portraits of the home person's blood kin, side by side, so a nose or a jaw that comes
// down a line is easy to see. Two ways to line them up: "Direct line" is one row for each generation of the home person's own
// ancestors (parents, grandparents, ...), the father's line first; "All blood kin" is one row for each decade of birth, for everyone
// descended from any of those ancestors (cousins, aunts and uncles, the children), living people in a last row.
// Only the small portrait the reader's own index already holds (c.t, the sealed 96 px life picture shown beside the name in the Family
// list; never a headstone or a document) is drawn, fetched and decrypted by the same photo() call as everywhere else, so a person this
// reader cannot see, or who has no portrait, is not here. Under each face: the name, the birth year (the dead only; a living person's
// card has no year) and what the person is to the home person. A tap opens the person. Pure part: Faces.birth, Faces.direct,
// Faces.kindred; drawing: Faces.show(view, api) with api = {idx, home, photo(key) -> Promise<url>, go(id), kin(id) -> "grandmother"}.
const Faces = (function () {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const YEAR = /^(?:(?:c\.|bap\.|bef\.|aft\.) )?(\d{4})(?:–|$)/;
  const view = { mode: "direct" }; // kept while the reader comes back to the page
  const known = (idx, id) => id && id !== "?" && idx[id] ? idx[id] : null;

  // the birth year a card's dates line states ("1890–1970", "c. 1850–1902", "1890–?"), or null: "living", "d. 1950", "dates unknown"
  function birth(d) {
    d = String(d || "").trim();
    const m = YEAR.exec(d);
    return m ? +m[1] : null;
  }

  // [{gen, ids}] the home person's ancestors a generation at a time (0 is the home person), the father's side first within a row (the
  // order of an ahnentafel list); someone met again on another line stays where they first appeared, so pedigree collapse is not doubled.
  function lines(idx, home) {
    const rows = [], seen = new Set([home]);
    let cur = [home];
    while (cur.length) {
      rows.push({ gen: rows.length, ids: cur });
      const next = [];
      for (const id of cur) for (const p of [idx[id].fa, idx[id].mo]) if (known(idx, p) && !seen.has(p)) { seen.add(p); next.push(p); }
      cur = next;
    }
    return rows;
  }

  // the direct line's rows, each {gen, ids (all of them), faces (those with a portrait)}
  function direct(idx, home) {
    if (!known(idx, home)) return [];
    return lines(idx, home).map((r) => ({ gen: r.gen, ids: r.ids, faces: r.ids.filter((id) => idx[id].t) }));
  }

  // everyone descended from the home person or any ancestor of theirs (themselves and the ancestors included): the blood kin the
  // index holds. A spouse who married in is not blood and is left out.
  function blood(idx, home) {
    const out = new Set(), todo = lines(idx, home).flatMap((r) => r.ids);
    for (const id of todo) out.add(id);
    while (todo.length) {
      const c = idx[todo.pop()];
      for (const f of c.fams || []) for (const k of f[1]) if (known(idx, k) && !out.has(k)) { out.add(k); todo.push(k); }
    }
    return out;
  }

  // [{decade|null, ids, faces}] the blood kin by birth decade, oldest first; null is those with no birth year (the living, and
  // the dead whose card has only a death year), last. faces: the ones with a portrait, in birth order.
  function kindred(idx, home) {
    if (!known(idx, home)) return [];
    const by = new Map();
    for (const id of blood(idx, home)) {
      const y = birth(idx[id].d), key = y === null ? null : Math.floor(y / 10) * 10;
      if (!by.has(key)) by.set(key, []);
      by.get(key).push(id);
    }
    const yr = (id) => birth(idx[id].d) ?? 9999;
    const nm = (id) => idx[id].n;
    return [...by].map(([decade, ids]) => {
      ids.sort((a, b) => yr(a) - yr(b) || (nm(a) < nm(b) ? -1 : nm(a) > nm(b) ? 1 : 0) || (a < b ? -1 : 1));
      return { decade, ids, faces: ids.filter((id) => idx[id].t) };
    }).sort((a, b) => (a.decade === null) - (b.decade === null) || a.decade - b.decade);
  }

  const great = (n) => (n === 1 ? "Great-" : n + "x great-");
  function genName(g, first) {
    if (g === 0) return first;
    if (g === 1) return "Parents";
    return (g === 2 ? "" : great(g - 2)) + (g === 2 ? "Grandparents" : "grandparents");
  }
  const shortName = (n) => String(n || "").split(",")[0].replace(/\s*\([^)]*\)/g, "").trim();
  const faceName = (n) => { const w = shortName(n).split(/\s+/); return w.length > 2 ? w[0] + " " + w[w.length - 1] : w.join(" "); }; // four words "A B C D" -> first and last "A D"

  function tile(api, id, c) {
    const y = birth(c.d), rel = id === api.home ? "" : api.kin(id) || "";
    return '<a class="fc-t" href="#p=' + esc(id) + '"><span class="fc-ph" data-k="' + esc(c.t) + '" aria-hidden="true"></span>' +
      '<span class="fc-n">' + esc(faceName(c.n)) + "</span>" + (y ? '<span class="fc-y">' + y + "</span>" : "") +
      (rel ? '<span class="fc-r">' + esc(rel) + "</span>" : "") + "</a>";
  }

  function show(host, api) {
    document.title = "Faces across the generations - Family tree";
    document.body.style.minHeight = "";
    const idx = api.idx, home = api.home;
    const first = shortName((idx[home] || {}).n).split(/\s+/)[0] || "You";
    host.innerHTML = '<section class="fc"><h1>Faces across the generations</h1>' +
      '<p class="note">The portraits of ' + esc(first) + "'s family side by side, to see who looks like whom. Only people with a life photo are shown; tap one to open them.</p>" +
      '<div class="fc-mode" role="group" aria-label="Which people"><button type="button" data-m="direct">Direct line only</button>' +
      '<button type="button" data-m="kin">All blood kin by birth decade</button></div><div class="fc-rows"></div></section>';
    const box = host.querySelector(".fc-rows"), io = new IntersectionObserver((es) => {
      for (const e of es) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        api.photo(e.target.dataset.k).then((u) => { e.target.style.backgroundImage = "url(" + u + ")"; e.target.classList.add("on"); })
          .catch(() => { const t = e.target.closest(".fc-t"); if (t) t.remove(); });
      }
    }, { rootMargin: "300px" });
    function draw() {
      for (const b of host.querySelectorAll(".fc-mode button")) b.setAttribute("aria-pressed", b.dataset.m === view.mode);
      const rows = view.mode === "direct"
        ? direct(idx, home).map((r) => ({ head: genName(r.gen, first), sub: r.ids.length > 1 || r.gen ? r.faces.length + " of " + r.ids.length : "", r }))
        : kindred(idx, home).map((r) => ({ head: r.decade === null ? "Living, or no birth year" : r.decade + "s", sub: r.faces.length + " of " + r.ids.length, r }));
      let html = "", shown = 0;
      for (const { head, sub, r } of rows) {
        if (!r.faces.length) continue;
        shown += r.faces.length;
        html += '<div class="fc-row"><h2>' + esc(head) + (sub ? ' <span class="fc-c">' + sub + " with a photo</span>" : "") + '</h2><div class="fc-faces">' +
          r.faces.map((id) => tile(api, id, idx[id])).join("") + "</div></div>";
      }
      box.innerHTML = html || '<p class="note">No portraits yet for this part of the family.</p>';
      for (const p of box.querySelectorAll(".fc-ph")) io.observe(p);
    }
    host.querySelector(".fc-mode").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      view.mode = b.dataset.m;
      draw();
    });
    draw();
    window.scrollTo(0, 0);
  }

  const api = { show, birth, direct, kindred, genName };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
