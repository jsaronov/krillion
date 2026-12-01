// Run with: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../assets/engine.js');

const villages = {
  id: 'villages',
  q: "Name one of Newton's thirteen villages",
  strip: ['village'],
  a: [
    ['Newton Centre', 'P', ['Newton Center']],
    ['West Newton', 'P'],
    ['Newton Upper Falls', 'Q', ['Upper Falls']],
    ['Nonantum', 'D', ['The Lake']],
    ['Thompsonville', 'R'],
    ['Waban', 'B'],
  ],
  traps: { Newton: "That's the whole city." },
};

const people = {
  id: 'people',
  q: 'Name a famous person from Newton',
  a: [
    ['John Krasinski', 'P', ['Krasinski']],
    ['B.J. Novak', 'B', ['Novak']],
    ['Johnny Kelley', 'E'],
    ['John J. Kelley', 'E'],
    ['John Slattery', 'E'],
  ],
};

const judge = (p, s) => E.judge(p, s);

test('exact names and aliases lock in immediately', () => {
  assert.equal(judge(villages, 'Newton Centre').kind, 'exact');
  assert.equal(judge(villages, 'newton center').answer.name, 'Newton Centre');
  assert.equal(judge(villages, '  WEST   newton ').answer.name, 'West Newton');
  assert.equal(judge(villages, 'upper falls').answer.name, 'Newton Upper Falls');
  assert.equal(judge(villages, 'the lake').answer.name, 'Nonantum');
  assert.equal(judge(villages, 'W. Newton').answer.name, 'West Newton');
  assert.equal(judge(villages, 'Waban, MA').answer.name, 'Waban');
  assert.equal(judge(villages, 'Waban village').answer.name, 'Waban');
  assert.equal(judge(villages, 'newtoncentre').kind, 'suggest');
});

test('typos are suggested, never locked in on the first Enter', () => {
  const v = judge(villages, 'Thompsonvile');
  assert.equal(v.kind, 'suggest');
  assert.equal(v.answer.name, 'Thompsonville');
  assert.equal(judge(villages, 'nonatum').answer.name, 'Nonantum');
  assert.equal(judge(villages, 'Wabam').answer.name, 'Waban');
  assert.equal(judge(villages, 'newton centr').answer.name, 'Newton Centre');
  assert.equal(judge(villages, 'thmopsonville').answer.name, 'Thompsonville');
});

test('confirming a suggestion is an exact match', () => {
  const v = judge(villages, 'Thompsonvile');
  assert.equal(judge(villages, v.answer.name).kind, 'exact');
});

test('short inputs are not fuzzed into answers', () => {
  assert.equal(judge(villages, 'Wab').kind, 'none');
  assert.equal(judge(villages, 'xyz').kind, 'none');
});

test('traps and empties', () => {
  assert.deepEqual(judge(villages, 'Newton'), { kind: 'trap', message: "That's the whole city." });
  assert.equal(judge(villages, '   ').kind, 'empty');
  assert.equal(judge(villages, '!!!').kind, 'empty');
  assert.equal(judge(villages, 'Brookline').kind, 'none');
});

test('distinctive words suggest the full name', () => {
  const v = judge(people, 'krasinsky');
  assert.equal(v.kind, 'suggest');
  assert.equal(v.answer.name, 'John Krasinski');
  assert.equal(judge(people, 'BJ Novak').kind, 'exact');
  assert.equal(judge(people, 'b j novak').kind, 'exact');
  assert.equal(judge(people, 'Slattery').answer.name, 'John Slattery');
  assert.equal(judge(people, 'Kelley').kind, 'suggest');
});

test('a common first name alone is ambiguous', () => {
  assert.equal(judge(people, 'John').kind, 'ambiguous');
});

test('distance counts adjacent swaps as one edit', () => {
  assert.equal(E.distance('peirce', 'pierce', 3), 1);
  assert.equal(E.distance('abc', 'abc', 0), 0);
  assert.equal(E.distance('kitten', 'sitting', 5), 3);
  assert.equal(E.distance('aaaa', 'bbbbbbbb', 2), 3);
});

test('validate catches bad tiers and key collisions', () => {
  const bad = { id: 'x', q: 'q', a: [['Foo', 'Z'], ['foo', 'E']] };
  const problems = E.validate(bad);
  assert.ok(problems.some((p) => p.includes('bad tier')));
  assert.ok(problems.some((p) => p.includes('share the key')));
  assert.deepEqual(E.validate(villages), []);
});
