const mongoose = require('mongoose');
const { tacticsSchema, effectSchema, snapshotStatsSchema, logEntrySchema } = require('./combatParts');

// Груповий бій: дві команди (2×2, 3×3) або всі проти всіх (3–6 бійців).
const MODES = ['team2', 'team3', 'ffa'];

const moveSchema = new mongoose.Schema(
  {
    targetId: { type: mongoose.Schema.Types.ObjectId, default: null },
    attackZone: { type: String, default: null },
    blockPair: { type: String, default: null },
    technique: { type: String, default: null },
  },
  { _id: false }
);

const participantSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    username: { type: String, required: true },
    level: { type: Number, required: true },
    role: { type: String, default: 'player' },
    // Номер команди; у «всі проти всіх» кожен сам собі команда.
    team: { type: Number, default: 0 },
    hp: { type: Number, default: 0 },
    maxHp: { type: Number, default: 0 },
    stats: { type: snapshotStatsSchema, default: null },
    techniques: { type: [String], default: [] },
    tactics: { type: tacticsSchema, default: () => ({}) },
    effects: { type: [effectSchema], default: [] },
    alive: { type: Boolean, default: true },
    fled: { type: Boolean, default: false },
    // Підсумок (нагорода/поразка) уже записано гравцю — він вільний для інших боїв.
    settled: { type: Boolean, default: false },
    result: { type: String, default: '' }, // won | lost | draw | fled
    reward: {
      xp: { type: Number, default: 0 },
      gold: { type: Number, default: 0 },
    },
    // Скільки раундів поспіль не ходив сам (час вийшов).
    idleRounds: { type: Number, default: 0 },
    pending: { type: moveSchema, default: null },
  },
  { _id: false }
);

const groupBattleSchema = new mongoose.Schema(
  {
    mode: { type: String, enum: MODES, required: true },
    // Скільки бійців потрібно (2×2 — 4, 3×3 — 6, всі проти всіх — 3…6).
    size: { type: Number, required: true, min: 3, max: 6 },
    fists: { type: Boolean, default: false },
    creatorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    status: {
      type: String,
      enum: ['waiting', 'active', 'finished', 'cancelled'],
      default: 'waiting',
      index: true,
    },
    round: { type: Number, default: 0 },
    // До цього часу треба зробити хід; хто не встиг — б'ється навмання.
    turnDeadline: { type: Date, default: null },
    participants: { type: [participantSchema], default: [] },
    winnerTeam: { type: Number, default: null },
    isDraw: { type: Boolean, default: false },
    log: { type: [logEntrySchema], default: [] },
  },
  // Кілька гравців ходять одночасно: збереження з перевіркою версії, щоб раунд не порахувався двічі.
  { timestamps: true, optimisticConcurrency: true }
);

groupBattleSchema.index({ 'participants.userId': 1, status: 1 });

module.exports = mongoose.model('GroupBattle', groupBattleSchema);
module.exports.MODES = MODES;
