const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../src/services/sets');

const piece = (set) => ({ set, bonuses: {} });

test('одна річ — без бонусу', () => {
  const r = S.setBonuses([piece('jarl'), piece(null), null]);
  assert.equal(r.bonus.strength, 0);
  assert.deepEqual(r.sets, [{ key: 'jarl', name: 'Комплект ярла', count: 1, size: 4, active: [] }]);
});

test('дві речі — бонус першої сходинки', () => {
  const r = S.setBonuses([piece('jarl'), piece('jarl')]);
  assert.equal(r.bonus.strength, 2);
  assert.deepEqual(r.sets[0].active, [2]);
});

test('повний набір — обидві сходинки разом', () => {
  const r = S.setBonuses([piece('jarl'), piece('jarl'), piece('jarl'), piece('jarl')]);
  assert.equal(r.bonus.strength, 2 + 3);
  assert.equal(r.bonus.endurance, 3);
  assert.equal(r.bonus.damageMin, 2);
  assert.equal(r.bonus.damageMax, 4);
  assert.deepEqual(r.sets[0].active, [2, 4]);
});

test('два різні комплекти по дві речі', () => {
  const r = S.setBonuses([piece('nomad'), piece('nomad'), piece('polar'), piece('polar')]);
  assert.equal(r.bonus.agility, 2);
  assert.equal(r.bonus.intuition, 2);
  assert.equal(r.bonus.armor, 3);
  assert.equal(r.sets.length, 2);
});

test('невідомий комплект ігнорується', () => {
  const r = S.setBonuses([piece('constructor'), piece('constructor'), piece('nope'), piece('nope')]);
  assert.equal(r.sets.length, 0);
  assert.equal(S.isSet('constructor'), false);
});

test('у кожному стандартному комплекті по речі на кожен слот', () => {
  const src = require('fs').readFileSync(require.resolve('../src/services/seed.js'), 'utf8');
  for (const key of Object.keys(S.SETS)) {
    const slots = [...src.matchAll(new RegExp(`slot: '(\\w+)',\\n(?:    weaponType: '\\w+',\\n)?    set: '${key}'`, 'g'))].map((m) => m[1]).sort();
    assert.deepEqual(slots, ['armor', 'helmet', 'ring', 'weapon'], key);
  }
});
