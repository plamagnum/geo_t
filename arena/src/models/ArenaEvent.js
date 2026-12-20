const mongoose = require('mongoose');

// Журнал подій арени: входи, бої, покупки, нагороди, зміни адміністратором.
// gold/xp — зміна золота й досвіду гравця. ip і ua (браузер) — того, хто виконав дію;
// їх стирають через LOG_RETENTION_DAYS (services/events.js), а саму подію лишають для статистики.
const EVENT_TYPES = ['login', 'sso', 'register', 'pve', 'pvp', 'group', 'heal', 'buy', 'sell', 'study', 'quiz', 'admin'];

const arenaEventSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    username: { type: String, default: '' },
    type: { type: String, enum: EVENT_TYPES, required: true },
    // pve/pvp: won | lost | draw | fled
    result: { type: String, default: '' },
    gold: { type: Number, default: 0 },
    xp: { type: Number, default: 0 },
    item: {
      id: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', default: null },
      name: { type: String, default: '' },
      slot: { type: String, default: '' },
    },
    // Суперник (бот або гравець), назва завдання тощо.
    details: { type: String, default: '' },
    ip: { type: String, default: '' },
    ua: { type: String, default: '' },
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

arenaEventSchema.index({ user: 1, createdAt: -1 });
arenaEventSchema.index({ type: 1, createdAt: -1 });
arenaEventSchema.index({ ip: 1, createdAt: -1 });

module.exports = mongoose.model('ArenaEvent', arenaEventSchema);
module.exports.EVENT_TYPES = EVENT_TYPES;
