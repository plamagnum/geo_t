const mongoose = require('mongoose');

// Партія на двох (рушій duel). Гравець 0 створив гру, гравець 1 приєднався або це бот (userId: null).
const matchSchema = new mongoose.Schema(
  {
    game: { type: String, required: true },
    code: { type: String, required: true },
    school: { type: String, default: '' },
    mode: { type: String, required: true },
    pace: { type: Number, required: true }, // секунд на раунд
    bot: { type: String, default: null }, // рівень бота; null — грають двоє людей
    // Реванш: приєднатися може лише цей учень.
    invited: { type: String, default: null },
    status: { type: String, enum: ['waiting', 'playing', 'finished'], default: 'waiting' },
    players: [{ _id: false, userId: { type: String, default: null }, name: String, role: String, grade: Number, classLetter: String }],
    state: { type: mongoose.Schema.Types.Mixed, required: true },
    rev: { type: Number, default: 0 },
    deadline: { type: Date, default: null },
    // Коли творець востаннє був на сторінці: покинуті виклики в списку не показуємо.
    seenAt: { type: Date, default: Date.now },
    finishedAt: { type: Date, default: null },
    next: { type: String, default: null },
  },
  { timestamps: true, minimize: false }
);

matchSchema.index({ status: 1, school: 1, seenAt: -1 });
matchSchema.index({ 'players.userId': 1, status: 1 });
matchSchema.index({ code: 1 }, { unique: true, partialFilterExpression: { status: 'waiting' } });

module.exports = mongoose.model('Match', matchSchema);
