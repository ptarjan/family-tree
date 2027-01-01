// The few helpers every chart needs, written once (index.html loads this before the charts). A chart takes them with
//   const { esc } = typeof Viz !== "undefined" ? Viz : require("./viz_kit.js");
// so the same line works in the page and under node, where the tests load one chart at a time.
"use strict";
const Viz = (function () {
  const MARKS = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => MARKS[c]);  // for text and for quoted attributes of either kind
  const num = (n) => n.toLocaleString("en-CA");
  const plural = (n, one, many) => num(n) + " " + (n === 1 ? one : many);
  const dec = (y) => Math.floor(y / 10) * 10;  // the decade a year is in
  const fold = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();  // for matching names without accents
  const first = (n) => String(n || "").split(/[ ,]/)[0];  // a given name
  // two fingers on the screen (a Map of pointer id -> [x, y]): the middle between them and how far apart they are
  const pinch = (down) => { const [[ax, ay], [bx, by]] = [...down.values()]; return { x: (ax + bx) / 2, y: (ay + by) / 2, d: Math.hypot(ax - bx, ay - by) }; };
  // A card's dates line as a reader sees it, the word spelled out ("bef. 1850" -> "before 1850", "c. 1850" -> "about 1850"), as
  // say_date() does for the pages (tree_names.py). The card data and the small chart boxes stay short: charts read years from it.
  const DATE_WORDS = { bef: "before", aft: "after", abt: "about", c: "about", ca: "about", bet: "between", est: "estimated", cal: "worked out as" };
  const DATE_SHORT = /\b(bef|aft|abt|bet|est|cal|ca|c(?=\.))\.?(?=\s*(?:\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b))/gi;
  const sayDates = (d) => String(d || "").replace(DATE_SHORT, (_, w) => DATE_WORDS[w.toLowerCase()]);
  const api = { esc, num, plural, dec, fold, first, pinch, sayDates };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
