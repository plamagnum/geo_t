// Тактики і прийоми.
// За події в бою боєць набирає очки тактик (влучання, крити, блоки, ухилення, рани).
// Прийом коштує очки і змінює поточний раунд або діє кілька раундів (ефект).
// Прийоми вибирають у слоти перед боєм; у бою доступні лише вибрані.

const { clamp, randomInt, damageRange, resolveStrike, weaponOf } = require('./combatEngine');

const TACTICS = ['hit', 'crit', 'block', 'dodge', 'wound'];
const TACTIC_LABELS = {
  hit: 'Удари',
  crit: 'Крити',
  block: 'Блоки',
  dodge: 'Ухилення',
  wound: 'Рани',
};
const TACTIC_ICONS = { hit: '⚔️', crit: '💥', block: '🛡️', dodge: '💨', wound: '🩸' };
const TACTIC_CAP = 25;

// Ключ прийому зберігається в базі: не перейменовувати.
//   cost  — скільки очок тактик забирає;
//   level — з якого рівня відкривається; study — замість рівня: стільки завдань на сайті уроків з оцінкою від mark;
//   round — модифікатори лише на цей раунд; effect — на кілька раундів (включно з поточним);
//   heal  — частка максимального HP, яку прийом одразу відновлює.
const TECHNIQUES = {
  power_strike: {
    name: 'Потужний удар',
    desc: 'Удар цього раунду сильніший у 1,5 раза.',
    cost: { hit: 3 },
    level: 1,
    round: { damageMult: 1.5 },
  },
  guard: {
    name: 'Послабити удар',
    desc: 'Шкода по вас цього раунду вдвічі менша.',
    cost: { block: 2 },
    level: 1,
    round: { incomingMult: 0.5 },
  },
  second_wind: {
    name: 'Друге дихання',
    desc: 'Одразу відновлює 15% здоров\'я.',
    cost: { wound: 3 },
    level: 1,
    heal: 0.15,
  },
  sure_strike: {
    name: 'Точний удар',
    desc: 'Від удару цього раунду неможливо ухилитися.',
    cost: { hit: 2, crit: 1 },
    level: 2,
    round: { noDodge: true },
  },
  evasion: {
    name: 'Ухильність',
    desc: '+25% до шансу ухилитися цього раунду.',
    cost: { dodge: 2 },
    level: 2,
    round: { dodgeBonus: 25 },
  },
  break_block: {
    name: 'Пробити блок',
    desc: 'Удар цього раунду проходить крізь блок суперника.',
    cost: { crit: 2 },
    level: 3,
    round: { ignoreBlock: true },
  },
  stone_skin: {
    name: 'Кам\'яна шкіра',
    desc: '+8 броні на 3 раунди.',
    cost: { block: 4 },
    level: 4,
    effect: { rounds: 3, armorBonus: 8 },
  },
  riposte: {
    name: 'Контрудар',
    desc: 'Якщо суперник цього раунду не влучить, ви відповідаєте ударом на половину сили.',
    cost: { block: 2, dodge: 2 },
    level: 5,
    round: { riposte: 0.5 },
  },
  fury: {
    name: 'Лють',
    desc: '+30% шкоди на 3 раунди.',
    cost: { wound: 4, hit: 3 },
    level: 6,
    effect: { rounds: 3, damageMult: 1.3 },
  },
  scholar: {
    name: 'Сила знань',
    desc: 'Удар цього раунду сильніший на 30% і відновлює 10% здоров\'я.',
    cost: { hit: 2, block: 2 },
    study: { count: 3, mark: 10 },
    round: { damageMult: 1.3 },
    heal: 0.1,
  },
};

const DEFAULT_TECHNIQUES = ['power_strike', 'guard'];

// Лише власні ключі каталогу (не «constructor» тощо з прототипу).
function isTechnique(key) {
  return typeof key === 'string' && Object.hasOwn(TECHNIQUES, key);
}
const MAX_SLOTS = 5;

function slotsFor(level) {
  return Math.min(MAX_SLOTS, 2 + Math.floor((Math.max(1, level) - 1) / 3));
}

