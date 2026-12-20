const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../src/services/combatEngine');

const base = { strength: 10, agility: 20, intuition: 5, endurance: 15, damageMin: 0, damageMax: 0, armor: 0 };

function withRandom(values, fn) {
  const orig = Math.random;
  let i = 0;
  Math.random = () => values[i++ % values.length];
  try {
    return fn();
  } finally {
    Math.random = orig;
  }
}

test('сила удару за коефіцієнтами типу', () => {
  assert.equal(E.attackPower({ ...base, weaponType: 'fists' }), 10);
  assert.equal(E.attackPower({ ...base }), 10); // без типу — як кулаки
  assert.equal(E.attackPower({ ...base, weaponType: 'knife' }), 10 * 0.6 + 20 * 0.4);
  assert.equal(E.attackPower({ ...base, weaponType: 'sword' }), 10 * 0.6 + 5 * 0.4);
  assert.equal(E.attackPower({ ...base, weaponType: 'axe' }), 10 * 0.7 + 15 * 0.3);
  assert.equal(E.attackPower({ ...base, weaponType: 'mace' }), 10);
  assert.equal(E.attackPower({ ...base, weaponType: 'constructor' }), 10);
});

test('спритному краще ніж, ніж меч', () => {
  const knife = E.damageRange({ ...base, weaponType: 'knife' });
  const sword = E.damageRange({ ...base, weaponType: 'sword' });
  assert.ok(knife.min > sword.min && knife.max > sword.max);
});

test('булава ігнорує частину броні', () => {
  const def = { ...base, armor: 40 };
  const fists = withRandom([0.5, 0.99, 0.99], () => E.resolveStrike('A', { ...base, weaponType: 'fists' }, 'B', def, 'head', ['legs', 'belly']));
  const mace = withRandom([0.5, 0.99, 0.99], () => E.resolveStrike('A', { ...base, weaponType: 'mace' }, 'B', def, 'head', ['legs', 'belly']));
  assert.equal(fists.type, 'hit');
  assert.equal(mace.damage - fists.damage, Math.round(40 * 0.3 * 0.45));
});

test('сокира: сильніший крит', () => {
  // Random: шкода (0.5), крит (0) — так, ухилення (0.99) — ні.
  const sword = withRandom([0.5, 0, 0.99], () => E.resolveStrike('A', { ...base, weaponType: 'mace', armor: 0 }, 'B', { ...base }, 'head', ['legs', 'belly']));
  const axe = withRandom([0.5, 0, 0.99], () => E.resolveStrike('A', { ...base, endurance: 0, strength: 10 / 0.7, weaponType: 'axe' }, 'B', { ...base }, 'head', ['legs', 'belly']));
  assert.equal(sword.type, 'crit');
  assert.equal(axe.type, 'crit');
  assert.ok(axe.damage > sword.damage);
});

test('опис типів для інтерфейсу', () => {
  const view = E.weaponTypesView();
  assert.deepEqual(view.map((v) => v.key), ['fists', 'knife', 'sword', 'axe', 'mace']);
  assert.equal(view.find((v) => v.key === 'knife').formula, 'Сила × 0,6 + Спритність × 0,4');
});
