// «Дуель»: координати, влучання, наслідки втрат, накази табору — на справжніх даних гри.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const duel = require('../src/engines/duel');
const { games, errors } = require('../src/registry');

const { data } = games.get('two-forts');
const seeded = (seed) => { let a = seed + 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const quiet = { type: 'order', shots: [], camp: null };
// Відома розстановка: щоб нічого не зачепити випадково, будівлі стоять далеко одна від одної.
const PLACES = [
  { hq: [300, 300], bat1: [400, 3700], bat2: [1200, 3700], depot: [2000, 3600], granary: [400, 2300], forge: [2300, 2300], tower: [1900, 400] },
  { hq: [5700, 3700], bat1: [5600, 300], bat2: [4800, 300], depot: [3900, 300], granary: [5600, 1900], forge: [3700, 1600], tower: [3800, 3700] },
];
function battle(mode = 'xy', seed = 1) {
  const random = seeded(seed);
  let s = duel.create(data, { mode, random });
  s.map = 'brid';
  s.sides.forEach((side, i) => {
    for (const [k, at] of Object.entries(PLACES[i])) { side.objects[k].at = at; side.objects[k].seen = false; }
    for (const [k, d] of [['wagon', 1500], ['boat', i ? 3000 : 900]]) side.objects[k] = { ...side.objects[k], ...duel.ride(data.maps.brid, i, k, { d, dir: 1 }), hp: 2 };
  });
  s = duel.act(data, s, 0, { type: 'ready' }, { random });
  assert.equal(s.phase, 'placing');
  return duel.act(data, s, 1, { type: 'ready' }, { random });
}
const xy = (at) => ({ a: String(65000 + at[1]), b: String(11000 + at[0]) });
const round = (s, a = quiet, b = quiet) => { const random = seeded(7); return duel.act(data, duel.act(data, s, 0, a, { random }), 1, b, { random }); };
const fire = (gun, coords) => ({ gun, ...coords });
const shoot = (...shots) => ({ type: 'order', shots, camp: null });

test('гру завантажено без помилок, розстановка завжди за правилами', () => {
  assert.deepEqual(errors, []);
  assert.deepEqual(duel.validate(data), []);
  for (let i = 0; i < 200; i += 1) {
    const s = duel.create(data, { mode: 'xy', random: seeded(i) });
    s.sides.forEach((side, me) => {
      const all = Object.entries(PLACES[0]).map(([k]) => side.objects[k].at);
      all.forEach((at, j) => assert.equal(duel.blocked(data.maps[s.map], me, at, all.filter((_, n) => n !== j)), ''));
    });
    const known = (n) => Object.keys(s.sides[n].objects).filter((k) => s.sides[n].objects[k].seen).join();
    assert.equal(known(0), known(1));
  }
  assert.throws(() => duel.create(data, { mode: 'constructor' }), /спосіб/);
});

test('три способи наведення дають ту саму точку; точність вирішує, скільки шкоди', () => {
  const target = PLACES[1].forge;
  const from = PLACES[0].bat1;
  const coords = {
    plain: { a: '3,7', b: '1,6' },
    xy: { a: '66 600', b: '14700 м' },
    polar: { a: String(Math.round(((Math.atan2(target[0] - from[0], target[1] - from[1]) * 180) / Math.PI + 360) % 360)), b: String(Math.round(duel.distance(target, from) / 10) * 10) },
  };
  for (const [mode, c] of Object.entries(coords)) {
    const s = round(battle(mode), shoot(fire('bat1', c)));
    assert.equal(s.sides[1].objects.forge.hp, 0, mode);
    assert.equal(s.sides[0].stats.direct, 1);
    assert.equal(duel.score(data, s.sides[1]), 2);
  }
  assert.equal(round(battle(), shoot(fire('bat1', xy([3900, 1600])))).sides[1].objects.forge.hp, 1);
  assert.equal(round(battle(), shoot(fire('bat1', xy([4010, 1600])))).sides[1].objects.forge.hp, 2);
});

test('неможливі координати пояснюються й не витрачають постріл', () => {
  const s = battle();
  const check = (shot, re, st = s) => assert.throws(() => duel.act(data, st, 0, shoot(fire('bat1', shot))), (e) => { assert.equal(e.status, 400); assert.match(e.message, re); return true; });
  check({ a: '14700', b: '66600' }, /переплутано/);
  check({ a: '80000', b: '14000' }, /X на цій карті — від 65 000 до 69 000 м/);
  check({ a: '66000', b: 'абв' }, /Введіть число: Y/);
  check({ a: '66600', b: '' }, /Введіть число/);
  check({ a: '66000', b: '11500' }, /вашому березі/);
  check({ a: '270', b: '3000' }, /за межами карти/, battle('polar'));
  check({ a: '400', b: '3000' }, /від 0° до 360°/, battle('polar'));
  check({ a: '90', b: '12' }, /у метрах/, battle('polar'));
  assert.throws(() => duel.act(data, s, 0, { type: 'order', shots: [fire('hq', xy([4000, 1000]))] }), /не стріляє/);
  assert.throws(() => duel.act(data, s, 0, { type: 'order', shots: [null] }), /Незрозумілий/);
  assert.throws(() => duel.act(data, s, 0, null), /Невідома/);
});

test('кожна втрата змінює гру', () => {
  const lose = (k, me = 1) => { const s = battle(); s.sides[me].objects[k].hp = 0; return s; };
  const guns = (s) => duel.view(data, s, 1).guns.map((g) => g.key);
  assert.deepEqual(guns(battle()), ['bat1', 'bat2']);
  assert.deepEqual(guns(lose('bat1')), ['bat2']);
  const none = lose('bat1'); none.sides[1].objects.bat2.hp = 0;
  assert.deepEqual(guns(none), ['hq'], 'без батарей стріляє мортира зі ставки');
  const camp = (s) => duel.view(data, s, 1).camp;
  assert.match(camp(lose('forge')).repair, /кузню/);
  assert.match(camp(lose('wagon')).move, /обоз/);
  assert.match(camp(lose('granary')).scout, /голодні/);
  assert.equal(camp(round(lose('granary'))).scout, '', 'голодні слухаються через раунд');
  const spent = (s) => { s.sides[1].powder = 1; return round(s).sides[1].powder; };
  assert.deepEqual([spent(battle()), spent(lose('wagon'))], [3, 2]);
  const smoke = (s) => round(s, shoot(fire('bat1', xy([4500, 2600])))).sides[1].smoke[0];
  assert.deepEqual([smoke(battle()).r, smoke(lose('boat')).r], [250, 500]);
  for (let i = 0; i < 30; i += 1) { const c = duel.act(data, duel.act(data, battle(), 0, shoot(fire('bat1', xy([4500, 2600]))), { random: seeded(i) }), 1, quiet, { random: seeded(i) }).sides[1].smoke[0]; assert.ok(duel.distance(c.at, PLACES[0].bat1) <= c.r); }
});

test('пороховий склад вибухає: шкода сусідам і менший запас', () => {
  const s = battle();
  s.sides[1].objects.bat2.at = [4300, 500];
  const after = round(s, shoot(fire('bat1', xy(PLACES[1].depot))));
  assert.deepEqual([after.sides[1].objects.depot.hp, after.sides[1].objects.bat2.hp, after.sides[1].objects.bat1.hp], [0, 1, 2]);
  assert.equal(after.sides[1].powder, 3);
  assert.equal(duel.view(data, after, 1).powder.max, 3);
});

test('ставка після влучання переїжджає, а знищена — кінець гри', () => {
  let s = round(battle(), shoot(fire('bat1', xy(PLACES[1].hq))));
  const hq = s.sides[1].objects.hq;
  assert.deepEqual([hq.hp, hq.seen, s.done], [2, false, false]);
  assert.notDeepEqual(hq.at, PLACES[1].hq);
  s = round(s, shoot(fire('bat1', xy(hq.at))));
  assert.deepEqual([s.done, s.winner, s.reason], [true, 0, 'hq']);
  assert.throws(() => duel.act(data, s, 0, quiet), /закінчено/);
  assert.equal(duel.view(data, s, 1).result.win, false);
});

test('обоз і чайка рухаються: стріляти треба з випередженням', () => {
  const s = battle();
  const { at } = s.sides[1].objects.wagon;
  s.sides[1].objects.wagon.seen = true;
  const next = duel.ride(data.maps.brid, 1, 'wagon', s.sides[1].objects.wagon).at;
  assert.ok(Math.abs(duel.distance(at, next) - 500) < 3);
  const late = round(s, shoot(fire('bat1', xy(at))));
  assert.equal(late.sides[0].report.shots[0].mistake, 'не врахували рух цілі');
  assert.equal(round(s, shoot(fire('bat1', xy(next)))).sides[1].objects.wagon.hp, 0);
  for (const map of Object.values(data.maps)) for (const me of [0, 1]) for (const kind of ['wagon', 'boat']) {
    let o = { d: 700 + (me && kind === 'boat' ? 2200 : 0), dir: 1 };
    for (let i = 0; i < 40; i += 1) { o = duel.ride(map, me, kind, o); assert.ok(o.at[0] >= 0 && o.at[0] <= 6000 && o.at[1] >= 0 && o.at[1] <= 4000); if (kind === 'wagon') assert.equal(o.at[0] < 3000, me === 0); }
  }
});

test('підказка називає помилку, але лише щодо відомих цілей', () => {
  const s = battle();
  const hint = (shot, st = s) => round(st, shoot(fire('bat1', shot))).sides[0].report.shots[0];
  assert.match(hint(xy([3700, 2600])).hint, /немає жодної відомої/);
  s.sides[1].objects.forge.seen = true;
  assert.equal(hint(xy([3700, 2600])).mistake, 'помилка на квадрат сітки');
  assert.match(hint(xy([4100, 1950])).hint, /на 350 м північніше і на 400 м східніше від цілі «Кузня»/);
  const p = battle('polar');
  p.sides[1].objects.granary.seen = true;
  p.sides[0].objects.bat1.at = [2500, 2000];
  assert.equal(hint({ a: '70', b: '3100' }, p).mistake, 'неточний азимут');
  assert.equal(hint({ a: '92', b: '2500' }, p).mistake, 'неточна відстань');
});

test('накази табору: розвідка, ремонт, перевезення, порох', () => {
  const camp = (type, more = {}) => ({ type: 'order', shots: [], camp: { type, ...more } });
  const s = battle();
  const seen = (st) => Object.keys(st.sides[1].objects).filter((k) => st.sides[1].objects[k].seen);
  const scouted = seen(round(s, camp('scout')));
  assert.equal(scouted.length, 1);
  assert.notEqual(scouted[0], 'hq', 'ставку розвідка спершу не знаходить');
  const blind = battle(); blind.sides[0].objects.tower.hp = 0;
  assert.deepEqual([seen(round(blind, camp('scout'))).length, round(blind, camp('scout')).sides[0].smoke[0].r], [0, 500]);
  assert.throws(() => duel.act(data, s, 0, camp('repair', { target: 'hq' })), /усе ціле/);
  s.sides[0].objects.hq.hp = 1;
  assert.equal(round(s, camp('repair', { target: 'hq' })).sides[0].objects.hq.hp, 2);
  assert.throws(() => duel.act(data, s, 0, camp('repair', { target: '__proto__' })), /що лагодити/);
  s.sides[0].objects.hq.seen = true;
  const move = (x, y, target = 'hq') => camp('move', { target, at: { x: x / 6000, y: 1 - y / 4000 } });
  const moved = round(s, move(900, 1200)).sides[0].objects.hq;
  assert.deepEqual([moved.at, moved.seen], [[900, 1200], false]);
  assert.throws(() => duel.act(data, s, 0, move(2000, 1700)), /не далі/);
  assert.throws(() => duel.act(data, s, 0, move(100, 300)), /краю/);
  assert.throws(() => duel.act(data, s, 0, camp('move', { target: 'hq', at: { x: NaN, y: 0 } })), /Покажіть/);
  assert.throws(() => duel.act(data, s, 0, move(900, 1200, 'wagon')), /що перевезти/);
  assert.equal(round(s, camp('powder')).sides[0].powder, 11);
  s.sides[0].powder = 1;
  assert.throws(() => duel.act(data, s, 0, shoot(fire('bat1', xy([4500, 2600])), fire('bat2', xy([4500, 2700])))), /Пороху лише на 1/);
});

test('час: пропуск раунду, поразка після двох пропусків, здача', () => {
  let s = duel.act(data, battle(), 0, shoot(fire('bat1', xy([4500, 2600]))));
  s = duel.timeout(data, s);
  assert.deepEqual([s.round, s.sides[1].missed, s.sides[1].report.skipped], [2, 1, true]);
  s = duel.timeout(data, duel.act(data, s, 0, quiet));
  assert.deepEqual([s.done, s.winner, s.reason], [true, 0, 'away']);
  const both = duel.timeout(data, duel.timeout(data, battle()));
  assert.deepEqual([both.done, both.winner], [true, null]);
  const auto = duel.act(data, duel.act(data, battle(), 1, { ...quiet, auto: true }), 0, quiet);
  assert.deepEqual([auto.sides[1].missed, auto.sides[0].missed], [1, 0]);
  assert.deepEqual([duel.act(data, battle(), 1, { type: 'surrender' }).winner], [0]);
});

test('суперник бачить лише те, що розвідано', () => {
  const s = battle();
  const v = duel.view(data, s, 0);
  assert.ok(v.foe.every((o) => !o.known && o.x === undefined && o.hp === undefined && !o.course));
  s.sides[1].objects.forge.seen = true;
  assert.equal(duel.view(data, s, 0).foe.filter((o) => o.x !== undefined).length, 1);
  const waiting = duel.view(data, duel.act(data, s, 1, shoot(fire('bat1', xy([1000, 1000])))), 0);
  assert.ok(waiting.foeReady && !JSON.stringify(waiting).includes('66 000'), 'наказ суперника не видно');
  const over = duel.view(data, duel.act(data, s, 1, { type: 'surrender' }), 0);
  assert.ok(over.foe.every((o) => o.x !== undefined), 'після гри карту відкрито');
});

test('ігри з ботами завжди закінчуються, стан не псується, точніший перемагає', () => {
  let strong = 0;
  for (let i = 0; i < 120; i += 1) {
    const random = seeded(i);
    let s = duel.create(data, { mode: duel.MODES[i % 3], random });
    const levels = i % 2 ? ['hard', 'easy'] : ['easy', 'hard'];
    let steps = 0;
    while (!s.done) {
      s = duel.bot(data, duel.bot(data, s, 0, levels[0], { random }), 1, levels[1], { random });
      for (const side of s.sides) {
        assert.ok(side.powder >= 0 && side.powder <= 12);
        for (const [k, o] of Object.entries(side.objects)) assert.ok(o.hp >= 0 && o.hp <= data.objects[k].hp && o.at.every(Number.isFinite), k);
      }
      duel.view(data, s, 0); duel.view(data, s, 1);
      steps += 1; assert.ok(steps < 20);
    }
    if (s.winner !== null && levels[s.winner] === 'hard') strong += 1;
  }
  assert.ok(strong > 100, `точний бот виграв ${strong} зі 120`);
});
