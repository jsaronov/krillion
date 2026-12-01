/*
 * Saved runs, stats and settings in localStorage, with an in-memory fallback
 * for private windows and sandboxes where storage throws.
 */
(function (root) {
  'use strict';
  var NS = 'heartbreak:v1:';
  var mem = Object.create(null);
  var ls = null;
  try {
    ls = root.localStorage;
    ls.setItem(NS + 'probe', '1');
    ls.removeItem(NS + 'probe');
  } catch (e) { ls = null; }

  function get(key, fallback) {
    var raw = null;
    try { raw = ls ? ls.getItem(NS + key) : null; } catch (e) { raw = null; }
    if (raw == null && key in mem) raw = mem[key];
    if (raw == null) return fallback;
    try { return JSON.parse(raw); } catch (e) { return fallback; }
  }

  function set(key, value) {
    var raw = JSON.stringify(value);
    mem[key] = raw;
    try { if (ls) ls.setItem(NS + key, raw); } catch (e) { /* memory copy is enough */ }
  }

  function emptyStats() {
    return { played: 0, total: 0, best: 0, streak: 0, maxStreak: 0, lastDay: 0, tiers: {} };
  }

  // Called once when a daily run (on its own day) or an archive run finishes.
  function recordDaily(run) {
    var s = get('stats', emptyStats());
    if (s.counted && s.counted.indexOf(run.n) !== -1) return s;
    s.counted = (s.counted || []).concat(run.n).slice(-400);
    s.played += 1;
    s.total += run.score;
    s.best = Math.max(s.best, run.score);
    run.results.forEach(function (r) { s.tiers[r.tier] = (s.tiers[r.tier] || 0) + 1; });
    if (run.onTime) {
      s.streak = s.lastDay === run.n - 1 ? s.streak + 1 : 1;
      s.lastDay = run.n;
      s.maxStreak = Math.max(s.maxStreak, s.streak);
    }
    set('stats', s);
    return s;
  }

  function stats(today) {
    var s = get('stats', emptyStats());
    var live = s.lastDay >= today - 1 ? s.streak : 0;
    return {
      played: s.played,
      best: s.best,
      average: s.played ? Math.round(s.total / s.played) : 0,
      streak: live,
      maxStreak: s.maxStreak,
      tiers: s.tiers
    };
  }

  root.HB = root.HB || {};
  root.HB.store = { get: get, set: set, recordDaily: recordDaily, stats: stats, persistent: !!ls };
})(typeof self !== 'undefined' ? self : this);
