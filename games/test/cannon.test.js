// «Гармата»: цілі, влучання, підказки, бот, рельєф — на справжніх даних обох ігор.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const cannon = require('../src/engines/cannon');
const { heightAt, sight } = require('../src/engines/terrain');
const { games, errors } = require('../src/registry');

const sea = games.get('cannon-sea').data;
const fort = games.get('cannon-fort').data;
// Відтворюваний випадок: помилку легко повторити за номером.
const seeded = (seed) => { let a = seed + 1; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };

// Учень, що все знає: рахує відповідь із прихованого стану.
function perfect(data, s) {
  const m = data.missions[s.mission];
  const t = s.targets[s.mission][s.target];
  if (m.mode === 'geo') {
    const [lat, lon] = t.course ? t.at.map((v, i) => v + t.course[i] * t.speed) : t.at;
    return { type: 'fire', lat: String(Math.abs(lat)), ns: lat < 0 ? 'S' : 'N', lon: String(Math.abs(lon)), ew: lon < 0 ? 'W' : 'E' };
  }
  const map = data.maps[t.map];
  if (m.mode === 'xy') return { type: 'fire', x: map.corner.x * 1000 + t.at[1], y: map.corner.y * 1000 + t.at[0] };
  const position = m.mode === 'relief' ? t.positions.findIndex((p) => sight(map, p, t.at).hit === null) : 0;
  const [dx, dy] = [0, 1].map((i) => t.at[i] - t.positions[position][i]);
  return { type: 'fire', position, azimuth: Math.round((Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360), distance: Math.round(Math.hypot(dx, dy) / 50) * 50 };
}
// Реальні помилки: у переставлених координатах, півкулях, напрямках.
function wrong(a) {
  if (a.lat !== undefined) return { ...a, lat: String((Number(a.lat) + 35) % 80), lon: String((Number(a.lon) + 47) % 170) };
  if (a.x !== undefined) return { ...a, x: a.x + 1700, y: a.y - 1300 };
  return { ...a, azimuth: (a.azimuth + 60) % 360 };
}
function play(data, random, decide) {
  let s = cannon.create(data, { random });
  while (!s.done) {
    const action = s.phase === 'aim' ? decide(s) : { type: 'next' };
    s = cannon.act(data, s, action, { random });
    assert.ok(s.step < 200, 'гра не закінчується');
    const v = cannon.view(data, s);
    for (const p of [v.enemy, ...v.positions, ...v.shots, ...v.botShots]) assert.ok(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1, JSON.stringify(p));
    assert.doesNotMatch(JSON.stringify(v), /NaN|undefined|Infinity/);
  }
  return s;
}
const aiming = (data, mission, random) => {
  let s = cannon.create(data, { random });
  s = { ...s, mission: data.missions.findIndex((m) => m.key === mission) };
  return cannon.act(data, s, { type: 'next' }, { random });
};
const shot = (data, s, action, random = seeded(1)) => cannon.act(data, s, action, { random });

test('дані обох ігор правильні', () => {
  assert.deepEqual(errors, []);
  const broken = structuredClone(fort);
  broken.missions[0].maps = ['нема'];
  broken.missions[1].bot.type = 'terminator';
  broken.endings.pop();
  assert.equal(cannon.validate(broken).length, 3);
});

for (const [name, data] of [['море', sea], ['батарея', fort]]) {
  test(`${name}: точні відповіді дають 100% у кожній з 150 випадкових ігор`, () => {
    for (let i = 0; i < 150; i += 1) {
      const s = play(data, seeded(i), (st) => perfect(data, st));
      const r = cannon.result(data, s);
      assert.deepEqual([r.percent, r.kind, r.answers.length, r.answers.every((a) => a.right)], [100, 'win', data.missions.reduce((n, m) => n + m.targets, 0), true], `гра ${i}`);
    }
  });

  test(`${name}: гра з помилками завжди доходить до кінця, бали й кінцівка відповідають`, () => {
    const kinds = new Set();
    for (let i = 0; i < 150; i += 1) {
      const random = seeded(i);
      const skill = (i % 6) / 5;
      const s = play(data, random, (st) => (random() < skill ? perfect(data, st) : wrong(perfect(data, st))));
      const r = cannon.result(data, s);
      kinds.add(r.kind);
      assert.equal(r.answers.reduce((n, a) => n + a.points, 0), r.right);
      assert.equal(r.answers.length, data.missions.reduce((n, m) => n + m.targets, 0));
      assert.ok(r.answers.every((a) => a.right || a.mistake || a.picked.startsWith('не встигли')));
      if (skill === 0) assert.equal(r.percent, 0);
    }
    assert.deepEqual([...kinds].sort(), ['lose', 'partial', 'win']);
  });
}

test('море: підказка називає саме ту помилку, якої припустилися', () => {
  const at = (point) => { const s = aiming(sea, 'cross', seeded(3)); Object.assign(s.targets[s.mission][0], { map: 'atlantic', at: point }); return s; };
  const mistake = (point, action) => shot(sea, at(point), { type: 'fire', ...action }).shots[0].mistake;
  assert.equal(mistake([-20, -30], { lat: 20, ns: 'N', lon: 30, ew: 'W' }), 'не та півкуля');
  assert.equal(mistake([-20, -30], { lat: 30, ns: 'S', lon: 20, ew: 'W' }), 'переплутано широту й довготу');
  assert.equal(mistake([-20, -30], { lat: 20, ns: 'S', lon: 50, ew: 'W' }), 'неточна довгота');
  assert.equal(mistake([-20, -30], { lat: '20,5', ns: 'S', lon: '31°', ew: 'W' }), '');
  // На екваторі й нульовому меридіані півкулю обирати не обов'язково.
  assert.equal(shot(sea, at([0, 0]), { type: 'fire', lat: 0, lon: 0 }).shots[0].hit, true);
  for (const action of [{ lat: '', ns: 'N', lon: 1, ew: 'E' }, { lat: 95, ns: 'N', lon: 1, ew: 'E' }, { lat: 5, lon: 1, ew: 'E' }, { lat: 5, ns: 'N', lon: 'абв', ew: 'E' }, { lat: [], ns: 'N', lon: {}, ew: 'E' }]) {
    assert.throws(() => shot(sea, at([-20, -30]), { type: 'fire', ...action }), (e) => e.status === 400);
  }
});

test('море: рухому ціль треба випередити, і після промаху вона пливе далі', () => {
  const s = aiming(sea, 'lead', seeded(5));
  Object.assign(s.targets[s.mission][0], { map: 'atlantic', at: [-20, -30], course: [1, 0], speed: 10, km: true });
  assert.match(cannon.view(sea, s).course.text, /на північ.*1 110 км/);
  const late = shot(sea, s, { type: 'fire', lat: 20, ns: 'S', lon: 30, ew: 'W' });
  assert.equal(late.shots[0].mistake, 'стріляє туди, де корабель був');
  const hit = shot(sea, late, { type: 'fire', lat: 0, lon: 30, ew: 'W' });
  assert.deepEqual([hit.last.hit, hit.points, hit.phase], [true, 2, 'report']);
  assert.match(hit.last.why, /1 110 км : 111 км = 10°/);
});

test('батарея: підказки для прямокутних координат і азимута', () => {
  const s = aiming(fort, 'xy', seeded(2));
  Object.assign(s.targets[s.mission][0], { map: 'yar', at: [1450, 2300] }); // X = 67 300, Y = 12 450
  const xy = (x, y) => shot(fort, s, { type: 'fire', x, y });
  assert.equal(xy('67 300', '12450').last.hit, true);
  assert.equal(xy(12450, 67300).shots[0].mistake, 'переплутано X і Y');
  assert.equal(xy(68300, 12450).shots[0].mistake, 'помилка на квадрат сітки');
  assert.equal(xy(67300, 12800).shots[0].mistake, 'неточний Y');
  assert.throws(() => xy(67.3, 12.45), (e) => e.status === 400);

  const p = aiming(fort, 'polar', seeded(2));
  Object.assign(p.targets[p.mission][0], { map: 'yar', at: [3000, 2000], positions: [[1000, 2000]] });
  const polar = (azimuth, distance) => shot(fort, p, { type: 'fire', azimuth, distance }).shots[0];
  assert.equal(polar(92, 1950).hit, true);
  assert.equal(polar(270, 2000).mistake, 'зворотний азимут');
  assert.equal(polar(90, 1200).mistake, 'неточна відстань');
  assert.equal(polar(60, 2000).mistake, 'неточний азимут');
});

test('рельєф: рівно одна позиція бачить ціль, з інших ядро влучає в схил', () => {
  for (let i = 0; i < 120; i += 1) {
    const s = aiming(fort, 'relief', seeded(i));
    for (const t of s.targets[s.mission]) {
      const map = fort.maps[t.map];
      const open = t.positions.filter((p) => sight(map, p, t.at).hit === null);
      assert.equal(open.length, 1, `гра ${i}`);
      // Закриті позиції видно з горизонталей: посередині вище, ніж на обох кінцях.
      for (const p of t.positions) if (p !== open[0]) assert.ok(sight(map, p, t.at).rise >= 10);
    }
    const t = s.targets[s.mission][0];
    const right = perfect(fort, s);
    const position = (right.position + 1) % 3;
    const [dx, dy] = [0, 1].map((c) => t.at[c] - t.positions[position][c]);
    const next = shot(fort, s, { type: 'fire', position, azimuth: (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360, distance: Math.hypot(dx, dy) });
    assert.deepEqual([next.last.hit, next.shots[0].mistake], [false, 'позиція за пагорбом']);
  }
  assert.ok(Math.abs(heightAt(fort.maps.yar, 1500, 2850) - 203) < 5);
});

test('бот: влучний б’є з другого пострілу, нова позиція збиває йому приціл, три влучання завершують завдання', () => {
  const s = aiming(fort, 'relief', seeded(8));
  const miss = (position) => ({ type: 'fire', position, azimuth: 1, distance: 150 });
  const one = shot(fort, s, miss(0));
  assert.deepEqual([one.walls, one.botShots.length], [3, 1]);
  assert.equal(shot(fort, one, miss(0)).walls, 2);
  assert.equal(shot(fort, one, miss(1)).walls, 3);

  let r = s;
  for (let i = 0; r.mission === s.mission && !r.done && i < 30; i += 1) r = shot(fort, r, r.phase === 'aim' ? miss(0) : { type: 'next' });
  assert.equal(r.done, true);
  assert.equal(r.answers.length, 3);
});

test('стан зайвого не показує: наступних цілей і відповідей у view немає', () => {
  const s = aiming(fort, 'relief', seeded(4));
  const v = cannon.view(fort, s);
  assert.deepEqual([v.answers, v.last, v.targets], [[], null, undefined]);
  assert.throws(() => shot(fort, s, { type: 'next' }), (e) => e.status === 400);
  assert.throws(() => shot(fort, s, null), (e) => e.status === 400);
});
