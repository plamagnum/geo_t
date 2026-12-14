import { Router } from "express";
import { z } from "zod";
import { Question } from "../../models/index.js";
import { ah, parse, notFound, HttpError } from "../../middleware/errors.js";
import { objectId } from "./common.js";
import { GRADES } from "../../config.js";
import { ARENA_TYPES, RETRY_MINUTES, MAX_GOLD, arenaStats } from "../../services/arenaQuiz.js";

// Запитання за золото в арені: вибір із банку, нагорода, для яких класів, статистика.
const router = Router();

const settings = z.object({
  gold: z.coerce.number().int().min(1).max(MAX_GOLD),
  grades: z.array(z.coerce.number().int().refine((g) => GRADES.includes(g), "невідомий клас")).max(GRADES.length).default([])
});

router.get("/", ah(async (req, res) => {
  const questions = await Question.find({ "arena.gold": { $gt: 0 } })
    .select("text type subject grade image arena topic").populate("topic", "title").sort({ "arena.addedAt": -1 }).lean();
  const stats = await arenaStats(questions.map((q) => q._id));
  res.json({
    questions: questions.map((q) => ({ ...q, supported: ARENA_TYPES.includes(q.type), stats: stats.get(String(q._id)) || { tried: 0, solved: 0, wrong: 0, gold: 0 } })),
    types: ARENA_TYPES,
    retryMinutes: RETRY_MINUTES,
    maxGold: MAX_GOLD
  });
}));

// Додати кілька запитань одразу (зі сторінки вибору). Непідтримувані типи пропускаються.
router.post("/", ah(async (req, res) => {
  const body = parse(settings.extend({ ids: z.array(objectId).min(1).max(500) }), req.body);
  const grades = [...new Set(body.grades)].sort((a, b) => a - b);
  const result = await Question.updateMany(
    { _id: { $in: body.ids }, type: { $in: ARENA_TYPES } },
    { $set: { arena: { gold: body.gold, grades, addedAt: new Date() } } },
    { runValidators: true }
  );
  res.json({ added: result.matchedCount, skipped: body.ids.length - result.matchedCount });
}));

router.put("/:id", ah(async (req, res) => {
  const body = parse(settings, req.body);
  const question = await Question.findOne({ _id: req.params.id, "arena.gold": { $gt: 0 } });
  if (!question) throw notFound("Запитання арени");
  if (!ARENA_TYPES.includes(question.type)) throw new HttpError(400, "Цей тип запитання в арені не підтримується");
  question.arena.gold = body.gold;
  question.arena.grades = [...new Set(body.grades)].sort((a, b) => a - b);
  await question.save();
  res.json({ arena: question.arena });
}));

// Прибрати з арени. Відповіді учнів лишаються: якщо запитання повернути, золото за нього вдруге не дадуть.
router.delete("/:id", ah(async (req, res) => {
  const result = await Question.updateOne({ _id: req.params.id, arena: { $exists: true } }, { $unset: { arena: 1 } });
  if (!result.matchedCount) throw notFound("Запитання арени");
  res.json({ ok: true });
}));

export default router;
