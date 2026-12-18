import mongoose from "mongoose";
import { hasSubject, defaultSubjectKey } from "../services/subjects.js";

const testSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 200 },
  description: { type: String, default: "", maxlength: 3000 },
  topic: { type: mongoose.Schema.Types.ObjectId, ref: "Topic", default: null },
  subject: { type: String, default: defaultSubjectKey, index: true, validate: { validator: hasSubject, message: "Невідомий предмет" } },
  grade: { type: Number, default: null, index: true },
  questions: [{ type: mongoose.Schema.Types.ObjectId, ref: "Question" }],
  settings: {
    // off — без таймера; total — на весь тест; perQuestion — на кожне запитання.
    timerMode: { type: String, enum: ["off", "total", "perQuestion"], default: "off" },
    timerMinutes: { type: Number, default: 20, min: 1, max: 240 },
    timerSeconds: { type: Number, default: 60, min: 10, max: 600 },
    shuffleQuestions: { type: Boolean, default: true },
    shuffleOptions: { type: Boolean, default: true },
    // none — лише «здано»; score — оцінка; full — оцінка й розбір відповідей.
    showResults: { type: String, enum: ["none", "score", "full"], default: "score" },
    // За замовчуванням учень може пройти тест до 20 разів (оцінка — підсумкова, див. finalMark).
    maxAttempts: { type: Number, default: 20, min: 1, max: 100 },
    // Підсумкова оцінка за кілька спроб: середня, найкраща чи остання.
    finalMark: { type: String, enum: ["average", "best", "last"], default: "average" },
    // Одразу після відповіді показати, правильно чи ні (зелений / червоний); змінити відповідь потім не можна.
    instantFeedback: { type: Boolean, default: true },
    // Заборона виділяти й копіювати текст запитань (щоб не шукали відповіді в пошуковику).
    protectText: { type: Boolean, default: true }
  }
}, { timestamps: true });

export const Test = mongoose.model("Test", testSchema);
