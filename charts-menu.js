// The "Charts" menu in the header: one button that opens a panel listing every chart view (window.VIZ_CATALOG, from
// viz_catalog.js: id = the #viz= route, label = the short menu text, group, blurb = the tooltip) plus the plain lists
// (Everyone, Changelog). A disclosure, not hover: a tap opens it, a tap outside, Escape, a tap on a link or a hash change closes it.
// ChartsMenu.mount(host, getState) builds it; getState() is app.js's state (the DNA view is only listed for an index that holds it).
"use strict";
window.ChartsMenu = (() => {
  const GROUPS = ["Ancestors", "Places", "Time", "Lists"];
  const LISTS = [
    { href: "#az", label: "Everyone", blurb: "Every person you can see, A to Z" },
    { href: "#changelog", label: "Changelog", blurb: "What changed on the site, newest first" },
  ];
  const ALIASES = { surnames: "origins" }; // the first name of the Origins view

  // A chart this reader's index has nothing for is left out of the menu rather than opening on an empty page. Each test is cheap and
  // reads only what the reader's own index holds; one that throws counts as "has data" so a chart is never hidden by a bug.
  const size = (o) => Object.keys(o || {}).length;
  const HAS = {
    progress: (S) => !!(S.cf && S.cf.pk), // the key of its numbers (progress_data.py)
    dna: (S) => !!S.dna, // only an index holding the tester's own card has it
    minard: (S) => size(S.minard) > 0,
    migration: (S) => size(S.geo) > 0,
    decades: (S) => size(S.geo) > 0 || !!S.geoLive,
    globe: (S) => size(S.globe) > 0,
    work: (S) => size(S.work) > 0,
    "families-size": (S) => !!FamilySize.span(FamilySize.model(S)),
    names: (S) => Names.model(S.idx, S.homeNow).rows.length > 0,
  };
  function has(id, S) {
    if (!HAS[id]) return true;
    if (!S) return id !== "dna";
    try { return !!HAS[id](S); } catch (_) { return true; }
  }

  function items(state) {
    const out = [];
    for (const v of window.VIZ_CATALOG || []) {
      if (!has(v.id, state)) continue;
      const home = state && state.idx && state.idx[state.homeNow || state.home], first = home ? String(home.n).split(/\s+/)[0] : "the home person";
      // on the master view the reader is not the home person, so "you" and "your" in a blurb become the home person's name
      out.push({ href: "#viz=" + v.id, id: v.id, label: v.label || v.title, blurb: state && state.master && v.blurbM ? v.blurbM.replace(/\{home\}/g, first) : v.blurb, group: v.group || "Time" });
    }
    for (const l of LISTS) out.push({ href: l.href, id: l.href.slice(1), label: l.label, blurb: l.blurb, group: "Lists" });
    return out;
  }

  function currentId() {
    const h = location.hash.slice(1).split("&")[0];
    if (h.startsWith("viz=")) { const id = h.slice(4); return ALIASES[id] || id; }
    return h;
  }

  function mount(host, getState) {
    if (!host || host.dataset.mounted) return;
    host.dataset.mounted = "1";
    const btn = document.createElement("button");
    btn.type = "button"; btn.id = "chartsbtn"; btn.className = "chartsbtn";
    btn.setAttribute("aria-expanded", "false"); btn.setAttribute("aria-controls", "chartspanel");
    btn.innerHTML = 'Charts <span class="caret" aria-hidden="true">▾</span>';
    const panel = document.createElement("nav");
    panel.id = "chartspanel"; panel.className = "chartspanel"; panel.setAttribute("aria-label", "Charts and lists"); panel.hidden = true;
    host.append(btn, panel);

    function fill() {
      const cur = currentId(), all = items(getState ? getState() : null);
      panel.innerHTML = GROUPS.map((g) => {
        const rows = all.filter((x) => x.group === g);
        if (!rows.length) return "";
        return '<section class="cm-group"><h2>' + g + "</h2><ul>" + rows.map((x) =>
          '<li><a href="' + x.href + '" title="' + String(x.blurb || "").replace(/"/g, "&quot;") + '"' +
          (x.id === cur ? ' aria-current="page" class="cur"' : "") + ">" + x.label + "</a></li>").join("") + "</ul></section>";
      }).join("");
    }
    function place() { // fixed under the header (which may be two rows on a phone); the CSS sets left/right and the height limit
      const bar = host.closest("header"), r = bar.getBoundingClientRect();
      panel.style.top = Math.max(0, r.bottom) + "px";
      panel.style.maxHeight = Math.max(160, window.innerHeight - Math.max(0, r.bottom) - 10) + "px";
    }
    function open() {
      fill(); panel.hidden = false; btn.setAttribute("aria-expanded", "true"); place();
    }
    function close(refocus) {
      if (panel.hidden) return;
      panel.hidden = true; btn.setAttribute("aria-expanded", "false");
      if (refocus) btn.focus();
    }
    btn.addEventListener("click", () => (panel.hidden ? open() : close(false)));
    panel.addEventListener("click", (e) => { if (e.target.closest("a")) close(false); });
    // a tap or click outside (capture, so a handler that stops propagation cannot keep the panel open)
    document.addEventListener("pointerdown", (e) => { if (!panel.hidden && !host.contains(e.target)) close(false); }, true);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) { e.preventDefault(); close(true); } });
    host.addEventListener("focusout", (e) => { if (!panel.hidden && e.relatedTarget && !host.contains(e.relatedTarget)) close(false); });
    window.addEventListener("hashchange", () => close(false));
    window.addEventListener("resize", () => { if (!panel.hidden) place(); });
    window.addEventListener("scroll", () => { if (!panel.hidden) place(); }, { passive: true });
    return { open, close };
  }
  return { mount, items, currentId };
})();
