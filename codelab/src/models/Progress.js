const mongoose = require('mongoose');

// Прогрес учня на рівні. userId — id облікового запису на сайті уроків.
const progressSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true },
    levelId: { type: String, required: true },
    // Дані учня з сайту на момент останньої спроби (для таблиці вчителя).
    name: { type: String, default: '' },
    grade: { type: Number, default: null },
    classLetter: { type: String, default: '' },
    attempts: { type: Number, default: 0 },
    solved: { type: Boolean, default: false },
    // Спроб до першого розв'язку і зірки за них.
    solvedAttempts: { type: Number, default: null },
    stars: { type: Number, default: 0 },
    solvedAt: { type: Date, default: null },
    // Останні вписані фрагменти — щоб продовжити з того самого місця.
    lastFragments: { type: [String], default: [] },
    lastAt: { type: Date, default: null },
  },
  { timestamps: true }
);

progressSchema.index({ userId: 1, levelId: 1 }, { unique: true });
progressSchema.index({ grade: 1, classLetter: 1 });

module.exports = mongoose.model('Progress', progressSchema);
