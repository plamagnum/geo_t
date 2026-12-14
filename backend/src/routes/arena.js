import { Router } from "express";
import mongoose from "mongoose";
import { User } from "../models/index.js";
import { ah, HttpError, notFound } from "../middleware/errors.js";
import { arenaEnabled, arenaLink, isArenaSecret, studyProgress } from "../services/arena.js";
import { nextQuestion, answerQuestion } from "../services/arenaQuiz.js";
import { logActivity } from "../services/activity.js";

// Для учнів і вчителя: посилання на арену з квитком для входу.
export const arenaRoutes = Router();
arenaRoutes.post("/ticket", (req, res, next) => {
  if (!arenaEnabled()) return next(new HttpError(404, "Арену не підключено"));
  if (!req.user) return next(new HttpError(401, "Потрібно увійти"));
  res.set("Cache-Control", "no-store");
  logActivity(req, "arena");
  res.json({ url: arenaLink(req.user) });
});

// Внутрішній API для сервера арени (Authorization: Bearer ARENA_SHARED_SECRET).
// Ззовні його закриває ще й nginx (location /api/internal/).
export const internalArenaRoutes = Router();
internalArenaRoutes.use((req, res, next) => {
  if (!arenaEnabled()) return next(new HttpError(404, "Не знайдено"));
  const header = req.get("authorization") || "";
  if (!isArenaSecret(header.startsWith("Bearer ") ? header.slice(7) : "")) return next(new HttpError(401, "Невірний ключ"));
  res.set("Cache-Control", "no-store");
  next();
});

internalArenaRoutes.get("/progress/:userId", ah(async (req, res) => {
  const user = await User.findById(req.params.userId).select("role active");
  if (!user) throw notFound("Користувача");
  res.json({
    user: { id: user._id, role: user.role, active: user.active },
    results: user.role === "student" ? await studyProgress(user._id) : []
  });
}));

// Запитання за золото (services/arenaQuiz.js). Відповідати можуть лише активні учні.
async function quizStudent(userId) {
  const user = mongoose.isValidObjectId(userId) ? await User.findById(userId).select("role active grade") : null;
  if (!user) throw notFound("Користувача");
  if (user.role !== "student") throw new HttpError(403, "Запитання арени — лише для учнів");
  if (!user.active) throw new HttpError(403, "Обліковий запис вимкнено");
  return user;
}

internalArenaRoutes.get("/quiz/:userId", ah(async (req, res) => {
  const user = await quizStudent(req.params.userId);
  res.json(await nextQuestion(user, typeof req.query.skip === "string" ? req.query.skip : ""));
}));

internalArenaRoutes.post("/quiz/:userId/:questionId", ah(async (req, res) => {
  const user = await quizStudent(req.params.userId);
  const result = await answerQuestion(user, req.params.questionId, req.body?.answer);
  if (!result) throw notFound("Запитання");
  res.json(result);
}));
