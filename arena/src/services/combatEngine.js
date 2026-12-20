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

// Розкид шкоди від сили та зброї (без броні й криту).
function damageRange(stats) {
  const min = Math.max(3, Math.round(stats.strength * 1.5) + (stats.damageMin || 0));
  const max = Math.max(min, Math.round(stats.strength * 2.4 + 4) + (stats.damageMax || 0));
  return { min, max };
}

// mods — модифікатори прийомів на цей раунд:
//   damageMult (множник шкоди нападника), noDodge, ignoreBlock — від нападника;
//   dodgeBonus, armorBonus, incomingMult — від захисника.
function resolveStrike(attackerName, attackerStats, defenderName, defenderStats, attackZone, defenderBlockZones, mods = {}) {
  const zoneLabel = ZONE_LABELS[attackZone] || attackZone;
  const isBlocked = defenderBlockZones.includes(attackZone) && !mods.ignoreBlock;
  const pierced = defenderBlockZones.includes(attackZone) && mods.ignoreBlock;

  const dodgeChance = mods.noDodge ? 0 : clamp(
    5 + defenderStats.agility * 1.4 - attackerStats.agility * 0.6 + (mods.dodgeBonus || 0),
    3,
    45 + (mods.dodgeBonus || 0)
  );
  const critChance = clamp(
    5 + attackerStats.intuition * 1.5 - defenderStats.intuition * 0.5,
    4,
    50
  );

  const defenderArmor = (defenderStats.armor || 0) + (mods.armorBonus || 0);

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
    const critDamage = applyArmor(Math.round(rawDamage * 1.75));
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
  damageRange,
  resolveStrike,
  chooseBotTurn,
};