// Прийоми, з якими персонаж іде в бій: лише відомі й лише стільки, скільки слотів.
function loadoutOf(user) {
  return (user.techniques || []).filter(isTechnique).slice(0, slotsFor(user.level));
}

function emptyTactics() {
  return { hit: 0, crit: 0, block: 0, dodge: 0, wound: 0 };
}

function normTactics(t) {
  const out = emptyTactics();
  TACTICS.forEach((k) => {
    out[k] = Number(t?.[k]) || 0;
  });
  return out;
}

function costText(cost) {
  return Object.entries(cost)
    .map(([k, v]) => `${TACTIC_ICONS[k]}${v}`)
    .join(' ');
}

// progress — { level, studyCount: кількість завдань із оцінкою від study.mark }.
function unlockInfo(key, progress) {
  if (!isTechnique(key)) return { unlocked: false, reason: 'Невідомий прийом' };
  const t = TECHNIQUES[key];
  if (t.study) {
    const have = progress.studyCount || 0;
    return have >= t.study.count
      ? { unlocked: true, reason: '' }
      : {
        unlocked: false,
        reason: `Потрібно ${t.study.count} завдань на сайті уроків з оцінкою від ${t.study.mark} (зараз ${have})`,
      };
  }
  return (progress.level || 1) >= t.level
    ? { unlocked: true, reason: '' }
    : { unlocked: false, reason: `Відкривається з ${t.level} рівня` };
}

function catalogFor(progress) {
  return Object.entries(TECHNIQUES).map(([key, t]) => ({
    key,
    name: t.name,
    desc: t.desc,
    cost: t.cost,
    costText: costText(t.cost),
    level: t.level || null,
    study: t.study || null,
    ...unlockInfo(key, progress),
  }));
}

// Перевіряє набір прийомів для слотів; повертає помилку або null.
function validateLoadout(keys, progress) {
  if (!Array.isArray(keys)) return 'Очікується список прийомів';
  if (new Set(keys).size !== keys.length) return 'Прийом не можна вибрати двічі';
  const slots = slotsFor(progress.level);
  if (keys.length > slots) return `Доступно лише ${slots} слотів для прийомів`;
  for (const key of keys) {
    const info = unlockInfo(key, progress);
    if (!info.unlocked) return `«${isTechnique(key) ? TECHNIQUES[key].name : key}»: ${info.reason}`;
  }
  return null;
}

function canAfford(tactics, key) {
  if (!isTechnique(key)) return false;
  const t = TECHNIQUES[key];
  return Object.entries(t.cost).every(([k, v]) => (tactics?.[k] || 0) >= v);
}

// Чому прийом не можна застосувати зараз (або null).
function techniqueError(key, allowed, tactics) {
  if (!key) return null;
  if (!isTechnique(key)) return 'Невідомий прийом';
  if (!allowed.includes(key)) return 'Цього прийому немає у ваших слотах';
  if (!canAfford(tactics, key)) return `Замало очок тактик для «${TECHNIQUES[key].name}» (${costText(TECHNIQUES[key].cost)})`;
  return null;
}

function addTactic(tactics, key, n) {
  tactics[key] = Math.min(TACTIC_CAP, (tactics[key] || 0) + n);
}

// Модифікатори активних ефектів і прийому цього раунду.
function modsOf(effects, technique) {
  const m = { damageMult: 1, incomingMult: 1, armorBonus: 0, dodgeBonus: 0 };
  const parts = effects
    .filter((e) => e.rounds > 0 && isTechnique(e.key) && TECHNIQUES[e.key].effect)
    .map((e) => TECHNIQUES[e.key].effect);
  if (isTechnique(technique) && TECHNIQUES[technique].round) parts.push(TECHNIQUES[technique].round);
  parts.forEach((p) => {
    if (p.damageMult) m.damageMult *= p.damageMult;
    if (p.incomingMult) m.incomingMult *= p.incomingMult;
    if (p.armorBonus) m.armorBonus += p.armorBonus;
    if (p.dodgeBonus) m.dodgeBonus += p.dodgeBonus;
    if (p.noDodge) m.noDodge = true;
    if (p.ignoreBlock) m.ignoreBlock = true;
    if (p.riposte) m.riposte = Math.max(m.riposte || 0, p.riposte);
  });
  return m;
}

