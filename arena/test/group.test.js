const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../src/services/group');
const T = require('../src/services/techniques');

const stats = { strength: 10, agility: 5, intuition: 5, endurance: 5, damageMin: 0, damageMax: 0, armor: 0, weaponType: 'fists' };

function fighter(id, team, extra = {}) {
  return {
    userId: id, username: id, level: 3, team, hp: 100, maxHp: 100, stats,
    techniques: [], tactics: T.emptyTactics(), effects: [], alive: true, fled: false,
    settled: false, result: '', reward: { xp: 0, gold: 0 }, idleRounds: 0, pending: null, ...extra,
  };
}

function withRandom(values, fn) {
  const orig = Math.random;
  let i = 0;
  Math.random = () => values[i++ % values.length];
  try { return fn(); } finally { Math.random = orig; }
}

test('розміри й команди', () => {
  assert.equal(G.sizeFor('team2'), 4);
  assert.equal(G.sizeFor('team3', 99), 6);
  assert.equal(G.sizeFor('ffa', 2), 3);
  assert.equal(G.sizeFor('ffa', 5), 5);
  assert.equal(G.sizeFor('ffa', 40), 6);
  assert.equal(G.sizeFor('nope'), null);
  const b = { mode: 'team2', size: 4, participants: [fighter('a', 0), fighter('b', 0)] };
  assert.equal(G.teamForJoin(b, 0), null);
  assert.equal(G.teamForJoin(b, 1), 1);
  assert.equal(G.teamForJoin(b), 1);
  const ffa = { mode: 'ffa', size: 4, participants: [fighter('a', 0), fighter('b', 3)] };
  assert.equal(G.teamForJoin(ffa), 4);
  assert.equal(G.canStart(ffa), false);
  ffa.participants.push(fighter('c', 4));
  assert.equal(G.canStart(ffa), true);
});

test('раунд 2×2: кожен б\'є обраного суперника, шкода сумується', () => {
  const b = {
    mode: 'team2', round: 1, log: [],
    participants: [fighter('a', 0), fighter('b', 0), fighter('c', 1), fighter('d', 1)],
  };
  // a і b б'ють c, c і d б'ють a; блок у всіх — живіт/ноги, удари — в голову.
  const move = (targetId) => ({ targetId, attackZone: 'head', blockPair: 'belly-legs', technique: null });
  b.participants[0].pending = move('c');
  b.participants[1].pending = move('c');
  b.participants[2].pending = move('a');
  b.participants[3].pending = move('a');
  const { outcome } = withRandom([0.5], () => G.resolveGroupRound(b));
  const [a, bb, c, d] = b.participants;
  assert.equal(bb.hp, 100);
  assert.equal(d.hp, 100);
  assert.ok(c.hp < 100 && a.hp < 100);
  assert.equal(100 - c.hp, 100 - a.hp); // однакові стати — однакова шкода
  assert.ok(c.hp <= 100 - 2 * 18, 'два удари по c');
  assert.equal(outcome.finished, false);
  assert.ok(b.participants.every((p) => p.pending === null));
  assert.ok(b.log.every((e) => e.round === 1));
});

test('перемога команди і нагорода за кожного суперника', () => {
  const b = {
    mode: 'team2', round: 3, log: [],
    participants: [fighter('a', 0, { hp: 200, maxHp: 200 }), fighter('b', 0), fighter('c', 1, { hp: 5 }), fighter('d', 1, { alive: false, hp: 0 })],
  };
  b.participants.forEach((p) => { if (p.alive) p.pending = { targetId: p.team === 0 ? 'c' : 'a', attackZone: 'head', blockPair: 'belly-legs' }; });
  const { outcome, fallen } = withRandom([0.5], () => G.resolveGroupRound(b));
  assert.deepEqual(outcome, { finished: true, winnerTeam: 0, isDraw: false });
  assert.deepEqual(fallen.map((p) => p.userId), ['c']);
  assert.deepEqual(G.rewardFor(b, b.participants[0]), { xp: 2 * (40 + 30), gold: 2 * (25 + 18) });
  assert.equal(G.injuryFor(b), 'light');
  assert.equal(G.injuryFor({ mode: 'ffa' }), 'heavy');
});

