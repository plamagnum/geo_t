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

module.exports = { tacticsSchema, effectSchema };
