// Ігровий формат тесту. Гра — лише інше подання тих самих запитань: спроба зберігається
// як звичайна спроба тесту (Submission), оцінка рахується так само.
// Відповіді перевіряє сервер; правильні варіанти браузер отримує лише після відповіді на запитання.
//
// Сервер нічого не знає про конкретні ігри (їхні теки — у frontend/src/games/), тому нова гра
// не потребує змін тут. Підказки спільні для всіх ігор, кожна — один раз за гру.
import { Question, Submission } from "../models/index.js";
import { HttpError } from "../middleware/errors.js";
import { scoreQuestion } from "./questionTypes.js";
import { finalizeAttempt } from "./attempts.js";
import { toMark } from "./scoring.js";

export const GAME_KEY = /^[a-z0-9_-]{1,50}$/;
export const GAME_HINTS = ["fifty", "audience"];

async function questionsOf(sub) {
  const list = await Question.find({ _id: { $in: sub.items.map((i) => i.question) } }).select("text image options type");
  return new Map(list.map((q) => [String(q._id), q]));
}

const answered = (item) => (item.selected || []).length > 0;
const correctIds = (q) => q.options.map((o, i) => (o.correct ? i : -1)).filter((i) => i >= 0);

function progress(sub, byId) {
  const done = sub.items.filter(answered);
  return {
    answered: done.length,
    rightAnswers: done.filter((item) => byId.has(String(item.question)) && scoreQuestion(byId.get(String(item.question)), item).correct).length,
    total: sub.items.length
  };
}

// Запитання для браузера: варіанти мають id — індекс у вихідному порядку; без правильних відповідей.
// Для запитань, на які вже відповіли (повернення до гри), — результат, щоб гра могла його показати.
export async function gameView(sub) {
  const byId = await questionsOf(sub);
  return {
    id: sub._id,
    game: sub.game,
    status: sub.status,
    hintsUsed: sub.gameHints || [],
    questions: sub.items.flatMap((item) => {
      const q = byId.get(String(item.question));
      if (!q) return [];
      const view = {
        id: String(q._id),
        text: q.text,
        image: q.image || "",
        multiple: q.type === "multiple",
        answers: item.optionOrder.map((i) => ({ id: i, text: q.options[i]?.text || "", image: q.options[i]?.image || "" }))
      };
      if (answered(item)) view.result = { correct: scoreQuestion(q, item).correct, selected: item.selected, correctIds: correctIds(q) };
      return [view];
    }),
    ...progress(sub, byId)
  };
}

function findItem(sub, questionId) {
  const item = sub.items.find((i) => String(i.question) === String(questionId));
  if (!item) throw new HttpError(400, "Невідоме запитання");
  return item;
}

function assertPlayable(sub) {
  if (!sub.game) throw new HttpError(400, "Це не гра");
  if (sub.status !== "in_progress") throw new HttpError(409, "Гру вже завершено");
}

// Відповідь на запитання. Повторна відповідь не змінює першу.
export async function answerGame(sub, questionId, selected) {
  assertPlayable(sub);
  const item = findItem(sub, questionId);
  const byId = await questionsOf(sub);
  const q = byId.get(String(item.question));
  if (!q) throw new HttpError(404, "Запитання видалено");
  if (!answered(item)) {
    const valid = [...new Set(selected.map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < q.options.length);
    if (!valid.length) throw new HttpError(400, "Оберіть відповідь");
    item.selected = q.type === "single" ? valid.slice(0, 1) : valid.sort((a, b) => a - b);
    sub.markModified("items");
    await sub.save();
  }
  return { correct: scoreQuestion(q, item).correct, selected: item.selected, correctIds: correctIds(q), ...progress(sub, byId) };
}

// Підказки: «50 на 50» прибирає всі неправильні, крім однієї; «допомога залу» — голоси у відсотках,
// більшість (40–75 %) за правильну. Лише до відповіді й лише для запитань з однією правильною відповіддю.
export async function hintGame(sub, questionId, type, random = Math.random) {
  assertPlayable(sub);
  if (!GAME_HINTS.includes(type)) throw new HttpError(400, "Невідома підказка");
  if ((sub.gameHints || []).includes(type)) throw new HttpError(409, "Підказку вже використано");
  const item = findItem(sub, questionId);
  if (answered(item)) throw new HttpError(409, "Підказка можлива лише до відповіді");
  const q = await Question.findById(item.question).select("options type");
  if (!q) throw new HttpError(404, "Запитання видалено");
  const right = correctIds(q);
  if (right.length !== 1) throw new HttpError(409, "Підказка лише для запитань з однією правильною відповіддю");
  const wrong = item.optionOrder.filter((i) => !right.includes(i)).sort(() => random() - 0.5);
  if (type === "fifty" && item.optionOrder.length < 3) throw new HttpError(409, "Тут лише два варіанти");

  sub.gameHints = [...(sub.gameHints || []), type];
  await sub.save();
  if (type === "fifty") return { hide: wrong.slice(0, wrong.length - 1) };
  const between = (lo, hi) => lo + Math.floor(random() * (hi - lo + 1));
  const votes = { [right[0]]: between(40, 75) };
  let left = 100 - votes[right[0]];
  wrong.forEach((id, i) => {
    const share = i === wrong.length - 1 ? left : between(0, left);
    votes[id] = share;
    left -= share;
  });
  return { votes };
}

// Завершення гри: звичайне оцінювання спроби + підсумок усіх спроб цього завдання.
export async function finishGame(sub) {
  assertPlayable(sub);
  const done = await finalizeAttempt(sub);
  const byId = await questionsOf(done);
  const all = await Submission.find({ assignment: done.assignment, student: done.student, status: { $ne: "in_progress" } }).select("percent");
  const percents = all.map((s) => s.percent).filter((p) => p !== null);
  const avg = percents.length ? percents.reduce((a, b) => a + b, 0) / percents.length : done.percent;
  return {
    ...progress(done, byId),
    score: done.score,
    maxScore: done.maxScore,
    percent: done.percent,
    mark: done.mark,
    attempts: all.length,
    averageMark: toMark(avg)
  };
}
