const mongoose = require('mongoose');
const { DEFAULT_TECHNIQUES, slotsFor } = require('../services/techniques');
const { damageRange, weaponOf } = require('../services/combatEngine');
const { setBonuses } = require('../services/sets');
const V = require('../services/vitals');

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
    // Від цього моменту HP відновлюється само (services/vitals.js → regenStep).
    hpAt: { type: Date, default: null },
    // Травма після поразки: слабшає сила, спритність, інтуїція до until.
    injury: {
      type: new mongoose.Schema({ severity: { type: String, enum: Object.keys(V.INJURIES) }, until: Date }, { _id: false }),
      default: null,
    },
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
  return V.injuredStats({
    strength: this.stats.strength + b.strength,
    agility: this.stats.agility + b.agility,
    intuition: this.stats.intuition + b.intuition,
    endurance: this.stats.endurance + b.endurance,
    damageMin: b.damageMin,
    damageMax: b.damageMax,
    armor: b.armor,
    // Без зброї — кулаки; зброя без типу б'є як булава.
    weaponType: this.equipment?.weapon ? this.equipment.weapon.weaponType || 'mace' : 'fists',
  }, this.injury);
};

// Характеристики для бою. Кулачний бій — без речей і комплектів, лише власні стати (і травма).
userSchema.methods.getCombatStats = function getCombatStats({ fists = false } = {}) {
  if (!fists) return this.getEffectiveStats();
  return V.injuredStats({
    strength: this.stats.strength,
    agility: this.stats.agility,
    intuition: this.stats.intuition,
    endurance: this.stats.endurance,
    damageMin: 0,
    damageMax: 0,
    armor: 0,
    weaponType: 'fists',
  }, this.injury);
};

function hpFor(endurance, level) {
  return 60 + endurance * 10 + (level - 1) * 15;
}

userSchema.methods.computeMaxHp = function computeMaxHp() {
  return hpFor(this.getEffectiveStats().endurance, this.level);
};

// Здоров'я на бій: у кулачному бою максимум без бонусів речей до витривалості.
userSchema.methods.combatVitals = function combatVitals({ fists = false } = {}) {
  const maxHp = fists ? hpFor(this.stats.endurance, this.level) : this.maxHp;
  return { hp: Math.min(this.hp, maxHp), maxHp };
};

// HP, що набігли з часу hpAt (у пам'яті; збережеться з наступним save).
userSchema.methods.applyRegen = function applyRegen(now = Date.now()) {
  const step = V.regenStep({ hp: this.hp, maxHp: this.maxHp, hpAt: this.hpAt, level: this.level }, now);
  this.hp = step.hp;
  this.hpAt = step.hpAt;
  return step.gained;
};

// HP після бою чи лікування: відлік відновлення — з цього моменту.
userSchema.methods.setHp = function setHp(hp, now = Date.now()) {
  this.hp = Math.max(0, Math.min(hp, this.maxHp));
  this.hpAt = new Date(now);
};

userSchema.methods.injure = function injure(severity = 'light', now = Date.now()) {
  this.injury = V.nextInjury(this.injury, severity, now);
};

// Поразка: лічильник, травма (у бою «всі проти всіх» — важка) і HP, з якими гравець вийшов з бою.
userSchema.methods.applyDefeat = function applyDefeat({ hp, severity = 'light' } = {}, now = Date.now()) {
  this.losses += 1;
  this.injure(severity, now);
  if (hp != null) this.setHp(hp, now);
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
  this.applyRegen();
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
    injury: V.injuryView(this.injury),
    regen: {
      fullMinutes: V.regenFullMinutes(this.level),
      hpAt: this.hpAt,
      serverNow: Date.now(),
      quickHealLevel: V.QUICK_HEAL_LEVEL,
      // Адміністратор лікується миттєво й безкоштовно; решта — з 3 рівня за золото.
      healPrice: this.role === 'admin' ? 0 : V.healPrice(this.level, this.hp, this.maxHp),
      fullHealPrice: this.level >= V.QUICK_HEAL_LEVEL ? V.fullHealPrice(this.level) : null,
    },
    techniques: this.techniques || [],
    techniqueSlots: slotsFor(this.level),
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('User', userSchema);
