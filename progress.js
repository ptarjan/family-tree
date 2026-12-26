"use strict";
// Research progress (#viz=progress): what the research has found lately and what is running, numbers only. The numbers are a file of their
// own, data/progress.bin (tools/site/progress_data.py says what each one counts), sealed under a key every reader's index holds
// (state.cf.pk), so they are fetched when the page opens and the indexes stay as they are. They are as old as the last publish, and the
// page says when they were counted.
const Progress = (function () {
  const kit = typeof Viz !== "undefined" ? Viz : require("./viz_kit.js");
  const { esc } = kit;
  const num = (n) => kit.num(Number(n));  // the counts file may hold a number as text
  const many = (n, one, more) => num(n) + " " + (n === 1 ? one : more);
  const facts = (r) => r.c + r.p;
  const view = { data: null, sel: {} }; // sel: {chart: the bar the reader tapped}

  function ago(t, now) { // "" while the numbers are fresh, else how old they are
    const min = Math.floor((now - t * 1000) / 60000);
    if (min < 10) return "";
    if (min < 90) return "about " + Math.round(min / 10) * 10 + " minutes ago";
    const h = Math.round(min / 60);
    return h < 36 ? "about " + h + " hours ago" : "about " + Math.round(h / 24) + " days ago";
  }

  // the charts: rows of the data, the parts of a bar from the bottom up, and the sentence shown for a tapped bar
  const CHARTS = {
    days: { rows: (d) => d.days, parts: ["c", "p"], h: 210, say: (r) => many(facts(r), "new fact", "new facts") + " (" + num(r.c) + " confirmed, " + num(r.p) + " not yet proved)" },
    hours: { rows: (d) => d.hours, parts: ["c", "p"], h: 190, every: 3, say: (r) => many(facts(r), "new fact", "new facts") + " (" + num(r.c) + " confirmed, " + num(r.p) + " not yet proved)" },
    learned: { rows: (d) => d.days, parts: ["w"], h: 120, every: 2, say: (r) => "something new about " + many(r.w, "person", "people") },
    added: { rows: (d) => d.days, parts: ["a"], h: 120, every: 2, say: (r) => many(r.a, "person", "people") + " added to the tree" },
    empty: { rows: (d) => d.days, parts: ["s"], h: 120, every: 2, say: (r) => many(r.s, "search", "searches") + " that found nothing" },
  };
  const total = (r, parts) => parts.reduce((n, k) => n + r[k], 0);

  // one bar chart as SVG, drawn at its real width in px so its type never shrinks (pure). A number is written over its bar where all of
  // them fit; on a narrow screen only over the tallest bar and the tapped one.
  function bars(name, rows, W, sel) {
    const ch = CHARTS[name], H = ch.h, top = 20, foot = 22, ph = H - top - foot, step = W / rows.length, bw = Math.max(3, step * 0.74);
    const v = rows.map((r) => total(r, ch.parts)), max = Math.max(1, ...v), peak = v.indexOf(Math.max(...v));
    const wide = Math.max(...v.map((n) => num(n).length)) * 6.6 + 3 <= step;
    let edge = -1; // where the last date label ended
    const x = (i) => i * step + (step - bw) / 2;
    let s = '<svg viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + esc(NAMES[name]) + '">';
    rows.forEach((r, i) => {
      let y = top + ph;
      s += '<g class="pg-bar' + (r.part ? " part" : "") + (i === sel ? " on" : "") + '" data-i="' + i + '"><rect class="hit" x="' + (i * step).toFixed(1) + '" y="0" width="' + step.toFixed(1) + '" height="' + H + '"/>';
      for (const k of ch.parts) {
        const h = r[k] ? Math.max(1, (r[k] / max) * ph) : 0;
        if (!h) continue;
        y -= h;
        s += '<rect class="b ' + k + '" x="' + x(i).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '"/>';
      }
      if (wide || i === sel || (i === peak && (sel == null || Math.abs(sel - peak) * step > 34))) {
        const half = num(v[i]).length * 3.4, cx = Math.min(W - half, Math.max(half, (i + 0.5) * step));
        s += '<text class="v" x="' + cx.toFixed(1) + '" y="' + (y - 5).toFixed(1) + '" text-anchor="middle">' + num(v[i]) + "</text>";
      }
      const every = step >= 34 ? 1 : ch.every || (step < 22 ? 2 : 1), back = rows.length - 1 - i;
      if ((name === "hours" ? i % every === 0 : back % every === 0)) {
        const month = name !== "hours" && (i === (rows.length - 1) % every || r.l === "1") ? r.m + " " : "", t = month + r.l, half = t.length * 3.3;
        const cx = Math.min(W - half, Math.max(half, (i + 0.5) * step));
        if (cx - half > edge) { s += '<text class="x" x="' + cx.toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(t) + "</text>"; edge = cx + half + 3; } // never over the label before it
      }
      s += "</g>";
    });
    return s + '<line class="base" x1="0" x2="' + W + '" y1="' + (top + ph) + '" y2="' + (top + ph) + '"/></svg>';
  }
  const NAMES = {
    days: "New facts found each day", hours: "New facts found each hour, last 24 hours", learned: "People we learned something about, each day",
    added: "People added to the tree, each day", empty: "Searches that found nothing, each day",
  };

  function figure(name, d, extra) {
    if (!CHARTS[name].rows(d).length) return "";
    return '<figure class="pg-fig" data-chart="' + name + '"><figcaption><b>' + NAMES[name] + "</b>" + (extra ? " <span>" + extra + "</span>" : "") +
      '</figcaption><div class="pg-plot"></div><p class="pg-read" aria-live="polite"></p></figure>';
  }

  function tiles(d) {
    const day = d.sum.day, week = d.sum.week, out = [];
    const tile = (n, what, sub) => out.push('<li><b>' + num(n) + "</b><span>" + what + "</span>" + (sub ? "<small>" + sub + "</small>" : "") + "</li>");
    const wk = (k) => (week ? num(k(week)) + " in the last 7 full days" : "");
    if (d.people) tile(d.people, "people in the tree now", "");
    if (day) {
      tile(facts(day), "new facts in the last 24 hours", wk(facts));
      tile(day.w, "people we learned something new about in the last 24 hours", wk((r) => r.w));
      tile(day.a, "people added to the tree in the last 24 hours", wk((r) => r.a));
    }
    return out.length ? '<ul class="pg-tiles">' + out.join("") + "</ul>" : "";
  }

  // the average of the last three finished hours, in words
  function rate(d) {
    const h = d.hours.slice(-3);
    return h.length < 3 ? "" : "About " + many(Math.round(h.reduce((n, r) => n + facts(r), 0) / 3), "fact", "facts") + " an hour from " + h[0].l + " to " + h[2].e + ".";
  }

  function now(d) {
    const n = d.now;
    if (!n) return "";
    const row = (v, what, more) => '<li><b>' + num(v) + "</b><span>" + what + "</span>" + (more ? "<small>" + more + "</small>" : "") + "</li>";
    return '<h3>Running and waiting</h3><p class="note">As counted ' + esc(d.at) + ", Calgary time.</p>" + '<ul class="pg-tiles pg-now">' +
      row(n.helpers, "research helper" + (n.helpers === 1 ? "" : "s") + " working", "computer programs, each on one question") +
      row(n.ready + n.held, "research jobs in line", n.held ? num(n.ready) + " ready to start, " + num(n.held) + " waiting for something first, such as an earlier search" : "") +
      row(n.fresh, "leads no helper has had yet", "a lead is a hint of where more could be found") +
      row(n.given, "leads given to a helper, not settled", "the question is still open") +
      (n.aside ? row(n.aside, "leads set aside for later", "about in-laws and more distant relatives") : "") + "</ul>";
  }

  function page(d, when) {
    const old = ago(d.t, when);
    return '<div class="pg"><h2>Research progress</h2>' +
      '<p class="note">Counted ' + esc(d.at) + ", Calgary time" + (old ? " (" + old + ")" : "") + ". The numbers are renewed when the site is, every two hours or so while the research runs; they are not live.</p>" +
      tiles(d) +
      '<p class="note">A new fact is something found: one detail about one person, such as a birth date, a job or a home. Searches that found nothing are counted apart, further down, and never among the facts.</p>' +
      '<p class="pg-key"><span><i class="c"></i>Confirmed</span><span><i class="p"></i>Not yet proved: a record or a relative says so, but it is not settled</span></p>' +
      figure("days", d, "Today so far is paler.") + figure("hours", d, rate(d)) +
      '<div class="pg-three">' + figure("learned", d) + figure("added", d) + figure("empty", d) + "</div>" +
      '<p class="note">The facts filed when a person is first added to the tree are not among the new facts; that person is counted as added. A very tall day or hour is mostly one pass over many records at once.' + (d.from ? " People count as added from the day they enter our own tree; up to " + esc(d.from) + ", when that tree was only on Ancestry, from the day they were put there." : "") + "</p>" +
      now(d) + "</div>";
  }

  function draw(root) {
    for (const f of root.querySelectorAll(".pg-fig")) {
      const name = f.dataset.chart, rows = CHARTS[name].rows(view.data), box = f.querySelector(".pg-plot"), sel = view.sel[name];
      box.innerHTML = bars(name, rows, Math.max(200, Math.floor(box.clientWidth)), sel);
      const r = rows[sel];
      f.querySelector(".pg-read").innerHTML = r ? "<b>" + esc(r.f) + (r.part ? " so far" : "") + ":</b> " + CHARTS[name].say(r) : name === "days" ? '<span class="hint">Tap a bar in any chart for its numbers.</span>' : "";
    }
  }

  // open(): resolves to the page's data (app.js: the sealed file, or null when this reader's index has no key for it)
  async function show(host, open) {
    document.title = "Research progress - Family tree";
    window.scrollTo(0, 0);
    const mine = (show.turn = (show.turn || 0) + 1), here = () => mine === show.turn && location.hash === "#viz=progress";
    host.innerHTML = '<div class="pg"><h2>Research progress</h2><p class="note">Opening the numbers…</p></div>';
    let d = null;
    try { d = await open(); } catch (_) {}
    if (!here()) return;
    if (!d) { host.innerHTML = '<div class="pg"><h2>Research progress</h2><p class="note">The numbers could not be opened just now. Try again in a little while.</p></div>'; return; }
    view.data = d; view.sel = {};
    host.innerHTML = page(d, Date.now());
    const root = host.firstElementChild;
    draw(root);
    root.addEventListener("click", (e) => {
      const g = e.target.closest(".pg-bar");
      if (!g) return;
      const name = g.closest(".pg-fig").dataset.chart, i = Number(g.dataset.i);
      view.sel[name] = view.sel[name] === i ? undefined : i;
      draw(root);
    });
    let w = root.clientWidth;
    const again = () => {
      if (!root.isConnected) return window.removeEventListener("resize", again);
      if (root.clientWidth !== w) { w = root.clientWidth; draw(root); }
    };
    window.addEventListener("resize", again);
  }
  return { show, page, bars, ago, rate };
})();
if (typeof module !== "undefined") module.exports = Progress;
