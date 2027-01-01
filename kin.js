// How one person is related to another, in words: "Your great-grandmother", "Wife of Sam's son.", "Your aunt's partner".
// Pure functions of the reader's index (idx = {id: {n, x: sex, fa, mo, fams: [[spouse, [kids], couple type?], ...]}}), so the page, the
// search results, the chart and the tests all word a tie the same way. A couple's type is the third member of its row and is
// left off an ordinary marriage: 1 = partners (never married), 2 = a former spouse (divorced). fa and mo are the parents by birth, so
// whatever follows them follows blood; a card's op = [[id, kind], ...] holds the other parents: 1 adopted, 2 step, 3 foster, 4 guardian
// (family_tree/parent_kind.py decides them). Exposes window.Kin.
"use strict";
(function () {
  const PARTNER = 1, FORMER = 2;
  const ADOPTED = 1, STEP = 2, FOSTER = 3, GUARDIAN = 4;
  const bySex = (sex, m, f, n) => (sex === "M" ? m : sex === "F" ? f : n);
  const real = (I, x) => !!x && x !== "?" && !!I[x];
  const { first } = typeof Viz !== "undefined" ? Viz : require("./viz_kit.js");

  // the word for the person on the far side of a couple: "husband", "wife" or "spouse"; "former ..." after a divorce; "partner" when never married
  function word(type, sex) {
    if (type === PARTNER) return "partner";
    const w = sex === "M" ? "husband" : sex === "F" ? "wife" : "spouse";
    return type === FORMER ? "former " + w : w;
  }
  // the couple type between a and b (0 for an ordinary marriage or when they are not a couple)
  function type(I, a, b) {
    const f = I[a] && (I[a].fams || []).find((x) => x[0] === b);
    return (f && f[2]) || 0;
  }

  // the kind of the tie child -> parent when it is not by birth (ADOPTED, STEP, FOSTER, GUARDIAN), else 0
  function linkKind(I, child, parent) {
    const o = I[child] && (I[child].op || []).find((x) => x[0] === parent);
    return (o && o[1]) || 0;
  }
  // "adoptive father", "stepmother", "foster parent", "guardian"; "father" for a birth tie
  function parentWord(kind, sex) {
    return kind === GUARDIAN ? "guardian" : ["", "adoptive ", "step", "foster "][kind || 0] + bySex(sex, "father", "mother", "parent");
  }
  // "adopted son", "stepdaughter", "foster child", "ward"; "son" for a birth tie
  function childWord(kind, sex) {
    return kind === GUARDIAN ? "ward" : ["", "adopted ", "step", "foster "][kind || 0] + bySex(sex, "son", "daughter", "child");
  }
  // true when both people's two parents by birth are known and exactly one is shared. An empty parent is not evidence, and a parent this
  // reader may not see ("?") on both sides may be the same person, so neither says half.
  function half(I, a, b) {
    const A = I[a], B = I[b];
    if (!A || !B || !A.fa || !A.mo || !B.fa || !B.mo) return false;
    const same = (x, y) => x !== "?" && x === y, differ = (x, y) => x !== y; // "?" beside a name is somebody else: a named parent is in this index
    return (same(A.fa, B.fa) && differ(A.mo, B.mo)) || (same(A.mo, B.mo) && differ(A.fa, B.fa));
  }
  // what makes two people brothers or sisters when it is not blood: [word, the shared parent] for a parent of one who is the other's by
  // marriage, adoption or fostering ("stepbrother", "adoptive sister"), else null
  function madeSiblings(I, a, b) {
    const par = (x) => [[I[x].fa, 0], [I[x].mo, 0], ...(I[x].op || [])].filter((p) => real(I, p[0]));
    const got = [];
    for (const [p, k] of par(a)) for (const [q, l] of par(b)) if (p === q && (k || l) && k !== GUARDIAN && l !== GUARDIAN) got.push([k === STEP || l === STEP ? STEP : k === FOSTER || l === FOSTER ? FOSTER : ADOPTED, p]);
    if (!got.length) return null;
    const [k, p] = got.find((g) => g[0] === STEP) || got[0];
    return [["", "adoptive ", "step", "foster "][k] + bySex(I[b].x, "brother", "sister", k === STEP ? "sibling" : "brother or sister"), p];
  }
  // how a brother or sister in the same household is worded when "brother" alone would say too much; "" otherwise
  function siblingWord(I, a, b) {
    if (half(I, a, b)) return bySex(I[b].x, "half-brother", "half-sister", "half-brother or half-sister");
    if ([I[a].fa, I[a].mo].some((p) => p && p !== "?" && (p === I[b].fa || p === I[b].mo))) return "";
    return (madeSiblings(I, a, b) || [""])[0];
  }
  // the parents a chart draws above someone, [[id or "?", kind]]: the two by birth, and in the place of one the tree lacks an adoptive, foster
  // or other parent it holds, marked with the kind
  function household(I, x) {
    const c = I[x], slot = [c.fa ? [c.fa, 0] : null, c.mo ? [c.mo, 0] : null];
    for (const o of c.op || []) {
      const sex = real(I, o[0]) ? I[o[0]].x : "", i = sex === "M" ? 0 : sex === "F" ? 1 : slot[0] ? 1 : 0;
      if (!slot[i]) slot[i] = o;
    }
    return slot.filter((s) => s);
  }

  // How `from` and `to` are related, with the route that relation follows, so the label and the breadcrumb under it
  // always describe the same tie: {r: [steps up from `from`, steps down to the blood relative], s: the spouse on the
  // `to` end ("Your aunt's husband"), f: the spouse on the `from` end ("Your wife's father"), path: ids from..to}.
  // A tie by marriage of a parent, adoption, fostering or guardianship has its own word instead: {w: "stepfather", r: null, path}; one that
  // runs through an adoption further off is {r, path, ad: true}. null when no tie is found.
  function of(I, from, to) {
    if (!I[from] || !I[to]) return null;
    const kUp = linkKind(I, from, to), kDown = linkKind(I, to, from);
    if (kUp || kDown) {
      const kid = kUp ? from : to, par = kUp ? to : from;
      const via = [I[kid].fa, I[kid].mo].find((p) => real(I, p) && I[p].fams.some((f) => f[0] === par)); // a step-parent is reached over the parent they married
      const path = (kUp || kDown) === STEP && via ? [kid, via, par] : [kid, par];
      return { w: kUp ? parentWord(kUp, I[to].x) : childWord(kDown, I[to].x), r: null, path: kUp ? path : path.reverse() };
    }
    const up = (start, ad) => { // each ancestor: [generations up, the child it was reached from]
      const d = new Map([[start, [0, null]]]), q = [start];
      while (q.length) {
        const x = q.shift();
        for (const p of [I[x].fa, I[x].mo, ...(ad ? (I[x].op || []).filter((o) => o[1] === ADOPTED).map((o) => o[0]) : [])]) if (real(I, p) && !d.has(p)) { d.set(p, [d.get(x)[0] + 1, x]); q.push(p); }
      }
      return d;
    };
    const line = (A, x) => { const out = []; for (let y = x; y !== null; y = A.get(y)[1]) out.push(y); return out; }; // x down to the start
    const over = (a0, b0, ad) => {
      const A = up(a0, ad), B = up(b0, ad);
      let best = null;
      for (const [x, [a]] of A) if (B.has(x) && (!best || a + B.get(x)[0] < best.r[0] + best.r[1])) best = { r: [a, B.get(x)[0]], x };
      return best && { r: best.r, path: line(A, best.x).reverse().concat(line(B, best.x).slice(1)), ad };
    };
    const blood = (a0, b0) => over(a0, b0, false) || over(a0, b0, true); // by blood when there is any; else counting an adoption as a birth
    const sps = (x) => I[x].fams.map((f) => f[0]).filter((s) => s && s !== "?" && I[s]);
    const r = blood(from, to);
    if (r && !r.ad) return r;
    const made = madeSiblings(I, from, to);
    if (made) return { w: made[0], r: null, path: [from, made[1], to] };
    if (r) return r;
    if (sps(from).includes(to)) return { r: null, path: [from, to] };
    for (const s of sps(to)) { const r2 = blood(from, s); if (r2) return { r: r2.r, s, path: r2.path.concat([to]) }; }
    for (const f of sps(from)) { const r3 = blood(f, to); if (r3) return { r: r3.r, f, path: [from].concat(r3.path) }; }
    return null;
  }

  // true when a chain of parents, children and couples joins the two: blood ties and marriages, any number of them
  function joined(I, from, to) {
    const seen = new Set([from]), q = [from], link = new Map();
    const tie = (a, b) => { if (b && b !== "?" && I[b]) { (link.get(a) || link.set(a, []).get(a)).push(b); (link.get(b) || link.set(b, []).get(b)).push(a); } };
    for (const x of Object.keys(I)) {
      tie(x, I[x].fa); tie(x, I[x].mo);
      for (const o of I[x].op || []) tie(x, o[0]);
      for (const f of I[x].fams) { tie(x, f[0]); for (const c of f[1] || []) tie(x, c); }
    }
    while (q.length) for (const y of link.get(q.shift()) || []) if (!seen.has(y)) { seen.add(y); q.push(y); }
    return seen.has(to);
  }

  // how the person a share link was made for is related to `to`: "<First>'s father.", "Wife of <First>'s son.";
  // "" for themselves; undefined when no tie is found (the page keeps its own wording). Someone joined only through
  // several marriages is "Your relative by marriage".
  // With `you` set it is the reader's own phrase for `to`, no name and no full stop: "Your great-grandmother",
  // "Your aunt's husband", "Your wife's father", "Your partner".
  function sentence(I, from, to, you) {
    if (from === to) return "";
    const H = you ? "Your" : first(I[from].n) + "'s", end = you ? "" : ".";
    const great = (n) => (n === 1 ? "great-" : n + "x great-");
    // a and b are the steps up and down, x and y the two blood relatives they were counted between
    const term = (a, b, x, y) => {
      const sex = I[y].x, halfs = a === 1 && b === 1 && half(I, x, y);
      if (halfs) return siblingWord(I, x, y);
      const w = (m, f, n) => (sex === "M" ? m : sex === "F" ? f : n);
      if (b === 0) return (a === 1 ? "" : a === 2 ? "grand" : great(a - 2) + "grand") + w("father", "mother", "parent");
      if (a === 0) return b === 1 ? w("son", "daughter", "child") : (b === 2 ? "" : great(b - 2)) + w("grandson", "granddaughter", "grandchild");
      if (a === 1 && b === 1) return w("brother", "sister", "brother or sister");
      if (a === 1) return (b === 2 ? "" : b === 3 ? "grand-" : great(b - 3) + "grand-") + w("nephew", "niece", "nephew or niece");
      if (b === 1) return (a === 2 ? "" : great(a - 2)) + w("uncle", "aunt", "uncle or aunt");
      const deg = Math.min(a, b) - 1, rem = Math.abs(a - b);
      return (["", "first", "second", "third", "fourth", "fifth"][deg] || deg + "th") + " cousin" +
        (rem ? " " + (["", "once", "twice", "three times"][rem] || rem + " times") + " removed" : "");
    };
    const k = of(I, from, to);
    // joined only through more than one marriage (no blood tie, no single in-law step): say that it is by marriage
    if (!k) return I[from] && I[to] && joined(I, from, to) ? H + " relative by marriage" + end : undefined;
    if (k.f && !you) return undefined; // a spouse's own relatives are only worded for the reader
    if (k.w) return H + " " + k.w + end;
    if (!k.r) return H + " " + word(type(I, from, to), I[to].x) + end;
    if (k.s) {
      const w = word(type(I, k.s, to), I[to].x), t = term(k.r[0], k.r[1], from, k.s);
      return you ? H + " " + t + "'s " + w : w[0].toUpperCase() + w.slice(1) + " of " + H + " " + t + ".";
    }
    if (k.f) return H + " " + word(type(I, from, k.f), I[k.f].x) + "'s " + term(k.r[0], k.r[1], k.f, to); // "Your wife's father"
    return H + " " + term(k.r[0], k.r[1], from, to) + (k.ad ? " by adoption" : "") + end;
  }

  // how sure each step of a path is: 1 and 2 a record says so, 3 likely, 4 the family's word, 5 records disagree, 6 only the tree says so
  // (the words of page_evidence.LEVELS, in their order, by link_sure.py); 0 for a step that is no birth tie. weak: the step least sure, the first
  // from home when several are (tied), or -1 when every one is sure
  function sure(I, path) {
    const up = (c, p) => linkKind(I, c, p) ? 0 : I[c].fa === p ? I[c].ls >> 3 : I[c].mo === p ? I[c].ls & 7 : 0;
    const steps = path.slice(1).map((b, i) => up(path[i], b) || up(b, path[i])), worst = Math.max(0, ...steps);
    return { steps, weak: worst > 2 ? steps.indexOf(worst) : -1, tied: steps.filter((s) => s === worst).length > 1 };
  }

  const api = { PARTNER, FORMER, word, type, linkKind, sure, parentWord, childWord, siblingWord, household, of, sentence };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else window.Kin = api;
})();
