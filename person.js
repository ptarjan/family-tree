// A person's page once it is open: the names in it become links, then the family list, photos, scans, saved copies and the reading order.
"use strict";
function fillRelatives(root) {
  const anc = ancestorSet(current);
  for (const s of root.querySelectorAll("span.rel")) {
    const c = state.idx[s.dataset.p];
    const mark = c && anc && anc.has(s.dataset.p);
    s.innerHTML = c ? '<a href="#p=' + s.dataset.p + '"' + (mark ? ' class="anc" title="' + ancLabel() + '"' : "") + ">" + esc(c.n) + '</a> <span class="d">(' + esc(Viz.sayDates(c.d)) + ")</span>" : "a relative";
  }
}

// A small portrait beside a person's name (the Family list, search results), only for someone whose page has a life picture of
// them alone (never a headstone): c.t is the key of a 96 px picture kept apart from the page's full-size picture. A person
// with life pictures but no portrait gets a small "photos" mark. The index holds both only for people this reader can open.
function thumbMark(c) {
  if (c.t) return '<span class="th" data-k="' + esc(c.t) + '" aria-hidden="true"></span>';
  return c.np ? '<span class="pm" title="Has photos">photos</span>' : "";
}
const thumbIO = new IntersectionObserver((es) => {
  for (const e of es) {
    if (!e.isIntersecting) continue;
    thumbIO.unobserve(e.target);
    photoURL(e.target.dataset.k).then((u) => { e.target.style.backgroundImage = "url(" + u + ")"; }).catch(() => { e.target.remove(); });
  }
}, { rootMargin: "200px" });
function lazyThumbs(root) { for (const t of root.querySelectorAll(".th[data-k]")) thumbIO.observe(t); }

// The Family list as labelled rows (Parents, Spouse, Children, Siblings), one tap target per person; it arrives from the page
// as one bulleted run-on list ("Parents: A; B", "Spouse: C, married 1900", a nested "Children: D; E", "Brothers and sisters: F").
function tidyFamily(root) {
  const h = [...root.querySelectorAll("h2")].find((x) => x.textContent === "Family"), ul = h && h.nextElementSibling;
  if (!ul || ul.tagName !== "UL") return;
  const LABEL = { "Brothers and sisters": "Siblings" }, rows = [];
  const row = (li) => {
    const own = [...li.childNodes].filter((n) => !(n.nodeType === 1 && n.tagName === "UL"));
    const text = own.map((n) => n.textContent).join(""), lab = /^([^:]+):/.exec(text);
    if (!lab) return;
    const people = [...li.querySelectorAll(":scope > span.rel")];
    const note = (/\)\s*,\s*((?:married \d+|married \d+, (?:later )?divorced(?: \d+)?|divorced(?: \d+)?))\s*$/.exec(text) || [])[1] || "";
    rows.push({ label: lab[1] === "Spouse" && /\bdivorced\b/.test(note) ? "Former spouse" : LABEL[lab[1]] || lab[1], people, none: !people.length && text.slice(lab[0].length).trim(), note });
  };
  for (const li of ul.children) { row(li); for (const sub of li.querySelectorAll(":scope > ul > li")) row(sub); }
  if (!rows.length) return;
  const box = document.createElement("div");
  box.className = "fam";
  for (const r of rows) {
    const d = document.createElement("div");
    d.className = "famrow";
    d.innerHTML = '<span class="famlab">' + esc(r.label) + "</span>";
    const list = document.createElement("div");
    list.className = "famppl";
    for (const sp of r.people) {
      const a = sp.querySelector("a"), c = state.idx[sp.dataset.p], dates = sp.querySelector(".d");
      const el = document.createElement(a ? "a" : "span");
      el.className = "fp" + (a && a.className ? " " + a.className : "");
      if (a) { el.href = a.getAttribute("href"); if (a.title) el.title = a.title; }
      el.innerHTML = (c ? thumbMark(c) : "") + '<span class="ft"><span class="fn">' + esc(a ? a.textContent : "a relative") + "</span>" +
        (dates ? ' <span class="d">' + esc(dates.textContent) + "</span>" : "") + (r.note && r.people.length === 1 ? ' <span class="d">' + esc(r.note) + "</span>" : "") + "</span>";
      list.appendChild(el);
    }
    if (r.none) list.innerHTML = '<span class="d">' + esc(r.none) + "</span>";
    d.appendChild(list);
    box.appendChild(d);
  }
  ul.replaceWith(box);
  lazyThumbs(box);
}

