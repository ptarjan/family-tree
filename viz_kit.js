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
  const api = { esc, num, plural, dec, fold };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