function strikeMods(attacker, defender) {
  return {
    damageMult: attacker.damageMult,
    noDodge: attacker.noDodge,
    ignoreBlock: attacker.ignoreBlock,
    dodgeBonus: defender.dodgeBonus,
    armorBonus: defender.armorBonus,
    incomingMult: defender.incomingMult,
  };
}

// Раунд для будь-якої кількості бійців (групові бої; 1×1 — окремий випадок).
// fighter: { id, name, stats, hp, maxHp, targetId, attackZone, blockZones, technique, tactics, effects }
// targetId — id суперника, якого б'є боєць (null — не б'є).
// Повертає { log, strikes: [{ from, to, ...strike }], fighters: [{ id, hp, tactics, effects, used }] }.
function resolveMelee(list) {
  const fighters = list.map((s) => ({
    ...s,
    tactics: normTactics(s.tactics),
    effects: (s.effects || []).map((e) => ({ key: e.key, rounds: e.rounds })).filter((e) => e.rounds > 0),
    used: null,
  }));
  const byId = new Map(fighters.map((f) => [String(f.id), f]));
  const log = [];

  // 1. Прийоми: списати очки, лікування, ефекти.
  fighters.forEach((s) => {
    const key = s.technique;
    if (!key || !canAfford(s.tactics, key)) return;
    const t = TECHNIQUES[key];
    Object.entries(t.cost).forEach(([k, v]) => {
      s.tactics[k] -= v;
    });
    s.used = key;
    let text = `${s.name} застосував прийом «${t.name}».`;
    if (t.heal) {
      const healed = Math.min(s.maxHp - s.hp, Math.round(s.maxHp * t.heal));
      s.hp += Math.max(0, healed);
      if (healed > 0) text += ` +${healed} HP.`;
    }
    if (t.effect) {
      s.effects = s.effects.filter((e) => e.key !== key);
      s.effects.push({ key, rounds: t.effect.rounds });
    }
    log.push({ type: 'technique', text });
  });

  fighters.forEach((f) => {
    f.mods = modsOf(f.effects, f.used);
  });

  // 2. Удари.
  const strikes = [];
  fighters.forEach((a) => {
    const b = a.targetId != null ? byId.get(String(a.targetId)) : null;
    if (!b || b === a || !a.attackZone) return;
    const st = resolveStrike(a.name, a.stats, b.name, b.stats, a.attackZone, b.blockZones, strikeMods(a.mods, b.mods));
    strikes.push({ ...st, from: a, to: b });
    log.push({ type: st.type, text: st.text });
  });

  // Шкода по парах: від кого → кому.
  const pairKey = (a, b) => `${a.id}→${b.id}`;
  const dealt = new Map();
  const addDealt = (a, b, dmg) => dealt.set(pairKey(a, b), (dealt.get(pairKey(a, b)) || 0) + dmg);
  strikes.forEach((st) => addDealt(st.from, st.to, st.damage));

  // 3. Контрудар: по кожному, хто бив цього бійця й не завдав шкоди.
  fighters.forEach((me) => {
    if (!me.mods.riposte) return;
    strikes
      .filter((st) => st.to === me && st.damage <= 0)
      .forEach(({ from: enemy }) => {
        const { min, max } = damageRange(me.stats);
        const raw = randomInt(min, max) * me.mods.riposte * me.mods.damageMult * enemy.mods.incomingMult;
        const armor = ((enemy.stats.armor || 0) + enemy.mods.armorBonus) * (1 - (weaponOf(me.stats).armorPierce || 0));
        const dmg = Math.max(1, Math.round(raw - armor * 0.45));
        addDealt(me, enemy, dmg);
        log.push({ type: 'hit', text: `${me.name} провів контрудар по ${enemy.name} на -${dmg} HP!` });
      });
  });

  // 4. Очки тактик за результат ударів.
  strikes.forEach((st) => {
    const { from: me, to: enemy } = st;
    if (st.type === 'hit') addTactic(me.tactics, 'hit', 1);
    if (st.type === 'crit') {
      addTactic(me.tactics, 'hit', 1);
      addTactic(me.tactics, 'crit', 1);
    }
    if (st.type === 'block') addTactic(enemy.tactics, 'block', 1);
    if (st.type === 'dodge') addTactic(enemy.tactics, 'dodge', 1);
  });
  // Рана — кожному, кому завдали шкоди (крит — подвійна).
  fighters.forEach((me) => {
    fighters.forEach((enemy) => {
      if ((dealt.get(pairKey(me, enemy)) || 0) <= 0) return;
      const crit = strikes.some((st) => st.from === me && st.to === enemy && st.type === 'crit');
      addTactic(enemy.tactics, 'wound', crit ? 2 : 1);
    });
  });

  // 5. HP.
  fighters.forEach((f) => {
    const taken = fighters.reduce((sum, enemy) => sum + (dealt.get(pairKey(enemy, f)) || 0), 0);
    f.hp = clamp(f.hp - taken, 0, f.maxHp);
  });

  // 6. Ефекти тривають на раунд менше.
  fighters.forEach((s) => {
    s.effects = s.effects.map((e) => ({ key: e.key, rounds: e.rounds - 1 })).filter((e) => e.rounds > 0);
  });

  return {
    log,
    strikes: strikes.map(({ from, to, ...st }) => ({ ...st, from: from.id, to: to.id })),
    fighters: fighters.map((s) => ({ id: s.id, hp: s.hp, tactics: s.tactics, effects: s.effects, used: s.used })),
  };
}

