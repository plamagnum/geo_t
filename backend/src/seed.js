import bcrypt from "bcryptjs";
import mongoose from "mongoose";
import { User, School, Assignment, Submission, Topic, Question, Test } from "./models/index.js";
import { config } from "./config.js";
import { uniqueCode, normalizeCode } from "./services/schools.js";
import { ensureSubjects } from "./services/subjects.js";

// Створює обліковий запис вчителя під час першого запуску.
export async function ensureAdmin() {
  if (await User.exists({ role: "admin" })) return null;
  if (!config.adminPassword) throw new Error("Задайте ADMIN_PASSWORD для створення першого адміністратора");
  const admin = await User.create({
    name: config.adminName,
    login: config.adminLogin,
    passwordHash: await bcrypt.hash(config.adminPassword, 10),
    role: "admin"
  });
  console.log(`Створено адміністратора «${admin.login}». Змініть пароль після входу.`);
  return admin;
}

// Перша школа: без неї учні не зможуть зареєструватися. Код — REGISTRATION_CODE або випадковий.
export async function ensureSchool() {
  const existing = await School.findOne().sort({ createdAt: 1 });
  if (existing) return existing;
  const preferred = normalizeCode(config.registrationCode);
  const school = await School.create({ name: "Моя школа", code: preferred || await uniqueCode() });
  console.log(`Створено школу «${school.name}» з кодом реєстрації ${school.code}. Перейменуйте її в адмінці.`);
  return school;
}

// Перенесення даних зі старої версії (лише географія, класи без шкіл, предмети в коді).
export async function migrate() {
  await ensureSubjects();
  const school = await ensureSchool();
  await User.updateMany({ role: "student", school: null }, { $set: { school: school._id } });
  await User.updateMany({ classLetter: { $exists: false } }, { $set: { classLetter: "" } });
  for (const Model of [Topic, Question, Test, Assignment, Submission]) {
    await Model.updateMany({ subject: { $exists: false } }, { $set: { subject: "geography" } });
  }
  // targets.grades → targets.classes першої школи.
  const old = await Assignment.collection.find({ "targets.grades.0": { $exists: true } }).toArray();
  for (const a of old) {
    const classes = a.targets.grades.map((grade) => ({ school: school._id, grade, letter: "" }));
    await Assignment.collection.updateOne({ _id: a._id }, { $set: { "targets.classes": classes }, $unset: { "targets.grades": "" } });
  }
  await Assignment.collection.updateMany({ "targets.grades": { $exists: true } }, { $unset: { "targets.grades": "" } });
  await Submission.updateMany({ school: null }, { $set: { school: school._id } });
  await Submission.updateMany({ classLetter: { $exists: false } }, { $set: { classLetter: "" } });
  if (old.length) console.log(`Міграція: оновлено завдань — ${old.length}`);
  await runOnce("tests-20-attempts", async () => {
    // Раніше тест мав 1 спробу за замовчуванням; тепер щонайменше 20, оцінка — середня.
    const r = await Test.updateMany({ "settings.maxAttempts": { $lt: 20 } }, { $set: { "settings.maxAttempts": 20 } });
    if (r.modifiedCount) console.log(`Міграція: тестів із 20 спробами — ${r.modifiedCount}`);
  });
  // Завдання «без терміну» зберігалися з терміном 01.01.1970, а роботи за ними — як здані із запізненням.
  const epoch = await Assignment.find({ dueAt: new Date(0) }).select("_id");
  if (epoch.length) {
    const ids = epoch.map((a) => a._id);
    await Submission.updateMany({ assignment: { $in: ids }, late: true }, { $set: { late: false } });
    await Assignment.updateMany({ _id: { $in: ids } }, { $set: { dueAt: null } });
    console.log(`Міграція: завдань без терміну виправлено — ${ids.length}`);
  }
}

// Одноразові міграції: позначка в колекції migrations, тож повторно не виконуються
// (учитель потім може знову зменшити кількість спроб у тесті).
async function runOnce(id, fn) {
  const done = mongoose.connection.collection("migrations");
  if (await done.findOne({ _id: id })) return;
  await fn();
  await done.insertOne({ _id: id, at: new Date() }).catch((e) => { if (e.code !== 11000) throw e; });
}
