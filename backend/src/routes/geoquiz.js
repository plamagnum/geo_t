import { Router } from "express";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { GEOQUIZ_DIFFICULTIES, GeoQuizRun } from "../models/index.js";
import { ah, parse } from "../middleware/errors.js";
import { getSettings, catalog, mapGeometry, startRun, loadRun, runView, answer, skip, timeout, leaderboard, difficultyRules } from "../services/geoquiz/runs.js";
import { touchClient } from "../services/activity.js";

// «Вгадай на карті» для тих, хто увійшов (учні й учитель). Завдання вчителя запускаються
// через /api/student/assignments/:id/geoquiz, далі гра йде тими самими запитами.
const router = Router();

router.use(rateLimit({
  windowMs: 60_000,
  limit: 400,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => `u:${req.user._id}`,
  message: { error: "Забагато запитів. Зачекайте хвилину." }
}));

router.get("/catalog", ah(async (req, res) => {
  const settings = await getSettings();
  const rules = Object.fromEntries(GEOQUIZ_DIFFICULTIES.map((d) => [d, difficultyRules(settings, d)]));
  res.json({ maps: catalog(settings), rules });
}));

router.get("/maps/:id", ah(async (req, res) => {
  const settings = await getSettings();
  res.set("Cache-Control", "private, max-age=600");
  res.json(mapGeometry(String(req.params.id), settings));
}));

const startSchema = z.object({ mapId: z.string().max(40), difficulty: z.enum(GEOQUIZ_DIFFICULTIES).default("normal") });

router.post("/runs", ah(async (req, res) => {
  const { mapId, difficulty } = parse(startSchema, req.body);
  const run = await startRun(req.user, mapId, difficulty);
  res.status(201).json({ run: runView(run) });
}));

router.get("/runs/:id", ah(async (req, res) => {
  res.json({ run: runView(await loadRun(req.params.id, req.user)) });
}));

// Дії під час гри завдання записують і пристрій учня (як у тестах).
async function withClient(req, run) {
  if (run.submission) await touchClient({ _id: run.submission }, req);
}

router.post("/runs/:id/answer", ah(async (req, res) => {
  const { region } = parse(z.object({ region: z.string().max(10) }), req.body);
  const run = await loadRun(req.params.id, req.user);
  const result = await answer(run, region);
  await withClient(req, run);
  res.json(result);
}));

router.post("/runs/:id/skip", ah(async (req, res) => {
  res.json(await skip(await loadRun(req.params.id, req.user)));
}));

router.post("/runs/:id/timeout", ah(async (req, res) => {
  const run = await loadRun(req.params.id, req.user);
  const result = await timeout(run);
  await withClient(req, run);
  res.json(result);
}));

// Рекорди: учні бачать гравців своєї школи, учитель — усіх.
router.get("/leaderboard", ah(async (req, res) => {
  const { mapId, difficulty } = parse(startSchema, req.query);
  const school = req.user.role === "admin" ? null : req.user.school || null;
  res.json({ rows: await leaderboard(mapId, difficulty, { school }) });
}));

// Мої найкращі результати на кожній карті (для позначок у каталозі).
router.get("/mine", ah(async (req, res) => {
  const rows = await GeoQuizRun.aggregate([
    { $match: { user: req.user._id, status: { $in: ["finished", "failed"] } } },
    { $group: { _id: { map: "$mapId", difficulty: "$difficulty" }, best: { $max: "$percent" }, games: { $sum: 1 }, completed: { $max: { $cond: [{ $eq: ["$status", "finished"] }, 1, 0] } } } }
  ]);
  res.json({ best: rows.map((r) => ({ mapId: r._id.map, difficulty: r._id.difficulty, best: r.best, games: r.games, completed: Boolean(r.completed) })) });
}));

export default router;