// Один раунд обміну ударами з прийомами (1×1).
// side: { name, stats, hp, maxHp, attackZone, blockZones, technique, tactics, effects }
// Повертає нові hp/tactics/effects обох сторін і записи для логу ({ type, text }).
function resolveRound(sideA, sideB) {
  const result = resolveMelee([
    { ...sideA, id: 0, targetId: 1 },
    { ...sideB, id: 1, targetId: 0 },
  ]);
  return {
    log: result.log,
    strikes: [0, 1].map((i) => {
      const st = result.strikes.find((s) => s.from === i);
      const { from, to, ...rest } = st;
      return rest;
    }),
    sides: result.fighters.map(({ hp, tactics, effects, used }) => ({ hp, tactics, effects, used })),
  };
}

// Бот: інколи застосовує доступний за рівнем прийом, на який вистачає очок.
function chooseBotTechnique({ level, tactics, effects = [], hp, maxHp }, rnd = Math.random) {
  const options = Object.entries(TECHNIQUES)
    .filter(([key, t]) => !t.study && t.level <= level && canAfford(tactics, key))
    .filter(([key, t]) => !(t.heal && hp > maxHp * 0.7))
    .filter(([key, t]) => !(t.effect && effects.some((e) => e.key === key && e.rounds > 0)))
    .map(([key]) => key);
  if (!options.length || rnd() < 0.5) return null;
  return options[Math.floor(rnd() * options.length)];
}

function effectsView(effects) {
  return (effects || [])
    .filter((e) => e.rounds > 0 && isTechnique(e.key))
    .map((e) => ({ key: e.key, name: TECHNIQUES[e.key].name, rounds: e.rounds }));
}

module.exports = {
  TACTICS,
  TACTIC_LABELS,
  TACTIC_ICONS,
  TACTIC_CAP,
  TECHNIQUES,
  DEFAULT_TECHNIQUES,
  isTechnique,
  MAX_SLOTS,
  slotsFor,
  loadoutOf,
  emptyTactics,
  normTactics,
  unlockInfo,
  catalogFor,
  validateLoadout,
  canAfford,
  techniqueError,
  resolveRound,
  resolveMelee,
  chooseBotTechnique,
  effectsView,
};