// photos: i/<hash>.bin = iv || AES-GCM(key, jpeg); the key is in the page of each person in the photo, nowhere else.
// Each is fetched only when it scrolls near the screen.
// A full-size picture (`big`: photos and scans, not portraits or saved copies) may be served from a repository of its own
// (site_media.py): the page's media setting names its path, "" while there is none. i/ is asked when that has no answer.
const MEDIA = (document.querySelector('meta[name="media"]') || {}).content || "";
async function fetchPicture(path) {
  if (MEDIA) { try { return await fetchBin(MEDIA + path); } catch (_) {} }
  return fetchBin(path);
}
const photoURLs = {};
async function photoURL(key, big) {
  if (!photoURLs[key]) photoURLs[key] = (async () => {
    const buf = await (big === true ? fetchPicture : fetchBin)(await photoPath(key));
    const img = new Uint8Array(await decrypt(b64(key), buf.slice(0, 12), buf.slice(12)));
    const avif = img[4] === 0x66 && img[5] === 0x74 && img[6] === 0x79 && img[7] === 0x70; // "ftyp": an AVIF, else a JPEG
    return URL.createObjectURL(new Blob([img], { type: avif ? "image/avif" : "image/jpeg" }));
  })();
  return photoURLs[key];
}
const figure = ([k, cap, w, h], more = "") => '<figure><a class="ph" data-k="' + esc(k) + '" style="aspect-ratio:' + w + "/" + h + '" href="#"' + more + "></a><figcaption>" + esc(cap) + "</figcaption></figure>";
// each picture is fetched as it nears the screen, and then opens full size in a new tab
function loadNear(links, gone) {
  const io = new IntersectionObserver((es) => {
    for (const e of es) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      photoURL(e.target.dataset.k, true).then((u) => { e.target.style.backgroundImage = "url(" + u + ")"; e.target.href = u; e.target.target = "_blank"; })
        .catch(() => { e.target.textContent = gone; });
    }
  }, { rootMargin: "300px" });
  for (const a of links) { io.observe(a); a.addEventListener("click", (ev) => { if (a.getAttribute("href") === "#") ev.preventDefault(); }); }
}
function showPhotos(pageEl, list) {
  if (!list || !list.length) return;
  const life = list.filter((r) => !r[5]), grave = list.filter((r) => r[5]); // grave/headstone photos are their own category
  const box = document.createElement("section");
  box.className = "gallery";
  // each group's pictures sit in a "figs" wrapper (no box of its own on a desktop; on a phone it is the swipe strip)
  box.innerHTML = (life.length ? "<h2>Photos (" + life.length + ')</h2><div class="figs">' + life.map((e) => figure(e)).join("") + "</div>" : "") +
    (grave.length ? '<h2 class="grave">Grave photos (' + grave.length + ')</h2><div class="figs grave">' + grave.map((e) => figure(e)).join("") + "</div>" : "");
  // after the life story (the first heading below the opening text that is not the story), before the rest
  const heads = [...pageEl.querySelectorAll("h2")], at = heads.find((x) => x.textContent === "Family") || heads.find((x) => x.textContent === "Sources");
  if (at) at.parentNode.insertBefore(box, at); else pageEl.appendChild(box);
  if (life.length && life[0][4]) { // a life picture of just this person: the portrait beside the name
    const a = document.createElement("a");
    a.className = "ph portrait"; a.dataset.k = life[0][0]; a.style.aspectRatio = life[0][2] + "/" + life[0][3]; a.href = "#";
    a.title = life[0][1];
    const h1 = pageEl.querySelector("h1");
    if (h1) h1.parentNode.insertBefore(a, h1); else pageEl.insertBefore(a, pageEl.firstChild);
  }
  loadNear(pageEl.querySelectorAll("a.ph"), "(photo unavailable)");
}

