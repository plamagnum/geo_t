const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../src/services/techniques');

const stats = { strength: 10, agility: 5, intuition: 5, endurance: 5, damageMin: 0, damageMax: 0, armor: 0 };

function side(name, extra = {}) {
  return {
    name,
    stats,
    hp: 100,
    maxHp: 100,
    attackZone: 'head',
    blockZones: ['belly', 'legs'],
    technique: null,
    tactics: T.emptyTactics(),
    effects: [],
    ...extra,
  };
}

// Math.random для всього раунду: послідовність значень по колу.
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

// 0.5: середня шкода, без криту (шанс ~11%) і без ухилення (~8%).
const PLAIN = [0.5];

test('слоти ростуть з рівнем до 5', () => {
  assert.equal(T.slotsFor(1), 2);
  assert.equal(T.slotsFor(3), 2);
  assert.equal(T.slotsFor(4), 3);
  assert.equal(T.slotsFor(7), 4);
  assert.equal(T.slotsFor(10), 5);
  assert.equal(T.slotsFor(40), 5);
});

test('відкриття: за рівнем і за оцінками', () => {
  assert.equal(T.unlockInfo('power_strike', { level: 1 }).unlocked, true);
  assert.equal(T.unlockInfo('fury', { level: 5 }).unlocked, false);
  assert.equal(T.unlockInfo('fury', { level: 6 }).unlocked, true);
  assert.equal(T.unlockInfo('scholar', { level: 30, studyCount: 2 }).unlocked, false);
  assert.equal(T.unlockInfo('scholar', { level: 1, studyCount: 3 }).unlocked, true);
});

test('набір слотів: ліміт, повтори, закриті', () => {
  assert.equal(T.validateLoadout(['power_strike', 'guard'], { level: 1 }), null);
  assert.match(T.validateLoadout(['power_strike', 'guard', 'second_wind'], { level: 1 }), /2 слот/);
  assert.match(T.validateLoadout(['guard', 'guard'], { level: 5 }), /двічі/);
  assert.match(T.validateLoadout(['fury'], { level: 1 }), /6 рівня/);
  assert.match(T.validateLoadout(['nope'], { level: 1 }), /Невідомий/);
});

test('влучання дає очко удару нападнику і рану захиснику', () => {
  const r = withRandom(PLAIN, () => T.resolveRound(side('A'), side('B')));
  assert.equal(r.strikes[0].type, 'hit');
  assert.equal(r.sides[0].tactics.hit, 1);
  assert.equal(r.sides[1].tactics.wound, 1);
  assert.ok(r.sides[1].hp < 100);
});

test('блок дає очко блоку захиснику', () => {
  const r = withRandom(PLAIN, () => T.resolveRound(side('A'), side('B', { blockZones: ['head', 'chest'] })));
  assert.equal(r.strikes[0].type, 'block');
  assert.equal(r.sides[1].tactics.block, 1);
  assert.equal(r.sides[1].hp, 100); // удар A заблоковано
});

test('тактики не перевищують 25', () => {
  const full = { ...T.emptyTactics(), hit: 25 };
  const r = withRandom(PLAIN, () => T.resolveRound(side('A', { tactics: full }), side('B')));
  assert.equal(r.sides[0].tactics.hit, 25);
});

test('Потужний удар: списує 3 удари і б\'є в 1,5 раза сильніше', () => {
  const plain = withRandom(PLAIN, () => T.resolveRound(side('A'), side('B')));
  const tactics = { ...T.emptyTactics(), hit: 4 };
  const power = withRandom(PLAIN, () => T.resolveRound(side('A', { tactics, technique: 'power_strike' }), side('B')));
  assert.equal(power.sides[0].used, 'power_strike');
  assert.equal(power.sides[0].tactics.hit, 4 - 3 + 1);
  assert.ok(power.strikes[0].damage > plain.strikes[0].damage);
  assert.equal(power.log[0].type, 'technique');
});

test('без очок прийом не спрацьовує', () => {
  const r = withRandom(PLAIN, () => T.resolveRound(side('A', { technique: 'power_strike' }), side('B')));
  assert.equal(r.sides[0].used, null);
  assert.equal(r.log.some((l) => l.type === 'technique'), false);
});

test('Пробити блок проходить крізь блок', () => {
  const tactics = { ...T.emptyTactics(), crit: 2 };
  const r = withRandom(PLAIN, () => T.resolveRound(
    side('A', { tactics, technique: 'break_block' }),
    side('B', { blockZones: ['head', 'chest'] })
  ));
  assert.equal(r.strikes[0].type, 'hit');
  assert.ok(r.strikes[0].damage > 0);
  assert.match(r.strikes[0].text, /пробив блок/);
});

test('Друге дихання лікує, але не вище максимуму', () => {
  const tactics = { ...T.emptyTactics(), wound: 3 };
  const r = withRandom(PLAIN, () => T.resolveRound(
    side('A', { tactics, technique: 'second_wind', hp: 50 }),
    side('B', { attackZone: 'legs', blockZones: ['head', 'chest'] })
  ));
  assert.match(r.log[0].text, /\+15 HP/);
  const full = withRandom(PLAIN, () => T.resolveRound(side('A', { tactics, technique: 'second_wind' }), side('B')));
  assert.ok(full.sides[0].hp <= 100);
});

test('Кам\'яна шкіра діє 3 раунди', () => {
  const tactics = { ...T.emptyTactics(), block: 4 };
  let a = side('A', { tactics, technique: 'stone_skin' });
  const rounds = [];
  for (let i = 0; i < 4; i += 1) {
    const r = withRandom(PLAIN, () => T.resolveRound(a, side('B')));
    rounds.push(r.sides[0].effects.length);
    a = { ...a, technique: null, tactics: r.sides[0].tactics, effects: r.sides[0].effects };
  }
  assert.deepEqual(rounds, [1, 1, 0, 0]);
});

test('Контрудар, коли суперник не влучив', () => {
  const tactics = { ...T.emptyTactics(), block: 2, dodge: 2 };
  // B б'є в голову, A блокує голову; A б'є в голову, B блокує ноги.
  const r = withRandom(PLAIN, () => T.resolveRound(
    side('A', { tactics, technique: 'riposte', blockZones: ['head', 'chest'] }),
    side('B')
  ));
  assert.equal(r.strikes[1].type, 'block');
  assert.ok(r.log.some((l) => /контрудар/.test(l.text)));
  assert.ok(100 - r.sides[1].hp > r.strikes[0].damage);
});

test('помилка застосування прийому', () => {
  const t = { ...T.emptyTactics(), hit: 1 };
  assert.equal(T.techniqueError(null, [], t), null);
  assert.match(T.techniqueError('fury', ['power_strike'], t), /слотах/);
  assert.match(T.techniqueError('power_strike', ['power_strike'], t), /Замало/);
  assert.equal(T.techniqueError('power_strike', ['power_strike'], { ...t, hit: 3 }), null);
});

test('бот бере лише доступні прийоми', () => {
  const tactics = { ...T.emptyTactics(), hit: 10, crit: 10, block: 10, dodge: 10, wound: 10 };
  const seq = [0.9, 0.99];
  let i = 0;
  const rnd = () => seq[i++ % seq.length];
  const key = T.chooseBotTechnique({ level: 1, tactics, hp: 100, maxHp: 100 }, rnd);
  assert.ok(['power_strike', 'guard'].includes(key));
  assert.equal(T.chooseBotTechnique({ level: 1, tactics: T.emptyTactics(), hp: 100, maxHp: 100 }, rnd), null);
});
