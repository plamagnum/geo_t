import mongoose from "mongoose";

// «Код для уроку»: учитель публікує готовий код (кілька файлів, поділений на кроки),
// учні відкривають його за коротким кодом (/c/K7M2) і копіюють те, що не встигли написати.
export const SNIPPET_LANGS = ["html", "css", "javascript", "python", "text"];

const fileSchema = new mongoose.Schema({
  name: { type: String, required: true, maxlength: 100 },
  lang: { type: String, enum: SNIPPET_LANGS, default: "text" },
  content: { type: String, default: "", maxlength: 200000 }
}, { _id: false });

// Крок — повний стан усіх файлів на цьому етапі уроку (нові рядки підсвічуються порівняно з попереднім).
const stepSchema = new mongoose.Schema({
  title: { type: String, default: "", maxlength: 200 },
  note: { type: String, default: "", maxlength: 5000 },
  files: { type: [fileSchema], default: [] }
}, { _id: false });

const snippetSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true },
  title: { type: String, required: true, maxlength: 200 },
  description: { type: String, default: "", maxlength: 5000 },
  subject: { type: String, default: "" },
  steps: { type: [stepSchema], default: [] },
  // Скільки перших кроків бачать учні (решту вчитель відкриває під час уроку).
  openSteps: { type: Number, default: 1, min: 1 },
  // all — будь-хто, хто увійшов на сайт і має код; targets — лише вказані класи й учні.
  access: { type: String, enum: ["all", "targets"], default: "all" },
  targets: {
    classes: [new mongoose.Schema({
      school: { type: mongoose.Schema.Types.ObjectId, ref: "School", required: true },
      grade: { type: Number, required: true },
      letter: { type: String, default: "" }
    }, { _id: false })],
    students: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }]
  },
  expiresAt: { type: Date, required: true },
  active: { type: Boolean, default: true },
  author: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  views: { type: Number, default: 0 }
}, { timestamps: true });

snippetSchema.index({ "targets.classes.school": 1, "targets.classes.grade": 1 });
snippetSchema.index({ "targets.students": 1 });

export const Snippet = mongoose.model("Snippet", snippetSchema);