// Record scans (page.rc = [key, caption, w, h, source number or 0]): shown inside the numbered source they back
// (li > span#src-N), else under a "Records" heading before the sources. Same image files and decryption as photos;
// tapping one opens it full size in a new tab.
function showRecords(pageEl, list) {
  if (!list || !list.length) return;
  const fig = (e) => figure(e, ' title="Open full size"');
  const loose = [];
  for (const e of list) {
    const li = e[4] && pageEl.querySelector("#src-" + e[4]) && pageEl.querySelector("#src-" + e[4]).parentNode;
    if (!li) { loose.push(e); continue; }
    let box = li.querySelector(":scope > .gallery.recs");
    if (!box) { box = document.createElement("div"); box.className = "gallery recs"; li.appendChild(box); }
    box.insertAdjacentHTML("beforeend", fig(e));
  }
  if (loose.length) {
    const box = document.createElement("section");
    box.className = "gallery recs";
    box.innerHTML = "<h2>Records</h2>" + loose.map(fig).join("");
    const at = [...pageEl.querySelectorAll("h2")].find((x) => x.textContent === "Sources");
    if (at) at.parentNode.insertBefore(box, at); else pageEl.appendChild(box);
  }
  loadNear(pageEl.querySelectorAll(".recs a.ph"), "(scan unavailable)");
}

// Saved copies (page.pt = [[key, source number]]): the archived page text of a source, one sealed file per source in i/, fetched
// and decrypted only when the "saved copy" toggle under that numbered source is opened. Text only, set with textContent.
function showSavedCopies(pageEl, list) {
  for (const [k, n] of list || []) {
    const mark = pageEl.querySelector(typeof n === "string" ? "#sc-" + n.slice(1) : "#src-" + n), li = mark && mark.parentNode;
    if (!li || [...li.querySelectorAll(":scope > details.saved")].some((x) => x.dataset.k === k)) continue;
    const d = document.createElement("details");
    d.className = "saved";
    d.dataset.k = k;
    const more = li.querySelectorAll(":scope > details.saved").length;  // a merged duplicate's copy is another toggle on the same entry
    d.innerHTML = "<summary>saved copy" + (more ? " " + (more + 1) : "") + "</summary>";
    let loaded = false;
    d.addEventListener("toggle", async () => {
      if (!d.open || loaded) return;
      loaded = true;
      const body = document.createElement("div");
      body.className = "note";
      body.textContent = "Opening the saved copy…";
      d.appendChild(body);
      try {
        const r = await sealedFile(await photoPath(k), b64(k));
        body.remove();
        for (const [url, fetched, title, wayback, text, cut] of r.p) {
          const wrap = document.createElement("div");
          const head = document.createElement("p");
          head.className = "note";
          head.textContent = (title ? title + ". " : "") + (fetched ? "Saved " + fetched + ". " : "") + (url ? "From " + url : "");
          const pre = document.createElement("pre");
          pre.className = "savedtext";
          pre.textContent = text + (cut ? "\n[" + cut + " more characters not kept]" : "");
          wrap.append(head, pre);
          d.appendChild(wrap);
        }
      } catch (_) { body.textContent = "(saved copy unavailable)"; d.appendChild(body); loaded = false; }
    });
    li.appendChild(d);
  }
}

