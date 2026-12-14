import mongoose from "mongoose";
import { Question, ArenaAnswer } from "../models/index.js";
import { cleanAnswer, scoreQuestion } from "./questionTypes.js";
import { shuffle } from "./scoring.js";

// Запитання за золото в арені. Вчитель позначає запитання з банку (Question.arena),
// арена через внутрішній API бере для учня випадкове запитання й надсилає відповідь.
// Правильні відповіді ніколи не залишають цей сервер.
//  - золото — лише за першу правильну відповідь на запитання;
//  - після будь-якої спроби запитання «зачиняється» на RETRY_MINUTES (правильна відповідь
//    знімає паузу); так варіанти не перебрати навіть паралельними запитами.
export const ARENA_TYPES = ["single", "multiple", "text"];
export const RETRY_MINUTES = 10;
export const MAX_GOLD = 1000;

export function arenaFilter(grade) {
  return {
    "arena.gold": { $gt: 0 },
    type: { $in: ARENA_TYPES },
    $or: [{ "arena.grades.0": { $exists: false } }, { "arena.grades": grade ?? -1 }]
  };
}

// Запитання для учня: без правильних відповідей, варіанти перемішано (index — номер у базі).
function publicQuestion(q) {
  return {
    id: String(q._id),
    type: q.type,
    subject: q.subject,
    text: q.text,
    image: q.image || "",
    code: q.code || "",
    mono: Boolean(q.mono),
    gold: q.arena.gold,
    options: q.type === "text" ? [] : shuffle(q.options.map((o, index) => ({ index, text: o.text, image: o.image || "" })))
  };
}

// Випадкове запитання, на яке учень ще не відповів правильно і яке не на паузі.
// skip — щойно показане запитання (кнопка «Інше»): його беремо лише якщо інших немає.
export async function nextQuestion(student, skip) {
  const now = new Date();
  const ids = (await Question.find(arenaFilter(student.grade)).select("_id").lean()).map((q) => String(q._id));
  const records = await ArenaAnswer.find({ student: student._id, question: { $in: ids } }).select("question solvedAt retryAt").lean();
  const solved = new Set();
  const waiting = new Map();
  for (const r of records) {
    if (r.solvedAt) solved.add(String(r.question));
    else if (r.retryAt && r.retryAt > now) waiting.set(String(r.question), r.retryAt);
  }
  const open = ids.filter((id) => !solved.has(id) && !waiting.has(id));
  const pool = open.length > 1 && skip ? open.filter((id) => id !== String(skip)) : open;
  const pick = pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
  const question = pick ? await Question.findById(pick).lean() : null;
  const nextAt = waiting.size ? new Date(Math.min(...[...waiting.values()].map(Number))) : null;
  return {
    question: question ? publicQuestion(question) : null,
    stats: { total: ids.length, solved: solved.size, open: open.length, waiting: waiting.size, nextAt },
    retryMinutes: RETRY_MINUTES
  };
}

const isDuplicate = (err) => err?.code === 11000;

// Відповідь учня. Повертає { status, gold, retryAt, explanation }:
//   correct — правильно, gold — золото, яке арена має нарахувати (один раз);
//   solved  — уже розв'язано раніше (gold — скільки тоді нараховано, арена не платить двічі);
//   wrong   — неправильно, retryAt — коли можна спробувати знову;
//   wait    — запитання ще на паузі після попередньої спроби.
export async function answerQuestion(student, questionId, value) {
  if (!mongoose.isValidObjectId(questionId)) return null;
  const question = await Question.findOne({ _id: questionId, ...arenaFilter(student.grade) }).lean();
  if (!question) return null;

  const text = question.text.slice(0, 150);
  const now = new Date();
  const retryAt = new Date(now.getTime() + RETRY_MINUTES * 60_000);
  const key = { student: student._id, question: question._id };
  // Спочатку «займаємо» спробу: ставимо паузу атомарно. Якщо запис уже розв'язаний
  // або на паузі, умова не спрацює, і upsert упреться в унікальний індекс.
  let reserved;
  try {
    reserved = await ArenaAnswer.findOneAndUpdate(
      { ...key, solvedAt: null, $or: [{ retryAt: null }, { retryAt: { $lte: now } }] },
      { $set: { retryAt }, $inc: { tries: 1 } },
      { upsert: true, returnDocument: "after" }
    );
  } catch (err) {
    if (!isDuplicate(err)) throw err;
  }
  if (!reserved) {
    const record = await ArenaAnswer.findOne(key).lean();
    if (record?.solvedAt) return { text, status: "solved", gold: record.gold, retryAt: null, explanation: question.explanation || "" };
    return { text, status: "wait", gold: 0, retryAt: record?.retryAt || retryAt, explanation: "" };
  }

  const item = cleanAnswer(question, value);
  const correct = Boolean(item) && scoreQuestion(question, item).correct;
  if (!correct) {
    await ArenaAnswer.updateOne({ _id: reserved._id }, { $inc: { wrong: 1 } });
    return { text, status: "wrong", gold: 0, retryAt, explanation: "" };
  }
  const gold = question.arena.gold;
  await ArenaAnswer.updateOne({ _id: reserved._id }, { $set: { solvedAt: now, gold, retryAt: null } });
  return { text, status: "correct", gold, retryAt: null, explanation: question.explanation || "" };
}

// Для вчителя: скільки учнів пробували й розв'язали кожне запитання.
export async function arenaStats(questionIds) {
  const rows = await ArenaAnswer.aggregate([
    { $match: { question: { $in: questionIds.map((id) => new mongoose.Types.ObjectId(String(id))) } } },
    { $group: { _id: "$question", tried: { $sum: 1 }, solved: { $sum: { $cond: [{ $ne: ["$solvedAt", null] }, 1, 0] } }, wrong: { $sum: "$wrong" }, gold: { $sum: "$gold" } } }
  ]);
  return new Map(rows.map((r) => [String(r._id), { tried: r.tried, solved: r.solved, wrong: r.wrong, gold: r.gold }]));
}
