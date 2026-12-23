import mongoose from "mongoose";
import { hasSubject, defaultSubjectKey } from "../services/subjects.js";

const itemSchema = new mongoose.Schema({
  question: { type: mongoose.Schema.Types.ObjectId, ref: "Question" },
  optionOrder: [Number],
  // Тип match: порядок показу правих частин.
  matchOrder: [Number],
  selected: [Number],
  // Тип text: введена відповідь.
  text: { type: String, default: "" },
  // Тип program: text — код учня, passed — результати тестів (перевіряються в браузері).
  passed: [Boolean],
  // Тип scratch: text — посилання на завантажений .sb3, fileName — його назва, meta — підсумок аналізу проєкту.
  fileName: { type: String, default: "" },
  meta: { type: mongoose.Schema.Types.Mixed, default: undefined },
  correct: Boolean,
  score: Number,
  points: Number,
  // Миттєва перевірка: учень уже побачив, правильно чи ні, — відповідь більше не змінюється.
  locked: { type: Boolean, default: undefined }
}, { _id: false });

const clientSchema = new mongoose.Schema({
  ip: { type: String, default: "" },
  ua: { type: String, default: "" },
  firstAt: { type: Date, default: Date.now },
  lastAt: { type: Date, default: Date.now },
  hits: { type: Number, default: 1 }
}, { _id: false });

const submissionSchema = new mongoose.Schema({
  assignment: { type: mongoose.Schema.Types.ObjectId, ref: "Assignment", required: true, index: true },
  kind: { type: String, enum: ["test", "map", "geoquiz", "play"], required: true, index: true },
  student: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  // Знімок даних учня на момент роботи (для фільтрів, навіть якщо учня переведуть).
  school: { type: mongoose.Schema.Types.ObjectId, ref: "School", default: null, index: true },
  grade: { type: Number, index: true },
  classLetter: { type: String, default: "" },
  subject: { type: String, default: defaultSubjectKey, index: true, validate: { validator: hasSubject, message: "Невідомий предмет" } },
  attempt: { type: Number, default: 1 },
  // in_progress → submitted → checked; returned — повернено на доопрацювання.
  status: { type: String, enum: ["in_progress", "submitted", "checked", "returned"], default: "in_progress", index: true },
  startedAt: { type: Date, default: () => new Date() },
  deadlineAt: { type: Date, default: null },
  submittedAt: { type: Date, default: null, index: true },
  late: { type: Boolean, default: false },
  autoSubmitted: { type: Boolean, default: false },
  // Спроба в ігровому форматі: ключ гри та використані підказки (кожна — раз за гру).
  game: { type: String, default: "" },
  gameHints: { type: [String], default: undefined },
  // Тест
  items: [itemSchema],
  // Режим «таймер на кожне запитання»: поточне запитання і час його показу.
  cursor: { type: Number, default: 0 },
  cursorStartedAt: { type: Date, default: null },
  score: { type: Number, default: null },
  maxScore: { type: Number, default: null },
  percent: { type: Number, default: null },
  mark: { type: Number, default: null },
  // Контурна карта
  mapObjects: { type: mongoose.Schema.Types.Mixed, default: undefined },
  mapImage: { type: String, default: "" },
  // Гра з модуля «Ігри»: { ending, kind, answers } — чим закінчилася і які рішення приймав учень.
  play: { type: mongoose.Schema.Types.Mixed, default: undefined },
  comment: { type: String, default: "", maxlength: 3000 },
  checkedAt: { type: Date, default: null },
  checkedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  // З яких пристроїв виконувалася робота: IP-адреса, браузер (user-agent), перший і останній запит.
  // Кілька різних пристроїв під час одного тесту — привід придивитися. Очищується через LOG_RETENTION_DAYS.
  clients: { type: [clientSchema], default: undefined }
}, { timestamps: true });

submissionSchema.index({ assignment: 1, student: 1, attempt: 1 }, { unique: true });

export const Submission = mongoose.model("Submission", submissionSchema);

// Скинуті вчителем спроби. Вони лежать окремо, тож не впливають ні на оцінки, ні на кількість спроб,
// але їх можна повернути (services/resetMarks.js).
const resetSchema = submissionSchema.clone();
resetSchema.clearIndexes();
resetSchema.add({ resetAt: { type: Date, default: null }, resetBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null } });
resetSchema.index({ resetAt: -1 });
resetSchema.index({ assignment: 1, student: 1 });
export const ResetSubmission = mongoose.model("ResetSubmission", resetSchema);
