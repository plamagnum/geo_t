// Розумні боти: запам'ятовують ходи гравця в цьому бою й шукають у них звички.
// cunning (хитрість, 0…1) — як часто бот діє за розрахунком, а не навмання.
// Решту ходів бот робить випадково, тож навіть найхитріший бот не всевідний.

const { ZONES, BLOCK_PAIRS, chooseBotTurn } = require('./combatEngine');
const { TECHNIQUES, canAfford, chooseBotTechnique } = require('./techniques');

const BLOCK_KEYS = Object.keys(BLOCK_PAIRS);
const MEMORY = 8; // скільки останніх ходів гравця пам'ятає бот

// Хитрість за замовчуванням, якщо в бота її не задано: росте з рівнем.
function defaultCunning(level) {
  return Math.min(0.85, Math.round(Math.max(0, (Number(level) || 1) - 1) * 10) / 100);
}

function cunningOf(bot) {
  const c = bot?.cunning;
  return typeof c === 'number' && c >= 0 ? Math.min(1, c) : defaultCunning(bot?.level);
}

// Вага кожної зони: свіжіші ходи важать більше; повтор останнього удару — ще більше.
function attackWeights(history) {
  const w = Object.fromEntries(ZONES.map((z) => [z, 0]));
  const recent = history.slice(-MEMORY);
  recent.forEach((m, i) => {
    if (w[m.attackZone] !== undefined) w[m.attackZone] += 1 + i / recent.length;
  });
  const n = recent.length;
  if (n >= 2 && recent[n - 1].attackZone === recent[n - 2].attackZone) {
    w[recent[n - 1].attackZone] += 2;
  }
  return w;
}

// Скільки разів гравець прикривав кожну зону.
function blockCoverage(history) {
  const c = Object.fromEntries(ZONES.map((z) => [z, 0]));
  history.slice(-MEMORY).forEach((m) => {
    (BLOCK_PAIRS[m.blockPair] || []).forEach((z) => {
      c[z] += 1;
    });
  });
  return c;
}

function pickMax(scores, rnd) {
  const best = Math.max(...Object.values(scores));
  const keys = Object.keys(scores).filter((k) => scores[k] === best);
  return keys[Math.floor(rnd() * keys.length)];
}

// Хід бота. Повертає { attackZone, blockKey, blockZones, predicted } —
// predicted: зону удару гравця, яку бот прикрив за розрахунком (або null).
function chooseSmartTurn(history = [], cunning = 0, rnd = Math.random) {
  const random = chooseBotTurn();
  if (history.length < 2) return { ...random, predicted: null };

  let { attackZone, blockKey } = random;
  let predicted = null;

  // Блок: прикрити зону, куди гравець, найімовірніше, вдарить, і другу за ймовірністю.
  if (rnd() < cunning) {
    const w = attackWeights(history);
    const guess = pickMax(w, rnd);
    const pairs = BLOCK_KEYS.filter((k) => BLOCK_PAIRS[k].includes(guess));
    blockKey = pickMax(
      Object.fromEntries(pairs.map((k) => [k, BLOCK_PAIRS[k].reduce((s, z) => s + w[z], 0)])),
      rnd
    );
    predicted = guess;
  }

  // Удар: туди, де гравець блокує найрідше.
  if (rnd() < cunning) {
    const cov = blockCoverage(history);
    attackZone = pickMax(Object.fromEntries(ZONES.map((z) => [z, -cov[z]])), rnd);
  }

  return { attackZone, blockKey, blockZones: BLOCK_PAIRS[blockKey], predicted };
}

// Частка ходів, у яких гравець ставив свій найчастіший блок.
function blockHabit(history) {
  const recent = history.slice(-MEMORY);
  if (!recent.length) return 0;
  const counts = {};
  recent.forEach((m) => {
    counts[m.blockPair] = (counts[m.blockPair] || 0) + 1;
  });
  return Math.max(...Object.values(counts)) / recent.length;
}

// Прийом бота: з імовірністю cunning — за правилами, інакше як раніше (навмання).
function chooseSmartTechnique(ctx, history = [], cunning = 0, rnd = Math.random) {
  const { level, tactics, effects = [], hp, maxHp } = ctx;
  if (rnd() >= cunning) return chooseBotTechnique(ctx, rnd);

  const can = (key) => {
    const t = TECHNIQUES[key];
    if (!t || t.study || t.level > level || !canAfford(tactics, key)) return false;
    return !(t.effect && effects.some((e) => e.key === key && e.rounds > 0));
  };
  const hpShare = maxHp ? hp / maxHp : 1;
  // Лише ситуативні прийоми: захист, коли мало HP, і пробиття, коли гравець завжди блокує однаково.
  // Лікування й атакувальні прийоми — як у звичайного бота: інакше хитрість робила б його сильнішим
  // і проти гравця без звичок (перевірено симуляцією).
  const rules = [
    [hpShare < 0.4, 'guard'],
    [hpShare < 0.6, 'stone_skin'],
    [blockHabit(history) >= 0.6, 'break_block'],
  ];
  const hit = rules.find(([when, key]) => when && can(key));
  return hit ? hit[1] : chooseBotTechnique(ctx, rnd);
}

// Запис ходу гравця в пам'ять бота (останні MEMORY ходів).
function rememberMove(history = [], move) {
  return [...history, { attackZone: move.attackZone, blockPair: move.blockPair }].slice(-MEMORY);
}

module.exports = {
  MEMORY,
  defaultCunning,
  cunningOf,
  attackWeights,
  blockCoverage,
  blockHabit,
  chooseSmartTurn,
  chooseSmartTechnique,
  rememberMove,
};
