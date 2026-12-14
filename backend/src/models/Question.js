import mongoose from "mongoose";
import { hasSubject, defaultSubjectKey } from "../services/subjects.js";
import { QUESTION_TYPES } from "../services/questionTypes.js";
import { REQUIREMENTS } from "../services/scratch.js";

const optionSchema = new mongoose.Schema({
  text: { type: String, default: "", maxlength: 2000 },
  image: { type: String, default: "" },
  correct: { type: Boolean, default: false },
  // Для типу match — права частина пари.
  match: { type: String, default: "", maxlength: 500 }
}, { _id: false });

// Тип program: тест — вхідні дані (stdin) і очікуваний вивід.
const testCaseSchema = new mongoose.Schema({
  input: { type: String, default: "", maxlength: 10000 },
  output: { type: String, default: "", maxlength: 10000 },
  // Прихований тест: учень бачить лише, пройдено чи ні.
  hidden: { type: Boolean, default: false }
}, { _id: false });

// Тип scratch: вимога до проєкту (див. services/scratch.js).
const requirementSchema = new mongoose.Schema({
  check: { type: String, enum: Object.keys(REQUIREMENTS), required: true },
  min: { type: Number, default: null, min: 1, max: 1000 },
  // Для check = opcode — код блока (напр. motion_glideto).
  value: { type: String, default: "", maxlength: 100 }
}, { _id: false });

// gold — нагорода за першу правильну відповідь; grades — для яких класів (порожньо — для всіх).
const arenaSchema = new mongoose.Schema({
  gold: { type: Number, required: true, min: 1, max: 1000 },
  grades: { type: [Number], default: [] },
  addedAt: { type: Date, default: Date.now }
}, { _id: false });

const questionSchema = new mongoose.Schema({
  topic: { type: mongoose.Schema.Types.ObjectId, ref: "Topic", default: null, index: true },
  subject: { type: String, default: defaultSubjectKey, index: true, validate: { validator: hasSubject, message: "Невідомий предмет" } },
  grade: { type: Number, default: null, index: true },
  type: { type: String, enum: QUESTION_TYPES, default: "single" },
  text: { type: String, required: true, maxlength: 5000 },
  image: { type: String, default: "" },
  // Фрагмент коду під текстом запитання (моноширинним шрифтом).
  code: { type: String, default: "", maxlength: 10000 },
  // Варіанти показувати моноширинним шрифтом (рядки коду).
  mono: { type: Boolean, default: false },
  options: { type: [optionSchema], default: [] },
  // Тип text: правильні відповіді.
  accepted: { type: [String], default: [] },
  caseSensitive: { type: Boolean, default: false },
  // Тип program: початковий код у редакторі, еталонний розв'язок (лише для вчителя) і тести.
  starter: { type: String, default: "", maxlength: 20000 },
  solution: { type: String, default: "", maxlength: 20000 },
  tests: { type: [testCaseSchema], default: [] },
  // Тип scratch: файл-заготовка .sb3 (необов'язково) і вимоги до проєкту.
  starterFile: { type: String, default: "" },
  requirements: { type: [requirementSchema], default: [] },
  explanation: { type: String, default: "", maxlength: 5000 },
  points: { type: Number, default: 1, min: 0.5, max: 10 },
  source: { url: String, job: { type: mongoose.Schema.Types.ObjectId, ref: "ParseJob" } },
  // Арена: запитання за золото (див. services/arenaQuiz.js). Немає — запитання в арені не показується.
  arena: { type: arenaSchema, default: undefined }
}, { timestamps: true });

questionSchema.index({ text: "text" });
questionSchema.index({ "arena.gold": 1 }, { sparse: true });

export const Question = mongoose.model("Question", questionSchema);
