const mongoose = require('mongoose');
const { WEAPON_TYPES } = require('../services/combatEngine');

const botSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true, trim: true },
    title: { type: String, default: 'Боєць Арени', trim: true },
    level: { type: Number, default: 1, min: 1 },
    rewardXp: { type: Number, default: 35, min: 1 },
    rewardGold: { type: Number, default: 20, min: 0 },
    stats: {
      strength: { type: Number, default: 4, min: 1 },
      agility: { type: Number, default: 4, min: 1 },
      intuition: { type: Number, default: 4, min: 1 },
      endurance: { type: Number, default: 4, min: 1 },
    },
    // Чим б'ється бот: тип зброї з services/combatEngine.js (бонусів речей у бота немає).
    weaponType: { type: String, enum: Object.keys(WEAPON_TYPES), default: 'fists' },
    // Хитрість 0…1: як часто бот діє за розрахунком (вгадує удар, б'є в неприкрите).
    // null — за рівнем (services/botAI.js → defaultCunning).
    cunning: { type: Number, min: 0, max: 1, default: null },
    maxHp: { type: Number, default: 100, min: 20 },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

botSchema.pre('save', function recalcBotHp(next) {
  this.maxHp = 60 + this.stats.endurance * 10 + (this.level - 1) * 15;
  next();
});

// Характеристики для розрахунку бою: стати + тип зброї.
botSchema.methods.combatStats = function combatStats() {
  const s = this.stats || {};
  return {
    strength: s.strength,
    agility: s.agility,
    intuition: s.intuition,
    endurance: s.endurance,
    weaponType: this.weaponType || 'fists',
  };
};

module.exports = mongoose.model('Bot', botSchema);
