const mongoose = require('mongoose');

// Одне проходження гри. userId — id облікового запису на сайті уроків.
const runSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    // Дані учня на момент гри (для рекордів і таблиці вчителя).
    name: { type: String, default: '' },
    role: { type: String, default: 'student' },
    grade: { type: Number, default: null },
    classLetter: { type: String, default: '' },
    school: { type: String, default: '' },
    game: { type: String, required: true },
    // id роботи на сайті, якщо гру видав учитель; null — вільна гра.
    ref: { type: String, default: null },
    status: { type: String, enum: ['playing', 'finished'], default: 'playing' },
    step: { type: Number, default: 0 },
    state: { type: mongoose.Schema.Types.Mixed, required: true },
    result: { type: mongoose.Schema.Types.Mixed, default: null },
    percent: { type: Number, default: null },
    finishedAt: { type: Date, default: null },
    // Чи знає сайт про завершення (лише для завдань).
    notified: { type: Boolean, default: false },
  },
  { timestamps: true, minimize: false }
);

runSchema.index({ ref: 1 }, { unique: true, partialFilterExpression: { ref: { $type: 'string' } } });
runSchema.index({ userId: 1, game: 1, status: 1 });
runSchema.index({ game: 1, status: 1, percent: -1 });

module.exports = mongoose.model('Run', runSchema);
