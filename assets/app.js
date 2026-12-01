/* Heartbreak: screens, runs, the clock and the course drawing. */
(function () {
  'use strict';

  var HB = window.HB;
  var engine = HB.engine, schedule = HB.schedule, store = HB.store, sound = HB.sound;
  var BANK = HB.PROMPTS;
  var BY_ID = {};
  BANK.forEach(function (p) { BY_ID[p.id] = p; });

  var SECONDS = 25;
  var START_MILE = 16;
  var PER_MILE = 140;
  var MAX = 700;
  var RUN_LEN = schedule.PER_RUN;

  var TIERS = {
    P: { name: 'The pack', pts: 10, mark: '⬜', blurb: 'Most of the field went this way.' },
    D: { name: 'Drafting', pts: 15, mark: '🟫', blurb: 'Felt like a breakaway. Half the field was right on your shoulder.' },
    B: { name: 'Breakaway', pts: 30, mark: '🟩', blurb: 'You pulled clear of the pack.' },
    Q: { name: 'Qualifier', pts: 60, mark: '🟦', blurb: 'A Boston-qualifying answer.' },
    E: { name: 'Elite', pts: 85, mark: '🟪', blurb: 'Front of the field. Hardly anyone up here.' },
    R: { name: 'Course record', pts: 100, mark: '🟨', blurb: 'The one we were hoping someone would find.' },
    W: { name: 'Hit the wall', pts: 0, mark: '⬛', blurb: 'Out of time. It happens to everyone around mile 20.' }
  };
  var LADDER = ['P', 'D', 'B', 'Q', 'E', 'R'];

  // Where a score leaves you on the course (mile = 16 + score / 140).
  var SPOTS = [
    [21.0, 'over the top of Heartbreak Hill'],
    [20.0, 'climbing Heartbreak Hill'],
    [19.2, 'past City Hall and the Johnny Kelley statue'],
    [17.4, 'around the firehouse turn onto Comm Ave'],
    [16.6, 'over Route 128'],
    [16.0, 'by the Charles in Lower Falls']
  ];
  // A smoothed profile of the four Newton hills: [mile, feet above sea level].
  var PROFILE = [[15.7, 150], [16.0, 60], [16.55, 131], [17.0, 118], [17.4, 110], [17.9, 177], [18.6, 152],
    [19.15, 140], [19.6, 198], [19.95, 150], [20.9, 238], [21.0, 236], [21.3, 226]];
  var MARKS = [
    { mi: 16.0, label: 'Lower Falls', narrow: true },
    { mi: 16.55, label: 'Route 128' },
    { mi: 17.4, label: 'Firehouse turn', narrow: true },
    { mi: 19.2, label: 'City Hall' },
    { mi: 19.95, label: 'Centre St' },
    { mi: 20.9, label: 'Heartbreak Hill', narrow: true }
  ];

  var $ = function (id) { return document.getElementById(id); };
  var els = {};
  ['home', 'game', 'results', 'archive', 'bibNum', 'bibDate', 'bibStamp', 'startBtn', 'homeStatus', 'hudMile',
    'hudScore', 'pips', 'qCount', 'qTag', 'qText', 'form', 'clock', 'clockNum', 'answer', 'goBtn', 'paceBar', 'msg',
    'result', 'resTier', 'resPts', 'resAnswer', 'resBlurb', 'resNote', 'nextBtn', 'ladder', 'sumKicker', 'sumTitle',
    'sumScore', 'shareBtn', 'shareMsg', 'shareText', 'stats', 'nextRun', 'sumLinks', 'splitList', 'dayList',
    'courseSvg', 'how', 'tierRows', 'soundBtn', 'navArchive', 'navTraining'].forEach(function (id) { els[id] = $(id); });

  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

  var state = {
    screen: 'home', run: null, prompt: null, record: null, phase: 'idle', deadline: 0, raf: 0,
    lastSec: SECONDS, suggested: null, timers: [], shownScore: 0, today: schedule.today(), tick: 0,
    mile: START_MILE, drawnMile: START_MILE, mileAnim: 0
  };

  /* ---------- small helpers ---------- */

  function later(ms, fn) { var t = setTimeout(fn, ms); state.timers.push(t); return t; }
  function clearTimers() { state.timers.forEach(clearTimeout); state.timers = []; }
  function mileOf(score) { return START_MILE + score / PER_MILE; }
  function fmtMile(m) { return (Math.floor(m * 10 + 1e-9) / 10).toFixed(1); }
  function pad3(n) { return n < 10 ? '00' + n : n < 100 ? '0' + n : String(n); }
  function spot(m) { for (var i = 0; i < SPOTS.length; i++) if (m >= SPOTS[i][0] - 1e-9) return SPOTS[i][1]; return SPOTS[SPOTS.length - 1][1]; }
  function total(run) { return run.results.reduce(function (s, r) { return s + (r.pts || 0); }, 0); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

  var DATE_LONG = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  var DATE_SHORT = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  var DATE_TILE = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

  function clockText(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h + ':' + (m < 10 ? '0' : '') + m + ':' + (sec < 10 ? '0' : '') + sec;
  }

  function save(run) { store.set('run:' + run.key, run); }
  function load(key) { var r = store.get('run:' + key, null); return r && Array.isArray(r.ids) && Array.isArray(r.results) ? r : null; }

  function setHash(h, replace) {
    var url = h ? '#' + h : location.pathname + location.search;
    try { history[replace ? 'replaceState' : 'pushState'](null, '', url); } catch (e) { /* sandboxed */ }
  }

  /* ---------- screens ---------- */

  function show(name) {
    if (state.screen === 'game' && name !== 'game') { stopClock(); clearTimers(); state.phase = 'idle'; }
    state.screen = name;
    ['home', 'game', 'results', 'archive'].forEach(function (s) { els[s].hidden = s !== name; });
    document.body.classList.toggle('playing', name === 'game');
    document.body.classList.toggle('reviewing', name === 'results');
    els.navArchive.setAttribute('aria-current', name === 'archive' ? 'page' : 'false');
    var training = state.run && state.run.kind === 'training' && (name === 'game' || name === 'results');
    els.navTraining.setAttribute('aria-current', training ? 'page' : 'false');
    window.scrollTo(0, 0);
  }

  function showHome() {
    show('home');
    state.run = null;
    var t = schedule.today();
    state.today = t;
    els.bibNum.textContent = pad3(t);
    els.bibDate.textContent = DATE_SHORT.format(schedule.dateOf(t));
    var run = load('day-' + t);
    var done = run && run.finished;
    els.bibStamp.hidden = !done;
    if (done) {
      els.bibStamp.textContent = 'Finished ' + run.score;
      els.startBtn.textContent = "See today's results";
      els.homeStatus.textContent = 'You reached mile ' + fmtMile(mileOf(run.score)) + ' today. The next run starts at midnight.';
    } else if (run && run.results.length) {
      els.startBtn.textContent = "Resume today's run";
      els.homeStatus.textContent = 'Question ' + Math.min(RUN_LEN, run.results.length + 1) + ' of ' + RUN_LEN + ' is next.';
    } else {
      els.startBtn.textContent = "Start today's run";
      els.homeStatus.textContent = 'Day ' + t + ' is ' + DATE_LONG.format(schedule.dateOf(t)) + '.';
    }
    moveRunner(done ? mileOf(run.score) : START_MILE, true);
  }

  /* ---------- runs ---------- */

  function freshRun(kind, n) {
    var ids = kind === 'training' ? schedule.endless(BANK, n) : schedule.daily(BANK, n);
    return { key: kind + '-' + n, kind: kind, n: n, ids: ids, results: [], current: null,
      onTime: kind === 'day' && n === schedule.today(), finished: false, score: 0 };
  }

  function openRun(kind, n) {
    var run = load(kind + '-' + n) || freshRun(kind, n);
    run.ids = run.ids.filter(function (id) { return BY_ID[id]; });
    // Leaving mid-question counts as running out of time on it.
    if (!run.finished && run.current != null && run.results.length === run.current) {
      run.results.push({ id: run.ids[run.current], tier: 'W', pts: 0, answer: null, typed: '', left: true });
    }
    run.current = null;
    if (!run.finished && run.results.length >= run.ids.length) finish(run);
    save(run);
    state.run = run;
    if (run.finished) return showResults(run);
    show('game');
    buildLadder();
    state.shownScore = total(run);
    els.hudScore.textContent = state.shownScore;
    els.hudMile.textContent = fmtMile(mileOf(state.shownScore));
    moveRunner(mileOf(state.shownScore), true);
    nextQuestion();
  }

  function finish(run) {
    if (run.finished) return;
    run.finished = true;
    run.score = total(run);
    run.current = null;
    if (run.kind === 'day') store.recordDaily(run);
    else {
      var best = store.get('trainingBest', 0);
      if (run.score > best) store.set('trainingBest', run.score);
      store.set('trainingLast', run.n);
    }
  }

  function startToday() {
    setHash('play');
    openRun('day', schedule.today());
  }

  /* ---------- one question ---------- */

  function buildLadder() {
    els.ladder.textContent = '';
    LADDER.forEach(function (k) {
      var li = el('li');
      li.dataset.k = k;
      li.style.setProperty('--tc', 'var(--t-' + k + ')');
      li.appendChild(el('span', 'nm', TIERS[k].name));
      li.appendChild(el('span', 'pts', String(TIERS[k].pts)));
      els.ladder.appendChild(li);
    });
  }

  function renderPips() {
    var run = state.run;
    els.pips.textContent = '';
    for (var i = 0; i < run.ids.length; i++) {
      var li = el('li');
      var r = run.results[i];
      if (r) {
        li.dataset.t = r.tier;
        li.style.setProperty('--tc', 'var(--t-' + r.tier + ')');
        li.title = TIERS[r.tier].name;
      } else if (i === run.results.length) li.className = 'now';
      els.pips.appendChild(li);
    }
  }

  function say(text, kind) {
    els.msg.className = 'msg' + (kind ? ' ' + kind : '');
    els.msg.textContent = text || '';
  }

  function sayFix(from, to) {
    els.msg.className = 'msg fix';
    els.msg.textContent = '';
    els.msg.appendChild(el('span', 'from', '“' + from.trim() + '”'));
    els.msg.appendChild(el('span', 'arrow', '→'));
    els.msg.appendChild(el('span', 'to', to));
    els.msg.appendChild(el('span', 'hint', (coarse ? 'Tap Go' : 'Press Enter') + ' again to take it, or keep typing.'));
  }

  function nextQuestion() {
    clearTimers();
    stopClock();
    var run = state.run;
    var i = run.results.length;
    if (i >= run.ids.length) { finish(run); save(run); return showResults(run); }
    var p = BY_ID[run.ids[i]];
    state.prompt = p;
    state.record = schedule.recordFor(p, run.key);
    run.current = i;
    save(run);

    els.qCount.textContent = 'Question ' + (i + 1) + ' of ' + run.ids.length;
    els.qTag.textContent = p.tag;
    els.qText.textContent = p.q;
    Array.prototype.forEach.call(els.ladder.children, function (li) { li.classList.remove('lit', 'hit'); });
    renderPips();

    els.result.hidden = true;
    els.form.hidden = false;
    els.form.parentNode.classList.remove('revealing');
    els.answer.value = '';
    els.answer.readOnly = false;
    state.suggested = null;
    els.clock.className = 'clock waiting';
    els.clockNum.textContent = SECONDS;
    els.paceBar.style.transform = 'scaleX(1)';
    els.answer.focus({ preventScroll: true });

    state.phase = 'ready';
    say('On your mark…', 'ready');
    later(reduced ? 300 : 650, function () { say('Get set…', 'ready'); });
    later(reduced ? 600 : 1300, function () {
      if (state.phase !== 'ready') return;
      say('', '');
      sound.go();
      startClock();
    });
  }

  function startClock() {
    state.phase = 'answering';
    state.deadline = performance.now() + SECONDS * 1000;
    state.lastSec = SECONDS;
    els.clock.className = 'clock';
    loop();
  }

  function stopClock() { if (state.raf) cancelAnimationFrame(state.raf); state.raf = 0; }

  function loop() {
    var left = state.deadline - performance.now();
    var sec = Math.max(0, Math.ceil(left / 1000));
    if (sec !== state.lastSec) {
      state.lastSec = sec;
      els.clockNum.textContent = sec;
      if (sec <= 5 && sec > 0) sound.tick();
    }
    els.clock.classList.toggle('urgent', sec <= 5);
    els.paceBar.style.transform = 'scaleX(' + Math.max(0, left / (SECONDS * 1000)).toFixed(4) + ')';
    if (left <= 0) { state.raf = 0; return timeUp(); }
    state.raf = requestAnimationFrame(loop);
  }

  function onSubmit(e) {
    e.preventDefault();
    if (state.phase !== 'answering' && state.phase !== 'ready') return;
    var raw = els.answer.value;
    var v = engine.judge(state.prompt, raw);
    if (v.kind === 'exact') return lockIn(v.answer, raw);
    if (v.kind === 'suggest') {
      state.suggested = v.answer.name;
      els.answer.value = v.answer.name;
      sayFix(raw, v.answer.name);
      sound.hint();
      return;
    }
    if (v.kind === 'empty') return say('Type an answer first.', 'no');
    sound.nope();
    if (v.kind === 'trap') say(v.message, 'no');
    else if (v.kind === 'ambiguous') say('“' + raw.trim() + '” fits more than one answer. Add a little more.', 'no');
    else say('“' + raw.trim() + '” isn’t on our list. Try another.', 'no');
    els.answer.select();
  }

  function onInput() {
    if (state.suggested && els.answer.value !== state.suggested) { state.suggested = null; say('', ''); }
    else if (els.msg.classList.contains('no')) say('', '');
  }

  function timeUp() {
    if (state.phase !== 'answering') return;
    // Benefit of the doubt: an exact answer sitting in the box when time runs out still counts.
    var v = engine.judge(state.prompt, els.answer.value);
    if (v.kind === 'exact') return lockIn(v.answer, els.answer.value);
    resolve({ id: state.prompt.id, tier: 'W', pts: 0, answer: null, typed: els.answer.value.trim() });
  }

  function lockIn(answer, typed) {
    var tier = answer.tier;
    if (answer.name === state.record) tier = 'R';
    else if (tier === 'R') tier = 'E';
    resolve({ id: state.prompt.id, tier: tier, pts: TIERS[tier].pts, answer: answer.name, typed: String(typed).trim(), note: answer.note || '' });
  }

  function resolve(res) {
    clearTimers();
    stopClock();
    state.phase = 'reveal';
    state.suggested = null;
    els.answer.readOnly = true;
    els.answer.blur();
    var run = state.run;
    run.results.push(res);
    run.current = null;
    if (run.results.length >= run.ids.length) finish(run);
    save(run);
    reveal(res);
  }

  function examples() {
    var rows = engine.answers(state.prompt);
    var common = rows.filter(function (a) { return a.tier === 'P'; })[0] || rows[0];
    var names = [common.name];
    if (state.record && state.record !== common.name) names.push(state.record);
    return names;
  }

  function reveal(res) {
    els.form.hidden = true;
    els.form.parentNode.classList.add('revealing');
    say('', '');
    var k = res.tier === 'W' ? -1 : LADDER.indexOf(res.tier);
    var rows = els.ladder.children;
    var step = reduced ? 0 : 240;
    for (var j = 0; j <= k; j++) {
      (function (j) { later(j * step, function () { rows[j].classList.add('lit'); if (j < k) sound.step(j); }); })(j);
    }
    later(Math.max(0, k) * step + (reduced ? 0 : 160), function () {
      if (k >= 0) rows[k].classList.add('hit');
      showResult(res, k);
      if (res.tier === 'R') sound.record(); else if (res.tier === 'W') sound.wall(); else sound.land(k);
    });
  }

  function showResult(res, k) {
    var t = TIERS[res.tier];
    var run = state.run;
    els.result.style.setProperty('--tc', 'var(--t-' + res.tier + ')');
    els.resTier.textContent = t.name;
    els.resPts.textContent = res.pts ? '+' + res.pts : '0';
    if (res.answer) {
      els.resAnswer.textContent = '“' + res.answer + '”';
      els.resBlurb.textContent = t.blurb + ' +' + (res.pts / PER_MILE).toFixed(2) + ' miles.';
    } else {
      els.resAnswer.textContent = res.typed ? 'Out of time on “' + res.typed + '”' : 'Out of time';
      els.resBlurb.textContent = t.blurb;
    }
    var note = res.answer ? res.note : 'These would have worked: ' + examples().join(', ') + '.';
    els.resNote.textContent = note || '';
    els.resNote.hidden = !note;
    var last = run.results.length >= run.ids.length;
    els.nextBtn.textContent = last ? 'See your results' : 'Next question';
    els.result.hidden = false;
    renderPips();
    countUp(total(run));
    els.nextBtn.focus({ preventScroll: true });
    if (els.result.getBoundingClientRect().bottom > window.innerHeight) els.result.scrollIntoView({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
  }

  function countUp(target) {
    var from = state.shownScore;
    state.shownScore = target;
    moveRunner(mileOf(target), false);
    if (reduced || from === target) {
      els.hudScore.textContent = target;
      els.hudMile.textContent = fmtMile(mileOf(target));
      return;
    }
    var t0 = performance.now(), dur = 700;
    (function frame(now) {
      var f = Math.min(1, (now - t0) / dur);
      var e = 1 - Math.pow(1 - f, 3);
      var v = Math.round(from + (target - from) * e);
      els.hudScore.textContent = v;
      els.hudMile.textContent = fmtMile(mileOf(v));
      if (f < 1) requestAnimationFrame(frame);
    })(t0);
  }

  function onNext() {
    if (state.phase !== 'reveal') return;
    var run = state.run;
    if (run.finished) return showResults(run);
    nextQuestion();
  }

  /* ---------- results ---------- */

  function shareText(run) {
    var marks = run.results.map(function (r) { return TIERS[r.tier].mark; }).join('');
    var head = run.kind === 'day' ? 'Heartbreak day ' + run.n : 'Heartbreak training run ' + run.n;
    var m = mileOf(run.score);
    var url = location.protocol.indexOf('http') === 0 && !window.claude ? '\n' + location.origin + location.pathname : '';
    return head + ': ' + run.score + '/' + MAX + '\n' + marks + '\nMile ' + fmtMile(m) + ', ' + spot(m) + url;
  }

  function showResults(run) {
    show('results');
    clearInterval(state.tick);
    var m = mileOf(run.score);
    if (run.kind === 'day') {
      els.sumKicker.textContent = 'Day ' + run.n + ', ' + DATE_LONG.format(schedule.dateOf(run.n)) + (run.onTime ? '' : ', from the archive');
    } else {
      els.sumKicker.textContent = 'Training run ' + run.n + '. Training runs don’t count toward your stats.';
    }
    els.sumTitle.textContent = run.score >= MAX ? 'A perfect run. You crested Heartbreak Hill.' :
      'You reached mile ' + fmtMile(m) + ', ' + spot(m) + '.';
    els.sumScore.textContent = run.score;
    els.shareMsg.textContent = '';
    els.shareText.hidden = true;
    els.shareText.textContent = shareText(run);

    els.stats.textContent = '';
    if (run.kind === 'day') {
      var s = store.stats(schedule.today());
      [['Played', s.played], ['Streak', s.streak], ['Best', s.best], ['Average', s.average]].forEach(function (pair) {
        var d = el('div');
        d.appendChild(el('dt', null, pair[0]));
        d.appendChild(el('dd', null, String(pair[1])));
        els.stats.appendChild(d);
      });
    } else {
      var best = store.get('trainingBest', run.score);
      var d = el('div');
      d.appendChild(el('dt', null, 'Best training run'));
      d.appendChild(el('dd', null, String(best)));
      els.stats.appendChild(d);
    }
    els.stats.hidden = !els.stats.children.length;

    els.sumLinks.textContent = '';
    var a;
    if (run.kind === 'day') {
      a = el('a', 'btn', 'Go on a training run'); a.href = '#training'; els.sumLinks.appendChild(a);
      a = el('a', 'btn', 'Run an old day'); a.href = '#archive'; els.sumLinks.appendChild(a);
    } else {
      var again = el('button', 'btn primary', 'Another training run');
      again.type = 'button';
      again.addEventListener('click', function () { setHash('training-' + (run.n + 1)); openRun('training', run.n + 1); });
      els.sumLinks.appendChild(again);
      a = el('a', 'btn', "Today's run"); a.href = '#play'; els.sumLinks.appendChild(a);
    }

    var updateNext = function () {
      if (schedule.today() !== state.today && run.kind === 'day') { els.nextRun.textContent = 'A new daily run is ready.'; return; }
      els.nextRun.textContent = 'The next daily run starts at midnight in Newton, in ' + clockText(schedule.msToMidnight()) + '.';
    };
    updateNext();
    state.tick = setInterval(updateNext, 1000);

    renderSplits(run);
    moveRunner(m, state.drawnMile === m);
  }

  function renderSplits(run) {
    els.splitList.textContent = '';
    run.results.forEach(function (r, i) {
      var p = BY_ID[r.id];
      if (!p) return;
      var li = el('li', 'split');
      li.style.setProperty('--tc', 'var(--t-' + r.tier + ')');
      var head = el('div', 'split-head');
      var main = el('div');
      main.appendChild(el('p', 'split-q', (i + 1) + '. ' + p.q));
      main.appendChild(el('p', 'split-a' + (r.answer ? '' : ' none'), r.answer || (r.left ? 'Left mid-question' : 'Out of time')));
      var t = el('div', 'split-t');
      t.appendChild(el('b', null, String(r.pts)));
      t.appendChild(el('span', null, TIERS[r.tier].name));
      head.appendChild(main);
      head.appendChild(t);
      li.appendChild(head);

      var det = el('details');
      det.appendChild(el('summary', null, 'See every answer'));
      var all = el('div', 'all');
      var record = schedule.recordFor(p, run.key);
      var groups = { R: [], E: [], Q: [], B: [], D: [], P: [] };
      engine.answers(p).forEach(function (a) {
        var k = a.name === record ? 'R' : a.tier === 'R' ? 'E' : a.tier;
        groups[k].push(a.name);
      });
      ['R', 'E', 'Q', 'B', 'D', 'P'].forEach(function (k) {
        if (!groups[k].length) return;
        var para = el('p');
        para.style.setProperty('--tc', 'var(--t-' + k + ')');
        para.appendChild(el('b', null, TIERS[k].name + ': '));
        para.appendChild(document.createTextNode(groups[k].join(', ')));
        all.appendChild(para);
      });
      det.appendChild(all);
      li.appendChild(det);
      els.splitList.appendChild(li);
    });
  }

  function copyShare() {
    var text = els.shareText.textContent;
    var done = function () { els.shareMsg.textContent = 'Copied. Paste it anywhere.'; };
    var fail = function () {
      els.shareText.hidden = false;
      els.shareMsg.textContent = "Couldn't reach the clipboard. Copy it from the box below.";
      try {
        var range = document.createRange();
        range.selectNodeContents(els.shareText);
        var sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      } catch (e) { /* ignore */ }
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fail);
      else fail();
    } catch (e) { fail(); }
  }

  /* ---------- archive ---------- */

  function showArchive() {
    show('archive');
    state.run = null;
    var t = schedule.today();
    els.dayList.textContent = '';
    for (var n = t; n >= 1; n--) {
      var run = load('day-' + n);
      var li = el('li');
      var a = el('a', 'day' + (run && run.finished ? ' done' : ''));
      a.href = '#day-' + n;
      a.appendChild(el('span', 'dn', 'Day ' + n));
      a.appendChild(el('span', 'dd', (n === t ? 'Today, ' : '') + DATE_TILE.format(schedule.dateOf(n))));
      a.appendChild(el('span', 'ds', run && run.finished ? run.score + ' points, mile ' + fmtMile(mileOf(run.score)) :
        run && run.results.length ? 'In progress' : 'Not run yet'));
      li.appendChild(a);
      els.dayList.appendChild(li);
    }
    if (t === 1) els.dayList.appendChild(el('li', 'days-note', 'The archive starts today. Day 2 shows up at midnight.'));
    moveRunner(START_MILE, true);
  }

  /* ---------- the course ---------- */

  function elev(mi) {
    if (mi <= PROFILE[0][0]) return PROFILE[0][1];
    for (var i = 1; i < PROFILE.length; i++) {
      var a = PROFILE[i - 1], b = PROFILE[i];
      if (mi <= b[0]) {
        var t = (mi - a[0]) / (b[0] - a[0]);
        return a[1] + (b[1] - a[1]) * (1 - Math.cos(t * Math.PI)) / 2;
      }
    }
    return PROFILE[PROFILE.length - 1][1];
  }

  var geo = null;

  function drawCourse() {
    var svg = els.courseSvg;
    var W = svg.clientWidth, H = svg.clientHeight;
    if (!W || !H) return;
    var g = Math.max(16, W * 0.05);
    var x0 = g + 6, x1 = W - g - 6;
    var top = H * 0.34, base = H * 0.86 - 14;
    var X = function (mi) { return x0 + (mi - 16) / 5 * (x1 - x0); };
    var Y = function (e) { return base - (e - 55) / (240 - 55) * (base - top); };
    var MI = function (px) { return 16 + (px - x0) / (x1 - x0) * 5; };
    geo = { X: X, Y: Y, W: W, H: H };

    var road = [];
    for (var px = 0; px <= W + 4; px += 4) road.push([Math.min(px, W), Y(elev(MI(px)))]);
    var line = road.map(function (p, i) { return (i ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join('');
    var mass = line + 'L' + W + ',' + H + 'L0,' + H + 'Z';
    var narrow = W < 620;
    var out = [];
    out.push('<path class="mass" d="' + mass + '"/>');
    out.push('<path class="trail" id="trail" d=""/>');
    out.push('<path class="road" d="' + line + '"/>');
    for (var m = 16; m <= 21; m++) {
      var x = X(m), y = Y(elev(m));
      out.push('<line class="tick" x1="' + x + '" y1="' + (y + 8) + '" x2="' + x + '" y2="' + (y + 18) + '"/>');
      out.push('<text class="mile" x="' + x + '" y="' + (H - 12) + '" text-anchor="middle">' + (m === 16 && !narrow ? 'Mile 16' : m) + '</text>');
    }
    MARKS.forEach(function (mk, i) {
      if (narrow && !mk.narrow) return;
      var x = X(mk.mi), y = Y(elev(mk.mi));
      var lift = narrow ? 30 : (i % 2 ? 46 : 26);
      var anchor = x < 70 ? 'start' : x > W - 90 ? 'end' : 'middle';
      out.push('<g class="mk" data-x="' + x.toFixed(1) + '" data-a="' + anchor + '">' +
        '<line class="lead" x1="' + x + '" y1="' + (y - 6) + '" x2="' + x + '" y2="' + (y - lift + 6) + '"/>' +
        '<text class="lab" x="' + x + '" y="' + (y - lift) + '" text-anchor="' + anchor + '">' + mk.label + '</text></g>');
    });
    out.push('<g class="runner" id="runner"><circle r="10"/></g>');
    out.push('<g class="flag" id="flag"><rect rx="5" height="24"/><text y="17"></text></g>');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.innerHTML = out.join('');
    placeRunner(state.drawnMile);
  }

  function placeRunner(mi) {
    if (!geo) return;
    var runner = document.getElementById('runner');
    var flag = document.getElementById('flag');
    var trail = document.getElementById('trail');
    if (!runner || !flag || !trail) return;
    var x = geo.X(mi), y = geo.Y(elev(mi));
    runner.setAttribute('transform', 'translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ')');
    var d = '';
    for (var m = 16; m <= mi + 1e-9; m += 0.02) d += (d ? 'L' : 'M') + geo.X(m).toFixed(1) + ',' + geo.Y(elev(m)).toFixed(1);
    d += 'L' + x.toFixed(1) + ',' + y.toFixed(1);
    trail.setAttribute('d', mi > 16.001 ? d : '');
    var text = flag.querySelector('text');
    text.textContent = 'You, mile ' + fmtMile(mi);
    var w = 14 + text.getComputedTextLength();
    var fx = Math.min(Math.max(x - w / 2, 6), geo.W - w - 6);
    var fy = Math.max(2, y - 50);
    flag.querySelector('rect').setAttribute('width', w.toFixed(1));
    flag.setAttribute('transform', 'translate(' + fx.toFixed(1) + ',' + fy.toFixed(1) + ')');
    text.setAttribute('x', '7');
    // Hide any landmark label the flag is sitting on.
    Array.prototype.forEach.call(els.courseSvg.querySelectorAll('.mk'), function (g) {
      var lab = g.querySelector('text');
      var lw = lab.getComputedTextLength();
      var lx = +g.dataset.x, a = g.dataset.a;
      var left = a === 'start' ? lx : a === 'end' ? lx - lw : lx - lw / 2;
      var hit = left < fx + w + 8 && left + lw > fx - 8;
      g.classList.toggle('covered', hit);
    });
  }

  function moveRunner(target, instant) {
    state.mile = target;
    cancelAnimationFrame(state.mileAnim);
    var from = state.drawnMile;
    if (instant || reduced || Math.abs(target - from) < 0.005) {
      state.drawnMile = target;
      placeRunner(target);
      return;
    }
    var t0 = performance.now(), dur = 900;
    (function frame(now) {
      var f = Math.min(1, (now - t0) / dur);
      var e = f < 0.5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;
      state.drawnMile = from + (target - from) * e;
      placeRunner(state.drawnMile);
      if (f < 1) state.mileAnim = requestAnimationFrame(frame);
    })(t0);
  }

  /* ---------- routing ---------- */

  function route() {
    var h = (location.hash || '').replace(/^#/, '');
    var m;
    if (h === 'play') {
      var run = state.run;
      if (state.screen === 'game' && run && run.kind === 'day' && run.n === schedule.today()) return;
      return openRun('day', schedule.today());
    }
    if ((m = /^day-(\d{1,5})$/.exec(h))) {
      var n = +m[1];
      if (n < 1 || n > schedule.today()) { setHash('', true); return showHome(); }
      if (state.screen === 'game' && state.run && state.run.key === 'day-' + n) return;
      return openRun('day', n);
    }
    if (h === 'training') {
      var last = store.get('trainingLast', 0);
      setHash('training-' + (last + 1), true);
      return openRun('training', last + 1);
    }
    if ((m = /^training-(\d{1,6})$/.exec(h))) {
      if (state.screen === 'game' && state.run && state.run.key === 'training-' + m[1]) return;
      return openRun('training', +m[1]);
    }
    if (h === 'archive') return showArchive();
    return showHome();
  }

  /* ---------- wiring ---------- */

  function fillTierTable() {
    ['R', 'E', 'Q', 'B', 'D', 'P', 'W'].forEach(function (k) {
      var tr = el('tr');
      tr.style.setProperty('--tc', 'var(--t-' + k + ')');
      tr.appendChild(el('td', null, TIERS[k].name));
      tr.appendChild(el('td', null, TIERS[k].blurb));
      tr.appendChild(el('td', null, String(TIERS[k].pts)));
      els.tierRows.appendChild(tr);
    });
  }

  function openHow() {
    var d = els.how;
    try { if (typeof d.showModal === 'function') { d.showModal(); return; } } catch (e) { /* fall through */ }
    d.setAttribute('open', '');
  }

  function setSound(on) {
    sound.set(on);
    store.set('sound', on);
    els.soundBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    els.soundBtn.setAttribute('aria-label', on ? 'Sound is on' : 'Sound is off');
  }

  function start(data) {
    if (data && data.hash && !location.hash) setHash(data.hash.replace(/^#/, ''), true);
    fillTierTable();
    setSound(store.get('sound', true));

    els.form.addEventListener('submit', onSubmit);
    els.answer.addEventListener('input', onInput);
    els.nextBtn.addEventListener('click', onNext);
    els.startBtn.addEventListener('click', function () {
      sound.unlock();
      var run = load('day-' + schedule.today());
      if (run && run.finished) { setHash('play'); return showResults(run); }
      startToday();
    });
    els.shareBtn.addEventListener('click', copyShare);
    els.soundBtn.addEventListener('click', function () { setSound(!sound.on); });
    Array.prototype.forEach.call(document.querySelectorAll('.how-open'), function (b) { b.addEventListener('click', openHow); });
    document.getElementById('homeLink').addEventListener('click', function (e) { e.preventDefault(); setHash(''); showHome(); });
    els.how.addEventListener('click', function (e) { if (e.target === els.how) els.how.close(); });
    document.addEventListener('pointerdown', function () { sound.unlock(); }, { once: true });

    window.addEventListener('hashchange', route);
    if (typeof ResizeObserver === 'function') new ResizeObserver(drawCourse).observe(els.courseSvg);
    else window.addEventListener('resize', drawCourse);
    drawCourse();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(drawCourse);

    // Midnight rollover while the page is open.
    setInterval(function () {
      var t = schedule.today();
      if (t !== state.today) { state.today = t; if (state.screen === 'home') showHome(); }
    }, 30000);

    if (window.claude && window.claude.hot && window.claude.hot.snapshot) {
      window.claude.hot.snapshot(function () { return { hash: location.hash }; });
    }
    route();
  }

  var hot = window.claude && window.claude.hot;
  if (hot && hot.ready) hot.ready(start);
  else start((hot && hot.data) || {});
})();
