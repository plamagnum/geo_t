const mongoose = require('mongoose');

// Очки тактик бійця в одному бою (див. services/techniques.js).
const tacticsSchema = new mongoose.Schema(
  {
    hit: { type: Number, default: 0 },
    crit: { type: Number, default: 0 },
    block: { type: Number, default: 0 },
    dodge: { type: Number, default: 0 },
    wound: { type: Number, default: 0 },
  },
  { _id: false }
);

// Ефект прийому, що діє ще rounds раундів.
const effectSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    rounds: { type: Number, default: 0 },
  },
  { _id: false }
);

// Знімок бойових характеристик на початок бою.
const snapshotStatsSchema = new mongoose.Schema(
  {
    strength: { type: Number, default: 5 },
    agility: { type: Number, default: 5 },
    intuition: { type: Number, default: 5 },
    endurance: { type: Number, default: 5 },
    damageMin: { type: Number, default: 0 },
    damageMax: { type: Number, default: 0 },
    armor: { type: Number, default: 0 },
    weaponType: { type: String, default: 'fists' },
  },
  { _id: false }
);

const logEntrySchema = new mongoose.Schema(
  {
    round: { type: Number, required: true },
    text: { type: String, required: true },
    type: {
      type: String,
      enum: ['hit', 'crit', 'block', 'dodge', 'technique', 'system'],
      default: 'system',
    },
  },
  { _id: false }
);

module.exports = { tacticsSchema, effectSchema, snapshotStatsSchema, logEntrySchema };
