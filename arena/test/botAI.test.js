const test = require('node:test');
const assert = require('node:assert/strict');
const AI = require('../src/services/botAI');
const { BLOCK_PAIRS } = require('../src/services/combatEngine');
const { emptyTactics } = require('../src/services/techniques');

const always = () => 0; // rnd() < cunning завжди, коли cunning > 0
const moves = (zones, blockPair = 'belly-legs') => zones.map((z) => ({ attackZone: z, blockPair }));

test('хитрість за рівнем і задана вручну', () => {
  assert.equal(AI.cunningOf({ level: 1 }), 0);
  assert.equal(AI.cunningOf({ level: 5 }), 0.4);
  assert.equal(AI.cunningOf({ level: 30 }), 0.85);
  assert.equal(AI.cunningOf({ level: 10, cunning: 0 }), 0);
  assert.equal(AI.cunningOf({ level: 1, cunning: 0.7 }), 0.7);
  assert.equal(AI.cunningOf({ level: 4, cunning: null }), 0.3);
});

test('гравець б\'є в одну зону — бот її блокує', () => {
  const t = AI.chooseSmartTurn(moves(['head', 'head', 'head']), 1, always);
  assert.equal(t.predicted, 'head');
  assert.ok(BLOCK_PAIRS[t.blockKey].includes('head'));
  assert.deepEqual(t.blockZones, BLOCK_PAIRS[t.blockKey]);
});

test('блок прикриває і другу за частотою зону', () => {
  const t = AI.chooseSmartTurn(moves(['legs', 'belly', 'legs', 'belly', 'legs']), 1, always);
  assert.equal(t.blockKey, 'belly-legs');
});

test('бот б\'є туди, де гравець не блокує', () => {
  const t = AI.chooseSmartTurn(moves(['chest', 'chest', 'chest'], 'head-chest'), 1, always);
  assert.ok(['belly', 'legs'].includes(t.attackZone));
});

test('без хитрості або без історії — навмання', () => {
  assert.equal(AI.chooseSmartTurn(moves(['head', 'head', 'head']), 0, always).predicted, null);
  assert.equal(AI.chooseSmartTurn(moves(['head']), 1, always).predicted, null);
});

test('пам\'ять — останні 8 ходів', () => {
  let h = [];
  for (let i = 0; i < 12; i += 1) h = AI.rememberMove(h, { attackZone: 'head', blockPair: 'head-chest', junk: 1 });
  assert.equal(h.length, AI.MEMORY);
  assert.deepEqual(Object.keys(h[0]), ['attackZone', 'blockPair']);
});

test('прийоми з розрахунком', () => {
  const rich = { hit: 10, crit: 10, block: 10, dodge: 10, wound: 10 };
  const ctx = (extra) => ({ level: 10, tactics: rich, effects: [], hp: 100, maxHp: 100, ...extra });
  assert.equal(AI.chooseSmartTechnique(ctx({ hp: 30 }), [], 1, always), 'guard');
  assert.equal(AI.chooseSmartTechnique(ctx({ hp: 50 }), [], 1, always), 'stone_skin');
  assert.equal(AI.chooseSmartTechnique(ctx(), moves(['head', 'chest', 'legs'], 'head-chest'), 1, always), 'break_block');
  // Без потреби — як звичайний бот (rnd 0 → «не застосовувати» не спрацьовує, бере перший доступний).
  assert.equal(AI.chooseSmartTechnique(ctx({ level: 1 }), [], 1, () => 0.6), 'guard');
  assert.equal(AI.chooseSmartTechnique(ctx({ level: 1 }), [], 1, () => 0.4), null);
  assert.equal(AI.chooseSmartTechnique(ctx({ level: 1, tactics: emptyTactics() }), [], 1, always), null);
});
