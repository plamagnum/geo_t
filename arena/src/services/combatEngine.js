const ZONES = ['head', 'chest', 'belly', 'legs'];

const ZONE_LABELS = {
  head: 'голову',
  chest: 'груди',
  belly: 'пояс',
  legs: 'ноги',
};

const BLOCK_PAIRS = {
  'head-chest': ['head', 'chest'],
  'chest-belly': ['chest', 'belly'],
  'belly-legs': ['belly', 'legs'],
  'legs-head': ['legs', 'head'],
};

const BLOCK_KEYS = Object.keys(BLOCK_PAIRS);

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomChoice(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// Типи зброї. Ключ зберігається в базі (Item.weaponType, Bot.weaponType): не перейменовувати.
//   power — з яких характеристик складається «сила удару» (сума коефіцієнтів ≈ 1);
//   особливості: dodgeMinus — суперник ухиляється на стільки % рідше; critBonus — +% до шансу криту;
//   critMult — множник критичного удару (звичайно 1,75); armorPierce — яку частку броні ігнорує удар.
const WEAPON_TYPES = {
  fists: {
    name: 'Без зброї',
    power: { strength: 1 },
    trait: 'Б\'є лише силою, без особливостей.',
  },
  knife: {
    name: 'Ніж / кинджал',
    power: { strength: 0.6, agility: 0.4 },
    dodgeMinus: 5,
    trait: 'Точний: суперник ухиляється на 5% рідше.',
  },
  sword: {
    name: 'Меч / шабля',
    power: { strength: 0.6, intuition: 0.4 },
    critBonus: 5,
    trait: 'Гострий: +5% до шансу криту.',
  },
  axe: {
    name: 'Сокира',
    power: { strength: 0.7, endurance: 0.3 },
    critMult: 1.9,
    trait: 'Нищівний: критичний удар ×1,9 замість ×1,75.',
  },
  mace: {
    name: 'Булава / молот',
    power: { strength: 1 },
    armorPierce: 0.3,
    trait: 'Дробить броню: ігнорує 30% броні суперника.',
  },
};

const STAT_SHORT = { strength: 'Сила', agility: 'Спритність', intuition: 'Інтуїція', endurance: 'Витривалість' };

function weaponOf(stats) {
  return WEAPON_TYPES[stats?.weaponType] && Object.hasOwn(WEAPON_TYPES, stats.weaponType)
    ? WEAPON_TYPES[stats.weaponType]
    : WEAPON_TYPES.fists;
}

// «Сила удару»: зважена сума характеристик за типом зброї.
function attackPower(stats) {
  const w = weaponOf(stats);
  return Object.entries(w.power).reduce((sum, [k, c]) => sum + (stats[k] || 0) * c, 0);
}

// Розкид шкоди від сили удару та зброї (без броні й криту).
function damageRange(stats) {
  const power = attackPower(stats);
  const min = Math.max(3, Math.round(power * 1.5) + (stats.damageMin || 0));
  const max = Math.max(min, Math.round(power * 2.4 + 4) + (stats.damageMax || 0));
  return { min, max };
}

// Для інтерфейсу: назва, формула сили удару й особливість кожного типу.
function weaponTypesView() {
  return Object.entries(WEAPON_TYPES).map(([key, w]) => ({
    key,
    name: w.name,
    power: w.power,
    formula: Object.entries(w.power).map(([k, c]) => `${STAT_SHORT[k]} × ${String(c).replace('.', ',')}`).join(' + '),
    trait: w.trait,
  }));
}

// mods — модифікатори прийомів на цей раунд:
//   damageMult (множник шкоди нападника), noDodge, ignoreBlock — від нападника;
//   dodgeBonus, armorBonus, incomingMult — від захисника.
function resolveStrike(attackerName, attackerStats, defenderName, defenderStats, attackZone, defenderBlockZones, mods = {}) {
  const zoneLabel = ZONE_LABELS[attackZone] || attackZone;
  const isBlocked = defenderBlockZones.includes(attackZone) && !mods.ignoreBlock;
  const pierced = defenderBlockZones.includes(attackZone) && mods.ignoreBlock;

  const weapon = weaponOf(attackerStats);
  const dodgeChance = mods.noDodge ? 0 : clamp(
    5 + defenderStats.agility * 1.4 - attackerStats.agility * 0.6 + (mods.dodgeBonus || 0) - (weapon.dodgeMinus || 0),
    weapon.dodgeMinus ? 0 : 3,
    45 + (mods.dodgeBonus || 0)
  );
  const critChance = clamp(
    5 + attackerStats.intuition * 1.5 - defenderStats.intuition * 0.5 + (weapon.critBonus || 0),
    4,
    50 + (weapon.critBonus || 0)
  );

  const defenderArmor = ((defenderStats.armor || 0) + (mods.armorBonus || 0)) * (1 - (weapon.armorPierce || 0));

  const { min: minDmg, max: maxDmg } = damageRange(attackerStats);
  const rawDamage = Math.round(randomInt(minDmg, maxDmg) * (mods.damageMult || 1) * (mods.incomingMult || 1));
  const isCrit = Math.random() * 100 < critChance;
  const isDodged = Math.random() * 100 < dodgeChance;

  const applyArmor = (dmg) => Math.max(1, Math.round(dmg - defenderArmor * 0.45));

  if (isBlocked) {
    if (isCrit) {
      const piercedDamage = applyArmor(Math.max(2, Math.round(rawDamage * 0.65)));
      return {
        damage: piercedDamage,
        type: 'crit',
        text: `${attackerName} завдав критичного удару в ${zoneLabel} і пробив блок ${defenderName} на -${piercedDamage} HP!`,
      };
    }
    return {
      damage: 0,
      type: 'block',
      text: `${defenderName} заблокував удар ${attackerName} у ${zoneLabel}.`,
    };
  }

  if (isDodged) {
    return {
      damage: 0,
      type: 'dodge',
      text: `${defenderName} спритно ухилився від удару ${attackerName} у ${zoneLabel}!`,
    };
  }

  if (isCrit) {
    const critDamage = applyArmor(Math.round(rawDamage * (weapon.critMult || 1.75)));
    return {
      damage: critDamage,
      type: 'crit',
      text: `${attackerName} завдав КРИТИЧНОГО удару в ${zoneLabel} по ${defenderName} на -${critDamage} HP!`,
    };
  }

  const finalDamage = applyArmor(rawDamage);
  return {
    damage: finalDamage,
    type: 'hit',
    text: pierced
      ? `${attackerName} пробив блок ${defenderName} і влучив у ${zoneLabel} на -${finalDamage} HP.`
      : `${attackerName} влучив у ${zoneLabel} по ${defenderName} на -${finalDamage} HP.`,
  };
}

function chooseBotTurn() {
  const attackZone = randomChoice(ZONES);
  const blockKey = randomChoice(BLOCK_KEYS);
  return {
    attackZone,
    blockKey,
    blockZones: BLOCK_PAIRS[blockKey],
  };
}

module.exports = {
  ZONES,
  ZONE_LABELS,
  BLOCK_PAIRS,
  clamp,
  randomInt,
  WEAPON_TYPES,
  weaponOf,
  attackPower,
  damageRange,
  weaponTypesView,
  resolveStrike,
  chooseBotTurn,
};