test('всі проти всіх: хто не походив — б\'є навмання, після 3 раундів бездіяльності вибуває', () => {
  const b = { mode: 'ffa', round: 1, log: [], participants: [fighter('a', 0), fighter('b', 1), fighter('c', 2)] };
  for (let r = 1; r <= 3; r += 1) {
    b.round = r;
    b.participants[0].pending = { targetId: 'b', attackZone: 'head', blockPair: 'belly-legs' };
    b.participants[1].pending = { targetId: 'a', attackZone: 'legs', blockPair: 'head-chest' };
    b.participants[0].idleRounds = 0;
    b.participants[1].idleRounds = 0;
    G.resolveGroupRound(b, () => 0.5);
  }
  const c = b.participants[2];
  assert.equal(c.alive, false);
  assert.equal(c.fled, true);
  assert.ok(b.log.some((e) => /навмання/.test(e.text)));
  assert.ok(b.log.some((e) => /вибув/.test(e.text)));
});

test('ціль вибула — удар іде іншому живому суперникові', () => {
  const b = { mode: 'ffa', round: 1, log: [], participants: [fighter('a', 0), fighter('b', 1, { alive: false, hp: 0 }), fighter('c', 2)] };
  b.participants[0].pending = { targetId: 'b', attackZone: 'head', blockPair: 'belly-legs' };
  b.participants[2].pending = { targetId: 'a', attackZone: 'head', blockPair: 'belly-legs' };
  withRandom([0.5], () => G.resolveGroupRound(b));
  assert.ok(b.participants[2].hp < 100);
  assert.equal(b.participants[1].hp, 0);
});

test('готовність раунду: усі живі походили або минув час', () => {
  const b = { status: 'active', turnDeadline: new Date(Date.now() + 60000), participants: [fighter('a', 0), fighter('b', 1)] };
  assert.equal(G.readyToResolve(b), false);
  b.participants[0].pending = { attackZone: 'head' };
  b.participants[1].alive = false;
  assert.equal(G.readyToResolve(b), true);
  b.participants[1].alive = true;
  b.turnDeadline = new Date(Date.now() - 1000);
  assert.equal(G.readyToResolve(b), true);
});

test('resolveMelee 1×1 збігається з resolveRound', () => {
  const side = (name) => ({ name, stats, hp: 100, maxHp: 100, attackZone: 'head', blockZones: ['belly', 'legs'], technique: null, tactics: T.emptyTactics(), effects: [] });
  const r1 = withRandom([0.5, 0.3, 0.7], () => T.resolveRound(side('A'), side('B')));
  const r2 = withRandom([0.5, 0.3, 0.7], () => T.resolveMelee([{ ...side('A'), id: 'a', targetId: 'b' }, { ...side('B'), id: 'b', targetId: 'a' }]));
  assert.deepEqual(r1.sides.map((s) => s.hp), r2.fighters.map((f) => f.hp));
  assert.deepEqual(r1.log, r2.log);
});

test('контрудар у групі: по кожному, хто не влучив', () => {
  // c під «Контрударом» (riposte), a і b б'ють у блок.
  const riposteKey = 'riposte';
  assert.ok(T.TECHNIQUES[riposteKey].round.riposte);
  const tactics = { hit: 25, crit: 25, block: 25, dodge: 25, wound: 25 };
  const base = (id, extra) => ({ id, name: id, stats, hp: 100, maxHp: 100, technique: null, tactics: T.emptyTactics(), effects: [], blockZones: ['chest', 'belly'], ...extra });
  const r = withRandom([0.5], () => T.resolveMelee([
    base('a', { targetId: 'c', attackZone: 'chest' }),
    base('b', { targetId: 'c', attackZone: 'belly' }),
    base('c', { targetId: null, attackZone: null, blockZones: ['chest', 'belly'], technique: riposteKey, tactics }),
  ]));
  const ripostes = r.log.filter((e) => /контрудар/.test(e.text));
  assert.equal(ripostes.length, 2);
  assert.ok(r.fighters[0].hp < 100 && r.fighters[1].hp < 100);
});
