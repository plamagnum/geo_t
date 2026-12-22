import mongoose from "mongoose";
import { hasSubject, defaultSubjectKey } from "../services/subjects.js";

const assignmentSchema = new mongoose.Schema({
  kind: { type: String, enum: ["test", "map", "geoquiz", "play"], required: true },
  test: { type: mongoose.Schema.Types.ObjectId, ref: "Test", default: null },
  mapWork: { type: mongoose.Schema.Types.ObjectId, ref: "MapWork", default: null },
  // Формат тесту: порожньо — звичайний тест, інакше ключ гри (тека frontend/src/games/<ключ>/).
  game: { type: String, default: "", match: /^[a-z0-9_-]{0,50}$/ },
  // «Вгадай на карті»: карта, рівень складності й кількість спроб (кожна спроба — окрема робота з оцінкою).
  geoquiz: {
    type: new mongoose.Schema({
      map: { type: String, required: true },
      difficulty: { type: String, enum: ["easy", "normal", "hard"], default: "normal" },
      attempts: { type: Number, default: 3, min: 1, max: 100 },
      // Підсумкова оцінка за кілька спроб: середня, найкраща чи остання.
      finalMark: { type: String, enum: ["average", "best", "last"], default: "average" }
    }, { _id: false }),
    default: undefined
  },
  // Гра з модуля «Ігри» (games/): ключ і назва гри; кожна спроба — окрема робота з оцінкою.
  play: {
    type: new mongoose.Schema({
      game: { type: String, required: true, match: /^[a-z0-9_-]{1,40}$/ },
      title: { type: String, default: "" },
      icon: { type: String, default: "" },
      attempts: { type: Number, default: 3, min: 1, max: 100 },
      finalMark: { type: String, enum: ["average", "best", "last"], default: "best" }
    }, { _id: false }),
    default: undefined
  },
  // Предмет береться з тесту (контурні карти — предмет, у якого ввімкнено карти).
  subject: { type: String, default: defaultSubjectKey, index: true, validate: { validator: hasSubject, message: "Невідомий предмет" } },
  title: { type: String, default: "", maxlength: 200 },
  note: { type: String, default: "", maxlength: 2000 },
  // Завдання бачать учні вказаних класів АБО вказані учні.
  // Клас — школа + паралель + буква; порожня буква означає всю паралель.
  targets: {
    classes: [new mongoose.Schema({
      school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
      grade: { type: Number, required: true },
      letter: { type: String, default: "" }
    }, { _id: false })],
    students: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }]
  },
  availableFrom: { type: Date, default: () => new Date() },
  dueAt: { type: Date, default: null },
  allowLate: { type: Boolean, default: true },
  active: { type: Boolean, default: true }
}, { timestamps: true });

assignmentSchema.index({ "targets.classes.school": 1, "targets.classes.grade": 1 });
assignmentSchema.index({ "targets.students": 1 });

export const Assignment = mongoose.model("Assignment", assignmentSchema);
