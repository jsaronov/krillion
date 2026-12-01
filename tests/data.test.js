// Checks the real question bank and the daily schedule.
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../assets/engine.js');
const S = require('../assets/schedule.js');
const BANK = require('../assets/prompts.js');

const byId = Object.fromEntries(BANK.map((p) => [p.id, p]));
const judge = (id, s) => E.judge(byId[id], s);

test('every prompt is well formed', () => {
  const ids = new Set();
  for (const p of BANK) {
    assert.ok(!ids.has(p.id), 'duplicate id ' + p.id);
    ids.add(p.id);
    assert.deepEqual(E.validate(p), [], p.id);
    assert.ok(p.tag && p.group, p.id + ' needs tag and group');
    for (const row of p.a) {
      assert.ok(Array.isArray(row) && typeof row[0] === 'string', p.id + ' row ' + JSON.stringify(row));
      if (row[2] !== undefined) assert.ok(Array.isArray(row[2]), p.id + ': aliases must be an array for ' + row[0]);
    }
  }
});

test('no trap is also an answer', () => {
  for (const p of BANK) {
    for (const label of Object.keys(p.traps || {})) {
      const v = E.judge(p, label);
      assert.equal(v.kind, 'trap', `${p.id}: trap "${label}" resolved as ${v.kind} ${v.answer ? v.answer.name : ''}`);
    }
  }
});

test('every answer and alias is accepted as itself', () => {
  for (const p of BANK) {
    for (const row of p.a) {
      for (const label of [row[0]].concat(row[2] || [])) {
        const v = E.judge(p, label);
        assert.equal(v.kind, 'exact', `${p.id}: "${label}" gave ${v.kind}`);
        assert.equal(v.answer.name, row[0], `${p.id}: "${label}" went to ${v.answer.name}`);
      }
    }
  }
});

test('spot checks on real answers', () => {
  assert.equal(judge('villages', 'newton center').answer.name, 'Newton Centre');
  assert.equal(judge('villages', 'thompsonvile').kind, 'suggest');
  assert.equal(judge('villages', 'Newton').kind, 'trap');
  assert.equal(judge('publicschools', 'Cabot').answer.name, 'Cabot Elementary School');
  assert.equal(judge('publicschools', 'cabot elementary').answer.name, 'Cabot Elementary School');
  assert.equal(judge('publicschools', 'Pierce').answer.name, 'Peirce Elementary School');
  assert.equal(judge('publicschools', 'Fessenden').kind, 'trap');
  assert.equal(judge('parks', 'Newton Highlands').kind, 'trap');
  assert.equal(judge('parks', 'Newton Highlands Playground').kind, 'exact');
  assert.equal(judge('parks', 'cold spring').answer.name, 'Cold Spring Park');
  assert.equal(judge('parks', 'Webster').kind, 'suggest');
  assert.equal(judge('water', 'cheescake brook').answer.name, 'Cheesecake Brook');
  assert.equal(judge('routes', '128').answer.name, 'I-95');
  assert.equal(judge('routes', 'route nine').answer.name, 'Route 9');
  assert.equal(judge('routes', 'mass pike').answer.name, 'I-90');
  assert.equal(judge('champions', 'Rosie Ruiz').kind, 'trap');
  assert.equal(judge('champions', 'johnny kelley').answer.name, 'John A. Kelley');
  assert.equal(judge('champions', 'Kelley').kind, 'suggest');
  assert.equal(judge('champions', 'meb').answer.name, 'Meb Keflezighi');
  assert.equal(judge('people', 'krasinksi').answer.name, 'John Krasinski');
  assert.equal(judge('people', 'Isaac Newton').kind, 'trap');
  assert.equal(judge('newtons', 'Newton').kind, 'trap');
  assert.equal(judge('newtons', 'fig newtons').answer.name, 'Fig Newton');
  assert.equal(judge('golf', 'The Country Club').kind, 'trap');
  assert.equal(judge('laketalk', 'mush').answer.name, 'Mush');
  assert.equal(judge('dbranch', 'Copley').kind, 'trap');
});

test('each day has seven questions from seven different groups', () => {
  for (let day = 1; day <= 120; day++) {
    const ids = S.daily(BANK, day);
    assert.equal(ids.length, 7, 'day ' + day);
    assert.equal(new Set(ids).size, 7, 'repeat on day ' + day);
    const groups = ids.map((id) => byId[id].group);
    assert.equal(new Set(groups).size, 7, 'group clash on day ' + day + ': ' + groups.join(','));
  }
});

test('the schedule is stable and spreads questions out', () => {
  assert.deepEqual(S.daily(BANK, 5), S.daily(BANK, 5));
  const seen = new Map();
  let closest = Infinity;
  for (let day = 1; day <= 60; day++) {
    for (const id of S.daily(BANK, day)) {
      if (seen.has(id)) closest = Math.min(closest, day - seen.get(id));
      seen.set(id, day);
    }
  }
  assert.ok(closest >= 3, 'a question came back after ' + closest + ' day(s)');
  for (const p of BANK) assert.ok(seen.has(p.id), p.id + ' never scheduled in 60 days');
});

test('endless runs are valid too', () => {
  for (let n = 1; n <= 50; n++) {
    const ids = S.endless(BANK, n);
    assert.equal(ids.length, 7);
    assert.equal(new Set(ids.map((id) => byId[id].group)).size, 7);
  }
});

test('course record picks come from R answers, or E when there are none', () => {
  for (const p of BANK) {
    const pick = S.recordFor(p, 'day-3');
    const row = p.a.find((r) => r[0] === pick);
    assert.ok(row, p.id + ' record pick missing');
    const hasR = p.a.some((r) => r[1] === 'R');
    assert.equal(row[1], hasR ? 'R' : 'E', p.id);
  }
});

test('day numbers follow Eastern time', () => {
  assert.equal(S.today(new Date('2026-12-01T05:30:00Z')), 1); // 12:30am Eastern, Dec 1
  assert.equal(S.today(new Date('2026-12-02T04:59:00Z')), 1); // 11:59pm Eastern, Dec 1
  assert.equal(S.today(new Date('2026-12-02T05:00:00Z')), 2);
  assert.equal(S.today(new Date('2027-07-04T16:00:00Z')), S.dayOf(2027, 7, 4));
});
