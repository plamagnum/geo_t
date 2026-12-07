import { Router } from "express";
import { z } from "zod";
import { Topic, Question, Test, MapWork } from "../../models/index.js";
import { ah, parse, notFound, HttpError } from "../../middleware/errors.js";
import { grade, subject, subjectFilter } from "./common.js";

const router = Router();
const schema = z.object({
  title: z.string().trim().min(1, "назва обов'язкова").max(200),
  grade,
  subject,
  practical: z.boolean().optional().default(false),
  description: z.string().max(2000).optional().default("")
});

router.get("/", ah(async (req, res) => {
  const filter = {};
  if (req.query.grade) filter.grade = Number(req.query.grade);
  if (subjectFilter(req.query.subject)) filter.subject = req.query.subject;
  if (req.query.practical) filter.practical = req.query.practical === "true";
  const topics = await Topic.find(filter).sort({ subject: 1, grade: 1, title: 1 }).lean();
  const counts = await Question.aggregate([{ $group: { _id: "$topic", n: { $sum: 1 } } }]);
  const byId = new Map(counts.map((c) => [String(c._id), c.n]));
  res.json({ topics: topics.map((t) => ({ ...t, questionCount: byId.get(String(t._id)) || 0 })) });
}));

router.post("/", ah(async (req, res) => {
  res.status(201).json({ topic: await Topic.create(parse(schema, req.body)) });
}));

router.put("/:id", ah(async (req, res) => {
  const topic = await Topic.findByIdAndUpdate(req.params.id, parse(schema, req.body), { returnDocument: "after", runValidators: true });
  if (!topic) throw notFound("Тему");
  res.json({ topic });
}));

router.delete("/:id", ah(async (req, res) => {
  const used = await Promise.all([Question.countDocuments({ topic: req.params.id }), Test.countDocuments({ topic: req.params.id }), MapWork.countDocuments({ topic: req.params.id })]);
  if (used.some(Boolean) && req.query.force !== "true") {
    throw new HttpError(409, `Тема використовується (запитань: ${used[0]}, тестів: ${used[1]}, карт: ${used[2]}). Видалити все одно?`);
  }
  const topic = await Topic.findByIdAndDelete(req.params.id);
  if (!topic) throw notFound("Тему");
  await Promise.all([Question, Test, MapWork].map((M) => M.updateMany({ topic: topic._id }, { $set: { topic: null } })));
  res.json({ ok: true });
}));

export default router;
