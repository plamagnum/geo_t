import mongoose from "mongoose";

// «Вгадай на карті»: одна гра учня. Хід гри веде сервер: черга регіонів, життя, таймер ходу.
// Регіони позначено номерами (r0, r1…) у порядку services/geoquiz/loader.js.
export const GEOQUIZ_DIFFICULTIES = ["easy", "normal", "hard"];

const runSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  // Знімок класу учня (для рекордів своєї школи й фільтрів учителя).
  school: { type: mongoose.Schema.Types.ObjectId, ref: "School", default: null },
  grade: { type: Number, default: null },
  classLetter: { type: String, default: "" },
  mapId: { type: String, required: true },
  difficulty: { type: String, enum: GEOQUIZ_DIFFICULTIES, default: "normal" },
  // Гра в межах завдання вчителя (тоді результат — оцінка в журналі).
  assignment: { type: mongoose.Schema.Types.ObjectId, ref: "Assignment", default: null, index: true },
  submission: { type: mongoose.Schema.Types.ObjectId, ref: "Submission", default: null, index: true },
  // Черга: перший елемент — поточне завдання.
  order: { type: [Number], default: [] },
  solved: { type: [Number], default: [] },
  // Регіони, на яких була помилка, пропуск чи кінець часу (не зараховуються «з першої спроби»).
  missed: { type: [Number], default: [] },
  total: { type: Number, required: true },
  mistakes: { type: Number, default: 0 },
  firstTry: { type: Number, default: 0 },
  lives: { type: Number, default: null },
  maxLives: { type: Number, default: null },
  turnLimit: { type: Number, default: 0 },
  turnStartedAt: { type: Date, default: () => new Date() },
  status: { type: String, enum: ["playing", "finished", "failed"], default: "playing", index: true },
  startedAt: { type: Date, default: () => new Date() },
  finishedAt: { type: Date, default: null },
  seconds: { type: Number, default: 0 },
  percent: { type: Number, default: 0 }
}, { timestamps: true, optimisticConcurrency: true });

runSchema.index({ mapId: 1, difficulty: 1, status: 1, percent: -1 });
runSchema.index({ user: 1, createdAt: -1 });

export const GeoQuizRun = mongoose.model("GeoQuizRun", runSchema);

// Налаштування вчителя: життя, час на хід, які карти показувати й під якими назвами.
const settingsSchema = new mongoose.Schema({
  key: { type: String, default: "global", unique: true },
  normalLives: { type: Number, default: 5, min: 1, max: 20 },
  hardLives: { type: Number, default: 3, min: 1, max: 20 },
  hardTurnLimit: { type: Number, default: 15, min: 5, max: 120 },
  maps: [new mongoose.Schema({
    mapId: { type: String, required: true },
    enabled: { type: Boolean, default: true },
    title: { type: String, default: "", maxlength: 60 },
    subtitle: { type: String, default: "", maxlength: 120 }
  }, { _id: false })]
}, { timestamps: true });

export const GeoQuizSettings = mongoose.model("GeoQuizSettings", settingsSchema);
