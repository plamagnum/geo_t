// Комплекти речей. Річ належить комплекту, якщо в неї Item.set = ключ комплекту.
// Бонус за 2 одягнені речі комплекту — tiers[2], за повний набір (усі 4 слоти) — tiers[4];
// бонуси сходинок додаються (повний набір = бонус за 2 + бонус за 4).
// Ключ зберігається в базі: не перейменовувати.

const SETS = {
  cossack: {
    name: 'Комплект запорожця',
    tiers: {
      2: { agility: 1 },
      4: { strength: 2, agility: 2, endurance: 2 },
    },
  },
  opryshok: {
    name: 'Комплект карпатського опришка',
    tiers: {
      2: { endurance: 2 },
      4: { strength: 2, endurance: 3, armor: 5 },
    },
  },
  nomad: {
    name: 'Комплект сахарського кочівника',
    tiers: {
      2: { agility: 2 },
      4: { agility: 4, intuition: 3, damageMin: 1, damageMax: 2 },
    },
  },
  jarl: {
    name: 'Комплект ярла',
    tiers: {
      2: { strength: 2 },
      4: { strength: 3, endurance: 3, damageMin: 2, damageMax: 4 },
    },
  },
  polar: {
    name: 'Комплект полярника',
    tiers: {
      2: { intuition: 2, armor: 3 },
      4: { intuition: 5, endurance: 4, armor: 8 },
    },
  },
};

const SET_SIZE = 4; // по речі на кожен слот
const BONUS_KEYS = ['strength', 'agility', 'intuition', 'endurance', 'damageMin', 'damageMax', 'armor'];

function isSet(key) {
  return typeof key === 'string' && Object.hasOwn(SETS, key);
}

function emptyBonus() {
  return Object.fromEntries(BONUS_KEYS.map((k) => [k, 0]));
}

// Бонуси комплектів за одягнені речі (масив предметів, можна з null).
// Повертає { bonus, sets: [{ key, name, count, size, active: [2, 4] }] }.
function setBonuses(items) {
  const counts = {};
  (items || []).forEach((it) => {
    if (it && isSet(it.set)) counts[it.set] = (counts[it.set] || 0) + 1;
  });
  const bonus = emptyBonus();
  const sets = Object.entries(counts).map(([key, count]) => {
    const active = Object.keys(SETS[key].tiers).map(Number).filter((n) => count >= n);
    active.forEach((n) => {
      Object.entries(SETS[key].tiers[n]).forEach(([k, v]) => {
        bonus[k] += v;
      });
    });
    return { key, name: SETS[key].name, count, size: SET_SIZE, active };
  });
  return { bonus, sets };
}

// Для інтерфейсу: усі комплекти з бонусами сходинок.
function setsView() {
  return Object.entries(SETS).map(([key, s]) => ({
    key,
    name: s.name,
    size: SET_SIZE,
    tiers: Object.entries(s.tiers).map(([n, b]) => ({ pieces: Number(n), bonuses: b })),
  }));
}

module.exports = { SETS, SET_SIZE, isSet, setBonuses, setsView };