// The reading order of a person's page. The story and the photos come first (side by side on a wide screen); the
// evidence and the sources, the longest parts by far, are folded and stay one tap away. A reader who opens one keeps it
// open on every page (remembered on this device). A citation number opens the fold it points into.
const FOLDS = "familytree.folds";
const foldsOpen = () => { try { return JSON.parse(localStorage.getItem(FOLDS)) || {}; } catch (_) { return {}; } };
function arrange(pageEl) {
  const kids = () => [...pageEl.children];
  const isH = (e, t) => e.tagName === "H2" && e.textContent === t;
  const fold = (name, head, key, upto) => {
    const at = kids().find((e) => isH(e, name));
    if (!at) return;
    const d = document.createElement("details");
    d.className = "fold"; d.dataset.name = key; d.open = !!foldsOpen()[key];
    const s = document.createElement("summary");
    s.innerHTML = "<h2>" + esc(head) + "</h2>";
    d.appendChild(s);
    at.before(d);
    let x = at.nextElementSibling;
    at.remove();
    while (x && !upto(x)) { const next = x.nextElementSibling; d.appendChild(x); x = next; }
    d.addEventListener("toggle", () => {
      const o = foldsOpen();
      if (!!o[key] === d.open) return;
      o[key] = d.open;
      try { localStorage.setItem(FOLDS, JSON.stringify(o)); } catch (_) { /* not remembered */ }
    });
  };
  const n = pageEl.querySelectorAll('[id^="src-"]').length;
  fold("Evidence by question", "Evidence by question", "evidence", (e) => isH(e, "Sources") || e.tagName === "SECTION");
  const ev = pageEl.querySelector('details.fold[data-name="evidence"]'), line = ev && sureLine(current);
  if (line) ev.firstChild.after(line);
  fold("Sources", "Sources (" + n + ")", "sources", (e) => e.tagName === "H2" || e.tagName === "SECTION");
  // story | photos, then the rest of the reading part under the story
  const photos = pageEl.querySelector(":scope > section.gallery:not(.recs)"), start = kids().find((e) => e.tagName === "H2");
  if (photos && start && start.compareDocumentPosition(photos) & Node.DOCUMENT_POSITION_FOLLOWING) {
    const cols = document.createElement("div"), a = document.createElement("div"), b = document.createElement("div");
    cols.className = "cols"; a.className = "story"; b.className = "rest";
    start.before(cols);
    let x = cols.nextElementSibling, into = a;
    while (x && !x.matches("details.fold, section.recs")) {
      const next = x.nextElementSibling;
      if (x === photos) into = b; else into.appendChild(x);
      x = next;
    }
    cols.append(a, photos, b);
  }
  const jumps = [...pageEl.querySelectorAll("h2")].map((h) => [h, h.textContent]).filter(([, t]) => JUMPS[t.replace(/ \(\d+\)$/, "")]);
  const top = pageEl.querySelector("h1 ~ p");
  if (jumps.length < 3 || !top) return;
  const nav = document.createElement("nav");
  nav.className = "jumps"; nav.setAttribute("aria-label", "On this page");
  for (const [h, t] of jumps) {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = JUMPS[t.replace(/ \(\d+\)$/, "")] + (/ \(\d+\)$/.exec(t) || [""])[0];
    b.addEventListener("click", () => { const d = h.closest("details.fold"); if (d) d.open = true; h.scrollIntoView({ behavior: "smooth" }); });
    nav.appendChild(b);
  }
  top.after(nav);
}
const JUMPS = { "Their life": "Life story", Photos: "Photos", Family: "Family", "Family stories": "Family stories",
  "Evidence by question": "Evidence", Sources: "Sources" };
// a "How we know" item jumps to its numbered source on the same page (the hash stays #p=<id>, which routes the page)
document.addEventListener("click", (e) => {
  const a = e.target.closest("a.srcref");
  if (!a) return;
  e.preventDefault();
  const t = document.getElementById(a.dataset.src);
  for (let d = t && t.closest("details"); d; d = d.parentNode.closest("details")) d.open = true;
  if (t) { t.scrollIntoView({ behavior: "smooth", block: "center" }); const li = t.closest("li"); if (li) { li.classList.add("hit"); setTimeout(() => li.classList.remove("hit"), 2500); } }
});
