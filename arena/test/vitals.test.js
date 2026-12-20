const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../src/services/vitals');

const MIN = 60000;

test('відновлення довше на вищих рівнях', () => {
  assert.equal(V.regenFullMinutes(1), 3);
  assert.equal(V.regenFullMinutes(2), 5);
  assert.equal(V.regenFullMinutes(10), 21);
});

test('регенерація: від нуля до повного за regenFullMinutes, без втрати дробових залишків', () => {
  const t0 = Date.UTC(2026, 0, 1);
  const start = { hp: 0, maxHp: 120, hpAt: new Date(t0), level: 1 }; // 3 хв → 1,5 с на 1 HP
  const half = V.regenStep(start, t0 + 1.5 * MIN);
  assert.equal(half.hp, 60);
  // По шматочку: 100 запитів по 1 с дають те саме, що один через 100 с.
  let s = { ...start };
  for (let i = 1; i <= 100; i += 1) {
    const r = V.regenStep(s, t0 + i * 1000);
    s = { ...s, hp: r.hp, hpAt: r.hpAt };
  }
  assert.equal(s.hp, V.regenStep(start, t0 + 100000).hp);
  const full = V.regenStep(start, t0 + 10 * MIN);
  assert.equal(full.hp, 120);
  assert.equal(full.hpAt.getTime(), t0 + 10 * MIN);
  // Рівень 5 — 11 хв.
  assert.equal(V.regenStep({ ...start, level: 5 }, t0 + 5.5 * MIN).hp, 60);
});

test('швидке лікування: з 3 рівня, дорожчає з рівнем, пропорційно втраченому HP', () => {
  assert.equal(V.healPrice(1, 10, 100), null);
  assert.equal(V.healPrice(2, 10, 100), null);
  assert.equal(V.healPrice(3, 0, 100), 20);
  assert.equal(V.healPrice(5, 0, 100), 50);
  assert.equal(V.healPrice(5, 50, 100), 25);
  assert.equal(V.healPrice(5, 99, 100), 5); // мінімум
  assert.equal(V.healPrice(5, 100, 100), 0);
  assert.ok(V.fullHealPrice(10) > V.fullHealPrice(9));
});

test('травма: 10 хвилин, слабшає сила/спритність/інтуїція, важча лишається', () => {
  const now = Date.UTC(2026, 0, 1);
  const light = V.nextInjury(null, 'light', now);
  assert.equal(light.until.getTime(), now + 10 * MIN);
  const stats = { strength: 10, agility: 10, intuition: 5, endurance: 8, armor: 3 };
  const hurt = V.injuredStats(stats, light, now + MIN);
  assert.deepEqual(hurt, { strength: 8, agility: 8, intuition: 4, endurance: 8, armor: 3 });
  const heavy = V.injuredStats(stats, { severity: 'heavy', until: light.until }, now);
  assert.equal(heavy.strength, 6);
  assert.deepEqual(V.injuredStats(stats, light, now + 11 * MIN), stats);
  // Нова легка поверх важкої — лишається важка, час продовжується.
  const again = V.nextInjury({ severity: 'heavy', until: new Date(now + MIN) }, 'light', now);
  assert.equal(again.severity, 'heavy');
  assert.equal(again.until.getTime(), now + 10 * MIN);
  assert.equal(V.injuryView(light, now + 11 * MIN), null);
  assert.equal(V.injuryView(light, now).percent, 20);
});

test('розрив у рівнях: 4 і більше — не можна, адміністратори без обмежень', () => {
  assert.equal(V.levelGapError([{ level: 1 }, { level: 4 }]), null);
  assert.match(V.levelGapError([{ level: 1 }, { level: 5 }]), /розрив/);
  assert.equal(V.levelGapError([{ level: 1 }, { level: 9, role: 'admin' }]), null);
  assert.match(V.levelGapError([{ level: 2 }, { level: 3 }, { level: 6 }]), /2 і 6/);
});
