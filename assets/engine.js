/*
 * Heartbreak answer engine.
 *
 * judge(prompt, typed) decides what happens when a player presses Enter:
 *   exact      typed text (or a known alias) is a valid answer: lock it in
 *   suggest    close to exactly one answer (typo, missing word, surname only):
 *              show the correction and wait for a second Enter to confirm
 *   trap       a known wrong answer that gets its own message
 *   ambiguous  matches several answers equally well: ask for more detail
 *   none       not on the list: try again while the clock runs
 *   empty      nothing typed
 *
 * Works in the browser (window.HB.engine) and in Node (module.exports) so
 * the tests can run without a browser.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.HB = root.HB || {}; root.HB.engine = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Words that mean the same thing collapse to one token, on both sides.
  var SAME = [
    ['st', 'street', 'str', 'saint'],
    ['ave', 'avenue', 'av'],
    ['rd', 'road'],
    ['ctr', 'center', 'centre', 'cntr'],
    ['mt', 'mount', 'mtn', 'mountain'],
    ['sq', 'square'],
    ['rt', 'route', 'rte'],
    ['hwy', 'highway'],
    ['pkwy', 'parkway', 'pky'],
    ['blvd', 'boulevard'],
    ['univ', 'university'],
    ['n', 'north'], ['s', 'south'], ['e', 'east'], ['w', 'west'],
    ['i', 'interstate'],
    ['jr', 'junior'], ['sr', 'senior'],
    ['dr', 'drive', 'doctor'],
    ['ft', 'fort'],
    ['hosp', 'hospital']
  ];
  var NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
    'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen',
    'nineteen', 'twenty'];

  var CANON = Object.create(null);
  SAME.forEach(function (g) { g.forEach(function (w) { if (!(w in CANON)) CANON[w] = g[0]; }); });
  NUM.forEach(function (w, i) { CANON[w] = String(i); });
  CANON.thirty = '30'; CANON.ninety = '90';

  function tokens(raw) {
    var s = String(raw == null ? '' : raw).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
    s = s.replace(/[’‘'`´ʼ]/g, '').replace(/\./g, '').replace(/[&+]/g, ' and ');
    s = s.replace(/[^a-z0-9]+/g, ' ').trim();
    if (!s) return [];
    var t = s.split(' ').map(function (w) { return CANON[w] || w; });
    if (t.length > 1 && t[0] === 'the') t = t.slice(1);
    if (t.length > 1 && /^(ma|mass|massachusetts)$/.test(t[t.length - 1])) t = t.slice(0, -1);
    return t;
  }

  function deplural(w) {
    return w.length > 3 && w.charAt(w.length - 1) === 's' && w.charAt(w.length - 2) !== 's' ? w.slice(0, -1) : w;
  }

  // Generic words: never enough on their own to identify an answer.
  var STOP = new Set();
  ('the of and at in on a an newton park pond lake brook river hill school st ave rd ctr college univ high ' +
    'middle elementary academy field club country golf house hall library church temple station sq ' +
    'n s e w upper lower falls reservoir woods garden playground conservation area reservation memorial ' +
    'green corner village mt rt i boston ma mass massachusetts junior jr sr new old great little big')
    .split(' ').forEach(function (w) { tokens(w).forEach(function (t) { STOP.add(t); STOP.add(deplural(t)); }); });

  function forms(raw, strip) {
    var t = tokens(raw);
    var dp = t.map(deplural);
    var f = { tokens: t, compact: t.join(''), dp: dp.join(''), stripped: '' };
    if (strip && strip.size) {
      var kept = dp.filter(function (w) { return !strip.has(w); });
      if (kept.length && kept.length < dp.length) f.stripped = kept.join('');
    }
    return f;
  }

  // Optimal string alignment distance (Levenshtein plus adjacent swaps), with an early exit.
  function distance(a, b, max) {
    var al = a.length, bl = b.length;
    if (a === b) return 0;
    if (Math.abs(al - bl) > max) return max + 1;
    var pp = null, p = new Array(bl + 1), c = new Array(bl + 1), j, i;
    for (j = 0; j <= bl; j++) p[j] = j;
    for (i = 1; i <= al; i++) {
      c[0] = i;
      var low = i;
      for (j = 1; j <= bl; j++) {
        var cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
        var v = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + cost);
        if (i > 1 && j > 1 && a.charCodeAt(i - 1) === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) {
          v = Math.min(v, pp[j - 2] + 1);
        }
        c[j] = v;
        if (v < low) low = v;
      }
      if (low > max) return max + 1;
      var tmp = pp || new Array(bl + 1);
      pp = p; p = c; c = tmp;
    }
    return p[bl];
  }

  // How many typos we forgive, by length of what was typed.
  function allowance(len) { return len <= 3 ? 0 : len <= 5 ? 1 : len <= 9 ? 2 : 3; }

  var TIER_ORDER = { P: 0, D: 1, B: 2, Q: 3, E: 4, R: 5 };

  var cache = typeof WeakMap === 'function' ? new WeakMap() : null;

  function index(prompt) {
    var hit = cache && cache.get(prompt);
    if (hit) return hit;
    var strip = new Set();
    (prompt.strip || []).forEach(function (w) { tokens(w).forEach(function (t) { strip.add(deplural(t)); }); });
    var answers = (prompt.a || []).map(function (row, i) {
      return { i: i, name: row[0], tier: row[1], aliases: row[2] || [], note: row[3] || '' };
    });
    var exact = new Map();
    var loose = new Map(); // keys with generic words stripped; -1 when two answers share one
    var collisions = [];
    answers.forEach(function (a) {
      var full = new Set(), stripped = new Set(), words = new Set();
      [a.name].concat(a.aliases).forEach(function (label) {
        var f = forms(label, strip);
        [f.compact, f.dp].forEach(function (k) { if (k) full.add(k); });
        if (f.stripped) stripped.add(f.stripped);
        f.tokens.forEach(function (w) {
          var d = deplural(w);
          if (!STOP.has(d) && !strip.has(d) && d.length >= 3) words.add(d);
        });
      });
      a.keys = Array.from(new Set(Array.from(full).concat(Array.from(stripped))));
      a.words = Array.from(words);
      full.forEach(function (k) {
        var prev = exact.get(k);
        if (prev !== undefined && prev !== a.i) collisions.push({ key: k, a: answers[prev].name, b: a.name });
        else exact.set(k, a.i);
      });
      stripped.forEach(function (k) {
        var prev = loose.get(k);
        loose.set(k, prev !== undefined && prev !== a.i ? -1 : a.i);
      });
    });
    var traps = new Map();
    Object.keys(prompt.traps || {}).forEach(function (label) {
      var f = forms(label, strip);
      [f.compact, f.dp, f.stripped].forEach(function (k) { if (k && !exact.has(k)) traps.set(k, prompt.traps[label]); });
    });
    var idx = { answers: answers, exact: exact, loose: loose, traps: traps, strip: strip, collisions: collisions };
    if (cache) cache.set(prompt, idx);
    return idx;
  }

  function better(x, y) {
    if (!y) return true;
    if (x.d !== y.d) return x.d < y.d;
    if (x.gap !== y.gap) return x.gap < y.gap;
    return TIER_ORDER[x.a.tier] < TIER_ORDER[y.a.tier];
  }

  function judge(prompt, raw) {
    var idx = index(prompt);
    var f = forms(raw, idx.strip);
    if (!f.compact) return { kind: 'empty' };
    var looks = [f.compact, f.dp, f.stripped].filter(Boolean);
    var k, n;

    for (n = 0; n < looks.length; n++) {
      k = looks[n];
      if (idx.exact.has(k)) return { kind: 'exact', answer: idx.answers[idx.exact.get(k)] };
    }
    for (n = 0; n < looks.length; n++) {
      k = looks[n];
      if (idx.traps.has(k)) return { kind: 'trap', message: idx.traps.get(k) };
    }
    // Names with the generic word left off ("Cabot" for Cabot Elementary School).
    for (n = 0; n < looks.length; n++) {
      var hit = idx.loose.get(looks[n]);
      if (hit !== undefined && hit !== -1) return { kind: 'exact', answer: idx.answers[hit] };
    }

    // 1. Typo against a whole name or alias.
    var max = allowance(f.compact.length);
    var best = null;
    if (max > 0) {
      idx.answers.forEach(function (a) {
        a.keys.forEach(function (key) {
          looks.forEach(function (look) {
            var d = distance(look, key, max);
            if (d > max) return;
            if (d > 1 && key.charAt(0) !== look.charAt(0)) return;
            var cand = { a: a, d: d, gap: Math.abs(key.length - look.length) };
            if (better(cand, best)) best = cand;
          });
        });
      });
      if (best) return { kind: 'suggest', answer: best.a, via: 'typo' };
    }

    // 2. Distinctive words: "Krasinski" for John Krasinski, "Cold Spring" for Cold Spring Park.
    var dp = f.tokens.map(deplural);
    var content = dp.filter(function (w) { return !STOP.has(w) && !idx.strip.has(w) && w.length >= 3; });
    if (!content.length) return { kind: 'none' };
    var found = [];
    idx.answers.forEach(function (a) {
      var total = 0;
      var ok = content.every(function (w) {
        var lim = w.length >= 5 ? 1 : 0;
        var bestD = lim + 1;
        a.words.forEach(function (aw) {
          var d = distance(w, aw, lim);
          if (d < bestD && (d === 0 || aw.charAt(0) === w.charAt(0))) bestD = d;
        });
        total += bestD;
        return bestD <= lim;
      });
      if (ok) found.push({ a: a, d: total, gap: Math.abs(a.words.length - content.length) });
    });
    if (!found.length) return { kind: 'none' };
    found.sort(function (x, y) { return better(x, y) ? -1 : better(y, x) ? 1 : 0; });
    var tied = found.filter(function (c) { return c.d === found[0].d && c.gap === found[0].gap; });
    if (tied.length > 2) return { kind: 'ambiguous', count: found.length };
    return { kind: 'suggest', answer: found[0].a, via: 'partial' };
  }

  function answers(prompt) { return index(prompt).answers; }

  function validate(prompt) {
    var problems = [];
    var idx = index(prompt);
    if (!prompt.id) problems.push('missing id');
    if (!prompt.q) problems.push(prompt.id + ': missing question text');
    idx.answers.forEach(function (a) {
      if (!(a.tier in TIER_ORDER)) problems.push(prompt.id + ': bad tier "' + a.tier + '" on ' + a.name);
    });
    idx.collisions.forEach(function (c) {
      problems.push(prompt.id + ': "' + c.a + '" and "' + c.b + '" share the key "' + c.key + '"');
    });
    var gems = idx.answers.filter(function (a) { return a.tier === 'R' || a.tier === 'E'; });
    if (!gems.length) problems.push(prompt.id + ': needs at least one E or R answer');
    return problems;
  }

  return { judge: judge, answers: answers, validate: validate, tokens: tokens, distance: distance, allowance: allowance };
});
