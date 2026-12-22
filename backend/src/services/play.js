// Ігри з модуля games/ (квести тощо), видані як завдання.
//
// Сайт створює роботу (Submission) і просить модуль почати гру з її id. Коли учень догравши
// закінчив, модуль лише повідомляє «робота така-то завершена», а результат сайт забирає сам
// внутрішнім API. Тож підробленим повідомленням оцінку не поставиш, і спільний секрет не потрібен:
// внутрішній порт модуля видно тільки в мережі Docker.
import mongoose from "mongoose";
import { config } from "../config.js";
import { Assignment, Submission } from "../models/index.js";
import { HttpError } from "../middleware/errors.js";
import { toMark } from "./scoring.js";

export const gamesEnabled = () => Boolean(config.gamesUrl && config.gamesApi);
export const runUrl = (id) => `${config.gamesUrl}#/run/${id}`;

async function call(path, body) {
  if (!gamesEnabled()) throw new HttpError(503, "Модуль ігор не підключено");
  let res;
  try {
    res = await fetch(`${config.gamesApi}${path}`, {
      ...(body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(5000)
    });
  } catch (err) {
    console.error("Модуль ігор:", err.message);
    throw new HttpError(503, "Ігри зараз недоступні. Спробуйте за хвилину.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new HttpError(res.status === 404 ? 404 : 502, data.error || "Модуль ігор відповів помилкою");
  return data;
}

// Ігри, які можна видати з оцінкою (результат рахує сервер, а не браузер).
export const playCatalog = async () => (await call("/games")).games;
export async function gradedGame(key) {
  const game = (await playCatalog()).find((g) => g.key === key);
  if (!game) throw new HttpError(400, "Такої гри немає");
  if (!game.graded) throw new HttpError(400, "Цю гру не можна видати як завдання: вона без оцінки");
  return game;
}

const person = (user) => ({ id: String(user._id), name: user.name, role: user.role, grade: user.grade ?? null, classLetter: user.classLetter || "", school: user.school ? String(user.school) : "" });
export const startPlay = (user, game, submission) => call("/runs", { user: person(user), game, ref: String(submission._id) });

// Забирає результат гри й ставить оцінку. Повторний виклик нічого не змінює.
export async function syncPlay(submissionId) {
  if (!mongoose.isValidObjectId(submissionId)) throw new HttpError(404, "Роботу не знайдено");
  const sub = await Submission.findOne({ _id: submissionId, kind: "play" });
  if (!sub) throw new HttpError(404, "Роботу не знайдено");
  if (sub.status !== "in_progress") return sub;
  const run = await call(`/runs/by-ref/${sub._id}`);
  if (run.status !== "finished") return sub;
  const { right, total, percent, ending, kind, answers } = run.result;
  const finishedAt = new Date(run.finishedAt);
  const assignment = await Assignment.findById(sub.assignment).select("dueAt");
  await Submission.updateOne({ _id: sub._id, status: "in_progress" }, { $set: {
    status: "checked", submittedAt: finishedAt, checkedAt: finishedAt,
    score: right, maxScore: total, percent, mark: toMark(percent),
    late: Boolean(assignment?.dueAt && finishedAt > assignment.dueAt),
    play: { ending, kind, answers }
  } });
  return Submission.findById(sub._id);
}

export const bestPlays = async (userId) => (await call(`/best/${encodeURIComponent(userId)}`)).best;

// Прибирання після видалення роботи чи учня. Недоступний модуль видаленню не заважає.
export const forgetPlays = (body) => (gamesEnabled() && (body.user || body.refs?.length)
  ? call("/runs/delete", body).catch((err) => console.error("Ігри: не вдалося прибрати:", err.message))
  : Promise.resolve());
