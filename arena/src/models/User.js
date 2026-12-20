const mongoose = require('mongoose');
const { DEFAULT_TECHNIQUES, slotsFor } = require('../services/techniques');
const { damageRange, weaponOf } = require('../services/combatEngine');
const { setBonuses } = require('../services/sets');

const statsSchema = new mongoose.Schema(
  {
    strength: { type: Number, default: 5, min: 1 },
    agility: { type: Number, default: 5, min: 1 },
    intuition: { type: Number, default: 5, min: 1 },
    endurance: { type: Number, default: 5, min: 1 },
  },
  { _id: false }
);

const equipmentSchema = new mongoose.Schema(
  {
    weapon: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', default: null },
    armor: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', default: null },
    helmet: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', default: null },
    ring: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', default: null },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      minlength: 3,
      maxlength: 24,
    },
    passwordHash: {
      type: String,
      required: true,
    },
    role: {
      type: String,
      enum: ['player', 'admin'],
      default: 'player',
    },
    // Обліковий запис на сайті уроків (вхід через нього). Ім'я й клас бачить лише адміністратор.
    geoUserId: { type: String, default: undefined, unique: true, sparse: true },
    realName: { type: String, default: '' },
    className: { type: String, default: '' },
    level: { type: Number, default: 1, min: 1 },
    xp: { type: Number, default: 0, min: 0 },
    gold: { type: Number, default: 80, min: 0 },
    wins: { type: Number, default: 0, min: 0 },
    losses: { type: Number, default: 0, min: 0 },
    freeStats: { type: Number, default: 3, min: 0 },
    stats: {
      type: statsSchema,
      default: () => ({ strength: 5, agility: 5, intuition: 5, endurance: 5 }),
    },
    inventory: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Item' }],
      default: [],
    },
    equipment: {
      type: equipmentSchema,
      default: () => ({ weapon: null, armor: null, helmet: null, ring: null }),
    },
    // Прийоми у слотах (ключі з services/techniques.js); кількість слотів залежить від рівня.
    techniques: { type: [String], default: () => [...DEFAULT_TECHNIQUES] },
    // Остання активність (services/events.js). IP і браузер стираються через LOG_RETENTION_DAYS.
    lastSeenAt: { type: Date, default: null },
    lastIp: { type: String, default: '' },
    lastUa: { type: String, default: '' },
    maxHp: { type: Number, default: 110, min: 10 },
    hp: { type: Number, default: 110, min: 0 },
  },
  { timestamps: true }
);

userSchema.methods.getEquipmentBonuses = function getEquipmentBonuses() {
  const totals = {
    strength: 0,
    agility: 0,
    intuition: 0,
    endurance: 0,
    damageMin: 0,
    damageMax: 0,
    armor: 0,
  };
  const eq = this.equipment || {};
  const worn = ['weapon', 'armor', 'helmet', 'ring'].map((slot) => eq[slot]).filter((it) => it && it.bonuses);
  // Бонус комплектів (services/sets.js) — до бонусів речей.
  Object.entries(setBonuses(worn).bonus).forEach(([k, v]) => {
    totals[k] += v;
  });
  ['weapon', 'armor', 'helmet', 'ring'].forEach((slot) => {
    const item = eq[slot];
    if (item && item.bonuses) {
      totals.strength += item.bonuses.strength || 0;
      totals.agility += item.bonuses.agility || 0;
      totals.intuition += item.bonuses.intuition || 0;
      totals.endurance += item.bonuses.endurance || 0;
      totals.damageMin += item.bonuses.damageMin || 0;
      totals.damageMax += item.bonuses.damageMax || 0;
      totals.armor += item.bonuses.armor || 0;
    }
  });
  return totals;
};

userSchema.methods.getEffectiveStats = function getEffectiveStats() {
  const b = this.getEquipmentBonuses();
  return {
    strength: this.stats.strength + b.strength,
    agility: this.stats.agility + b.agility,
    intuition: this.stats.intuition + b.intuition,
    endurance: this.stats.endurance + b.endurance,
    damageMin: b.damageMin,
    damageMax: b.damageMax,
    armor: b.armor,
    // Без зброї — кулаки; зброя без типу б'є як булава.
    weaponType: this.equipment?.weapon ? this.equipment.weapon.weaponType || 'mace' : 'fists',
  };
};

userSchema.methods.computeMaxHp = function computeMaxHp() {
  const eff = this.getEffectiveStats();
  return 60 + eff.endurance * 10 + (this.level - 1) * 15;
};

userSchema.methods.recalcVitals = function recalcVitals(fullHeal = false) {
  this.maxHp = this.computeMaxHp();
  if (fullHeal || this.hp > this.maxHp) {
    this.hp = this.maxHp;
  }
};

userSchema.methods.addXp = function addXp(amount) {
  this.xp += amount;
  let leveledUp = false;
  while (this.xp >= this.level * 100) {
    this.xp -= this.level * 100;
    this.level += 1;
    this.freeStats += 3;
    leveledUp = true;
  }
  this.recalcVitals(leveledUp);
  return leveledUp;
};

userSchema.methods.populateGear = async function populateGear() {
  await this.populate([
    { path: 'inventory' },
    { path: 'equipment.weapon' },
    { path: 'equipment.armor' },
    { path: 'equipment.helmet' },
    { path: 'equipment.ring' },
  ]);
  return this;
};

userSchema.methods.toSafeJSON = function toSafeJSON() {
  const effectiveStats = this.getEffectiveStats();
  return {
    id: this._id,
    username: this.username,
    role: this.role,
    linked: Boolean(this.geoUserId),
    level: this.level,
    xp: this.xp,
    nextLevelXp: this.level * 100,
    gold: this.gold,
    wins: this.wins,
    losses: this.losses,
    freeStats: this.freeStats,
    stats: this.stats,
    effectiveStats,
    damage: damageRange(effectiveStats),
    sets: setBonuses(['weapon', 'armor', 'helmet', 'ring'].map((k) => this.equipment?.[k]).filter((it) => it && it.bonuses)).sets,
    weapon: { type: effectiveStats.weaponType, name: weaponOf(effectiveStats).name, trait: weaponOf(effectiveStats).trait },
    inventory: this.inventory || [],
    equipment: this.equipment || { weapon: null, armor: null, helmet: null, ring: null },
    hp: this.hp,
    maxHp: this.maxHp,
    techniques: this.techniques || [],
    techniqueSlots: slotsFor(this.level),
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('User', userSchema);
