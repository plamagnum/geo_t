import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { GeoQuizRun, GeoQuizSettings, GEOQUIZ_DIFFICULTIES, User } from "../../models/index.js";
import { ah, parse, notFound } from "../../middleware/errors.js";
import { pageParams, escapeRegex } from "./common.js";
import { normalizeLetter } from "../../config.js";
import { MAPS_CONFIG } from "../../services/geoquiz/config.js";
import { getSettings, catalog, DEFAULTS } from "../../services/geoquiz/runs.js";

// «Вгадай на карті»: налаштування вчителя, статистика за картами, усі ігри учнів.
const router = Router();

router.get("/settings", ah(async (req, res) => {
  const settings = await getSettings();
  const stats = await GeoQuizRun.aggregate([
    { $match: { status: { $in: ["finished", "failed"] } } },
    { $group: { _id: "$mapId", games: { $sum: 1 }, players: { $addToSet: "$user" }, avg: { $avg: "$percent" }, completed: { $sum: { $cond: [{ $eq: ["$status", "finished"] }, 1, 0] } } } }
  ]);
  const byMap = new Map(stats.map((s) => [s._id, s]));
  res.json({
    normalLives: settings.normalLives,
    hardLives: settings.hardLives,
    hardTurnLimit: settings.hardTurnLimit,
    defaults: DEFAULTS,
    maps: catalog(settings, { all: true }).map((m) => {
      const s = byMap.get(m.id);
      return { ...m, games: s?.games || 0, players: s?.players.length || 0, completed: s?.completed || 0, avgPercent: s ? Math.round(s.avg) : null };
    })
  });
}));

const settingsSchema = z.object({
  normalLives: z.coerce.number().int().min(1).max(20),
  hardLives: z.coerce.number().int().min(1).max(20),
  hardTurnLimit: z.coerce.number().int().min(5).max(120),
  maps: z.array(z.object({
    id: z.string().refine((id) => Boolean(MAPS_CONFIG[id]), "невідома карта"),
    enabled: z.boolean(),
    title: z.string().trim().max(60).default(""),
    subtitle: z.string().trim().max(120).default("")
  })).max(100).default([])
});

router.put("/settings", ah(async (req, res) => {
  const data = parse(settingsSchema, req.body);
  // Назва, що збігається зі стандартною, не зберігається — тоді зміни в каталозі підхопляться самі.
  const maps = data.maps.map((m) => ({
    mapId: m.id,
    enabled: m.enabled,
    title: m.title === MAPS_CONFIG[m.id].title ? "" : m.title,
    subtitle: m.subtitle === MAPS_CONFIG[m.id].subtitle ? "" : m.subtitle
  }));
  await GeoQuizSettings.findOneAndUpdate({ key: "global" }, { $set: { normalLives: data.normalLives, hardLives: data.hardLives, hardTurnLimit: data.hardTurnLimit, maps } }, { upsert: true, runValidators: true });
  res.json({ ok: true });
}));

// Усі ігри: фільтри за картою, рівнем, учнем, класом; лише завдання або лише вільна гра.
router.get("/runs", ah(async (req, res) => {
  const filter = { status: { $in: ["finished", "failed"] } };
  if (req.query.status === "playing") filter.status = "playing";
  if (MAPS_CONFIG[req.query.mapId]) filter.mapId = req.query.mapId;
  if (GEOQUIZ_DIFFICULTIES.includes(req.query.difficulty)) filter.difficulty = req.query.difficulty;
  if (req.query.mode === "assignment") filter.assignment = { $ne: null };
  if (req.query.mode === "free") filter.assignment = null;
  if (mongoose.isValidObjectId(req.query.school)) filter.school = new mongoose.Types.ObjectId(String(req.query.school));
  if (req.query.grade) filter.grade = Number(req.query.grade);
  if (req.query.letter) filter.classLetter = normalizeLetter(req.query.letter);
  if (req.query.q) {
    const re = { $regex: escapeRegex(String(req.query.q).slice(0, 60)), $options: "i" };
    filter.user = { $in: (await User.find({ $or: [{ name: re }, { login: re }] }).select("_id").limit(2000).lean()).map((u) => u._id) };
  }
  const { limit, skip, page } = pageParams(req.query, 200);
  const [runs, total] = await Promise.all([
    GeoQuizRun.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate("user", "name login grade classLetter role").populate("assignment", "title").lean(),
    GeoQuizRun.countDocuments(filter)
  ]);
  res.json({
    total,
    page,
    limit,
    runs: runs.map((r) => ({
      id: r._id,
      user: r.user ? { id: r.user._id, name: r.user.name, login: r.user.login, role: r.user.role } : null,
      grade: r.grade,
      classLetter: r.classLetter,
      mapId: r.mapId,
      mapTitle: MAPS_CONFIG[r.mapId]?.title || r.mapId,
      difficulty: r.difficulty,
      assignment: r.assignment ? { id: r.assignment._id, title: r.assignment.title } : null,
      submission: r.submission,
      status: r.status,
      percent: r.percent,
      firstTry: r.firstTry,
      solved: r.solved.length,
      total: r.total,
      mistakes: r.mistakes,
      seconds: r.seconds,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt
    }))
  });
}));

// Видалити гру з рекордів (лише вільну гру: роботи за завданнями видаляються в «Результатах»).
router.delete("/runs/:id", ah(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw notFound("Гру");
  const run = await GeoQuizRun.findOneAndDelete({ _id: req.params.id, submission: null });
  if (!run) throw notFound("Гру");
  res.json({ ok: true });
}));

export default router;
