import express, { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { Snippet, Activity } from "../../models/index.js";
import { ah, parse, notFound } from "../../middleware/errors.js";
import { escapeRegex, subjectFilter, pageParams } from "./common.js";
import { snippetSchema, checkTargets, newCode, defaultExpiry } from "../../services/snippets.js";

// «Код для уроку»: учитель створює код із кроками, учні відкривають його за коротким кодом.
const router = Router();
// Код уроку може бути великим (кілька файлів, до 30 кроків) — у app.js ці шляхи оминають загальний ліміт 1 МБ.
router.use(express.json({ limit: "4mb" }));

const toId = (value) => {
  if (!mongoose.isValidObjectId(value)) throw notFound("Код");
  return value;
};

const summary = (s) => ({
  id: s._id,
  code: s.code,
  title: s.title,
  subject: s.subject,
  steps: s.steps?.length ?? s.stepCount ?? 0,
  openSteps: s.openSteps,
  access: s.access,
  classes: s.targets?.classes?.length || 0,
  students: s.targets?.students?.length || 0,
  expiresAt: s.expiresAt,
  active: s.active,
  views: s.views,
  createdAt: s.createdAt,
  updatedAt: s.updatedAt
});

const full = (s) => ({ ...summary(s), description: s.description, steps: s.steps, targets: s.targets });

async function prepare(body) {
  const data = parse(snippetSchema, body);
  if (data.access === "targets") await checkTargets(data.targets);
  else data.targets = { classes: [], students: [] };
  data.openSteps = Math.min(Math.max(data.openSteps || 1, 1), data.steps.length);
  return data;
}

router.get("/", ah(async (req, res) => {
  const filter = {};
  if (subjectFilter(req.query.subject)) filter.subject = req.query.subject;
  if (req.query.q) {
    const re = { $regex: escapeRegex(String(req.query.q).slice(0, 60)), $options: "i" };
    filter.$or = [{ title: re }, { code: re }];
  }
  const now = new Date();
  if (req.query.state === "live") Object.assign(filter, { active: true, expiresAt: { $gt: now } });
  if (req.query.state === "expired") filter.$and = [{ $or: [{ active: false }, { expiresAt: { $lte: now } }] }];
  const { limit, skip } = pageParams(req.query, 200);
  const [items, total] = await Promise.all([
    Snippet.aggregate([
      { $match: filter },
      { $sort: { updatedAt: -1 } },
      { $skip: skip },
      { $limit: limit },
      { $project: { code: 1, title: 1, subject: 1, openSteps: 1, access: 1, targets: 1, expiresAt: 1, active: 1, views: 1, createdAt: 1, updatedAt: 1, stepCount: { $size: "$steps" } } }
    ]),
    Snippet.countDocuments(filter)
  ]);
  res.json({ items: items.map(summary), total });
}));

router.get("/:id", ah(async (req, res) => {
  const snippet = await Snippet.findById(toId(req.params.id)).lean();
  if (!snippet) throw notFound("Код");
  res.json(full(snippet));
}));

router.post("/", ah(async (req, res) => {
  const data = await prepare(req.body);
  const snippet = await Snippet.create({ ...data, code: await newCode(), expiresAt: data.expiresAt || defaultExpiry(), author: req.user._id });
  res.status(201).json(full(snippet));
}));

router.put("/:id", ah(async (req, res) => {
  const data = await prepare(req.body);
  if (!data.expiresAt) delete data.expiresAt;
  const snippet = await Snippet.findByIdAndUpdate(toId(req.params.id), { $set: data }, { returnDocument: "after", runValidators: true });
  if (!snippet) throw notFound("Код");
  res.json(full(snippet));
}));

// Швидкі дії під час уроку: відкрити наступний крок, закрити доступ, продовжити термін.
const patchSchema = z.object({
  openSteps: z.coerce.number().int().min(1).optional(),
  active: z.boolean().optional(),
  expiresAt: z.coerce.date().optional(),
  extendDays: z.coerce.number().int().min(1).max(365).optional()
});

router.patch("/:id", ah(async (req, res) => {
  const data = parse(patchSchema, req.body);
  const snippet = await Snippet.findById(toId(req.params.id));
  if (!snippet) throw notFound("Код");
  if (data.openSteps !== undefined) snippet.openSteps = Math.min(data.openSteps, snippet.steps.length);
  if (data.active !== undefined) snippet.active = data.active;
  if (data.expiresAt) snippet.expiresAt = data.expiresAt;
  if (data.extendDays) snippet.expiresAt = new Date(Math.max(Date.now(), snippet.expiresAt.getTime()) + data.extendDays * 86400_000);
  await snippet.save();
  res.json(summary(snippet));
}));

// Копія для іншого класу чи нового навчального року: новий код, новий термін, закриті кроки.
router.post("/:id/copy", ah(async (req, res) => {
  const source = await Snippet.findById(toId(req.params.id)).lean();
  if (!source) throw notFound("Код");
  const { _id, code, createdAt, updatedAt, views, __v, ...rest } = source;
  const snippet = await Snippet.create({
    ...rest,
    title: `${source.title} (копія)`.slice(0, 200),
    code: await newCode(),
    openSteps: 1,
    active: true,
    expiresAt: defaultExpiry(),
    author: req.user._id
  });
  res.status(201).json(full(snippet));
}));

router.delete("/:id", ah(async (req, res) => {
  const snippet = await Snippet.findByIdAndDelete(toId(req.params.id));
  if (!snippet) throw notFound("Код");
  await Activity.updateMany({ snippet: snippet._id }, { $set: { snippet: null } });
  res.json({ ok: true });
}));

// Хто відкривав код: кількість переглядів, перший і останній перегляд, пристрої.
router.get("/:id/views", ah(async (req, res) => {
  const id = new mongoose.Types.ObjectId(String(toId(req.params.id)));
  const rows = await Activity.aggregate([
    { $match: { snippet: id, action: "snippet" } },
    { $sort: { createdAt: 1 } },
    { $group: { _id: "$user", count: { $sum: 1 }, firstAt: { $first: "$createdAt" }, lastAt: { $last: "$createdAt" }, ips: { $addToSet: "$ip" }, ua: { $last: "$ua" } } },
    { $sort: { lastAt: -1 } },
    { $limit: 1000 },
    { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "user", pipeline: [{ $project: { name: 1, login: 1, role: 1, grade: 1, classLetter: 1 } }] } },
    { $unwind: { path: "$user", preserveNullAndEmptyArrays: true } }
  ]);
  res.json({
    items: rows.map((r) => ({
      user: r.user ? { id: r.user._id, name: r.user.name, login: r.user.login, role: r.user.role, grade: r.user.grade, classLetter: r.user.classLetter } : null,
      count: r.count,
      firstAt: r.firstAt,
      lastAt: r.lastAt,
      ips: r.ips.filter(Boolean),
      ua: r.ua
    }))
  });
}));

export default router;
