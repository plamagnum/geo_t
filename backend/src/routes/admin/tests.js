import { Router } from "express";
import { z } from "zod";
import { Test, Assignment, Question } from "../../models/index.js";
import { ah, parse, notFound, HttpError } from "../../middleware/errors.js";
import { grade, optionalId, objectId, subject, subjectFilter } from "./common.js";

const router = Router();
const schema = z.object({
  title: z.string().trim().min(1, "назва обов'язкова").max(200),
  description: z.string().max(3000).optional().default(""),
  topic: optionalId,
  grade,
  subject,
  questions: z.array(objectId).max(500).default([]),
  settings: z.object({
    timerMode: z.enum(["off", "total", "perQuestion"]).default("off"),
    timerMinutes: z.coerce.number().int().min(1).max(240).default(20),
    timerSeconds: z.coerce.number().int().min(10).max(600).default(60),
    shuffleQuestions: z.boolean().default(true),
    shuffleOptions: z.boolean().default(true),
    showResults: z.enum(["none", "score", "full"]).default("score"),
    maxAttempts: z.coerce.number().int().min(1).max(100).default(20),
    finalMark: z.enum(["average", "best", "last"]).default("average"),
    protectText: z.boolean().default(true),
    instantFeedback: z.boolean().default(true)
  }).default({})
});

router.get("/", ah(async (req, res) => {
  const filter = {};
  if (req.query.grade) filter.grade = Number(req.query.grade);
  if (subjectFilter(req.query.subject)) filter.subject = req.query.subject;
  if (req.query.topic) filter.topic = req.query.topic;
  const tests = await Test.find(filter).populate("topic", "title").sort({ createdAt: -1 }).lean();
  res.json({ tests: tests.map((t) => ({ ...t, questionCount: t.questions.length })) });
}));

router.get("/:id", ah(async (req, res) => {
  const test = await Test.findById(req.params.id).populate("topic", "title").lean();
  if (!test) throw notFound("Тест");
  const questions = await Question.find({ _id: { $in: test.questions } }).populate("topic", "title").lean();
  const byId = new Map(questions.map((q) => [String(q._id), q]));
  res.json({ test: { ...test, questionDocs: test.questions.map((id) => byId.get(String(id))).filter(Boolean) } });
}));

router.post("/", ah(async (req, res) => {
  res.status(201).json({ test: await Test.create(parse(schema, req.body)) });
}));

router.put("/:id", ah(async (req, res) => {
  const test = await Test.findByIdAndUpdate(req.params.id, parse(schema, req.body), { returnDocument: "after", runValidators: true });
  if (!test) throw notFound("Тест");
  res.json({ test });
}));

router.post("/:id/duplicate", ah(async (req, res) => {
  const test = await Test.findById(req.params.id).lean();
  if (!test) throw notFound("Тест");
  delete test._id;
  res.status(201).json({ test: await Test.create({ ...test, title: `${test.title} (копія)` }) });
}));

router.delete("/:id", ah(async (req, res) => {
  if (await Assignment.exists({ test: req.params.id })) throw new HttpError(409, "Тест уже видано учням. Спершу видаліть завдання з ним.");
  const test = await Test.findByIdAndDelete(req.params.id);
  if (!test) throw notFound("Тест");
  res.json({ ok: true });
}));

export default router;
