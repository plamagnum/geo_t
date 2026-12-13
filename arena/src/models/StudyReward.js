const mongoose = require('mongoose');

// Нагорода за завдання з сайту уроків: одна на завдання. Якщо оцінку покращено,
// доплачується різниця (mark — оцінка, за яку вже нараховано). Ключ — обліковий запис
// на сайті (geoUser), а не персонаж: якщо персонажа видалити, нагороди не нарахуються вдруге.
const studyRewardSchema = new mongoose.Schema(
  {
    geoUser: { type: String, required: true },
    assignment: { type: String, required: true },
    title: { type: String, default: '' },
    mark: { type: Number, required: true },
    gold: { type: Number, default: 0 },
    xp: { type: Number, default: 0 },
  },
  { timestamps: true }
);

studyRewardSchema.index({ geoUser: 1, assignment: 1 }, { unique: true });

module.exports = mongoose.model('StudyReward', studyRewardSchema);
