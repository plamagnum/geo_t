const mongoose = require('mongoose');

// Золото за запитання з сайту уроків: одне на запитання для облікового запису на сайті.
// Унікальний ключ гарантує, що повторна чи паралельна відповідь золото не подвоїть.
const quizRewardSchema = new mongoose.Schema(
  {
    geoUser: { type: String, required: true },
    question: { type: String, required: true },
    gold: { type: Number, required: true },
  },
  { timestamps: true }
);

quizRewardSchema.index({ geoUser: 1, question: 1 }, { unique: true });

module.exports = mongoose.model('QuizReward', quizRewardSchema);
