/*
 * Which seven questions run on which day.
 *
 * Day 1 is EPOCH in Newton's time zone, so everyone gets the same run and
 * a new one starts at midnight Eastern. The bank is dealt out as a series of
 * seeded shuffles, so a question doesn't come back until the rest of the
 * bank has had a turn, and two questions in the same group never share a day.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else { root.HB = root.HB || {}; root.HB.schedule = api; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var EPOCH = [2026, 12, 1];
  var PER_RUN = 7;
  var ZONE = 'America/New_York';

  function hash(str) {
    var h = 1779033703 ^ str.length;
    for (var i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^ (h >>> 16)) >>> 0;
  }

  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(list, rand) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  var partsFmt = null;
  function nyParts(date) {
    if (!partsFmt) {
      partsFmt = new Intl.DateTimeFormat('en-US', {
        timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
      });
    }
    var o = {};
    partsFmt.formatToParts(date || new Date()).forEach(function (p) { o[p.type] = p.value; });
    return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour % 24, mi: +o.minute, s: +o.second };
  }

  function dayOf(y, m, d) {
    return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(EPOCH[0], EPOCH[1] - 1, EPOCH[2])) / 864e5) + 1;
  }

  function today(now) {
    var p = nyParts(now);
    return Math.max(1, dayOf(p.y, p.m, p.d));
  }

  // A Date at noon UTC on that day, for labels only.
  function dateOf(day) {
    return new Date(Date.UTC(EPOCH[0], EPOCH[1] - 1, EPOCH[2] + (day - 1), 12));
  }

  function msToMidnight(now) {
    var n = now || new Date();
    var p = nyParts(n);
    var left = (86400 - (p.h * 3600 + p.mi * 60 + p.s)) * 1000 - n.getMilliseconds();
    return Math.max(1000, left);
  }

  function groupOf(p) { return p.group || p.id; }

  // Deal one run from the front of the queue, skipping questions that clash
  // with a group already chosen or that ran too recently. Returns null if the
  // queue can't fill a run under those rules.
  function attempt(queue, byId, refill, blocked) {
    var q = queue.slice(), chosen = [], groups = new Set(), skipped = [], refills = 0;
    while (chosen.length < PER_RUN) {
      if (!q.length) {
        if (refills++ > 2) return null;
        q = refill();
      }
      var id = q.shift();
      var p = byId.get(id);
      if (!p) continue;
      if (chosen.indexOf(id) !== -1 || groups.has(groupOf(p)) || blocked.has(id)) { skipped.push(id); continue; }
      chosen.push(id);
      groups.add(groupOf(p));
    }
    return { chosen: chosen, rest: skipped.concat(q) };
  }

  // Hand-picked days. Day 1 is everyone's first run, so it gets the classics.
  var PINS = {
    1: ['villages', 'publicschools', 'stations', 'landmarks', 'people', 'course', 'newtons']
  };

  var memo = { sig: '', days: [], queue: [], cycle: 0 };

  function daily(bank, day) {
    var ids = bank.map(function (p) { return p.id; });
    var sig = ids.join('|');
    if (memo.sig !== sig) memo = { sig: sig, days: [], queue: [], cycle: 0 };
    var byId = new Map(bank.map(function (p) { return [p.id, p]; }));
    var refill = function () { return shuffle(ids, rng(hash('heartbreak-cycle-' + memo.cycle++))); };
    while (memo.days.length < day) {
      var d = memo.days.length;
      var pin = (PINS[d + 1] || []).filter(function (id) { return byId.has(id); });
      if (pin.length === PER_RUN) {
        if (!memo.queue.length) memo.queue = refill();
        memo.queue = memo.queue.filter(function (id) { return pin.indexOf(id) === -1; });
        memo.days.push(pin);
        continue;
      }
      var last = memo.days[d - 1] || [], before = memo.days[d - 2] || [];
      var r = attempt(memo.queue, byId, refill, new Set(last.concat(before))) ||
        attempt(memo.queue, byId, refill, new Set(last)) ||
        attempt(memo.queue, byId, refill, new Set());
      memo.queue = r.rest;
      memo.days.push(r.chosen);
    }
    return memo.days[day - 1].slice();
  }

  function endless(bank, n) {
    var ids = bank.map(function (p) { return p.id; });
    var byId = new Map(bank.map(function (p) { return [p.id, p]; }));
    var k = 0;
    var refill = function () { return shuffle(ids, rng(hash('heartbreak-endless-' + n + '-' + k++))); };
    return attempt(refill(), byId, refill, new Set()).chosen;
  }

  // Each time a question runs, one of its deepest answers is that run's course record.
  function recordFor(prompt, runKey) {
    var rows = prompt.a || [];
    var pool = [];
    rows.forEach(function (r) { if (r[1] === 'R') pool.push(r[0]); });
    if (!pool.length) rows.forEach(function (r) { if (r[1] === 'E') pool.push(r[0]); });
    if (!pool.length) return null;
    return pool[hash(runKey + '|' + prompt.id) % pool.length];
  }

  return {
    PER_RUN: PER_RUN, EPOCH: EPOCH, hash: hash, rng: rng, shuffle: shuffle,
    today: today, dateOf: dateOf, msToMidnight: msToMidnight, nyParts: nyParts, dayOf: dayOf,
    daily: daily, endless: endless, recordFor: recordFor
  };
});
