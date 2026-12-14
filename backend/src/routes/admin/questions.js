import { Router } from "express";
import express from "express";
import { z } from "zod";
import { Question, Topic, Test, ArenaAnswer } from "../../models/index.js";
import { ah, parse, notFound, HttpError } from "../../middleware/errors.js";
import { normalizeQuestion, parseImport } from "../../services/questionImport.js";
import { grade, optionalId, objectId, pageParams, escapeRegex, subject, subjectFilter } from "./common.js";

const router = Router();

// Поля моделі Question з результату normalizeQuestion.
const questionFields = (q) => ({
  text: q.text, type: q.type, image: q.image, code: q.code, mono: q.mono, options: q.options,
  accepted: q.accepted, caseSensitive: q.caseSensitive, starter: q.starter, solution: q.solution, tests: q.tests,
  starterFile: q.starterFile, requirements: q.requirements,
  explanation: q.explanation, points: q.points
});

function listFilter(query) {
  const filter = {};
  if (query.topic === "none") filter.topic = null;
  else if (query.topic) filter.topic = query.topic;
  if (query.grade) filter.grade = Number(query.grade);
  if (subjectFilter(query.subject)) filter.subject = query.subject;
  if (query.type) filter.type = query.type;
  if (query.q) filter.text = { $regex: escapeRegex(String(query.q).slice(0, 100)), $options: "i" };
  if (query.ids) filter._id = { $in: String(query.ids).split(",").filter(Boolean) };
  return filter;
}

router.get("/", ah(async (req, res) => {
  const filter = listFilter(req.query);
  const { limit, skip, page } = pageParams(req.query, 500);
  const [questions, total] = await Promise.all([
    Question.find(filter).populate("topic", "title grade").sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Question.countDocuments(filter)
  ]);
  res.json({ questions, total, page, limit });
}));

router.get("/export", ah(async (req, res) => {
  const questions = await Question.find(listFilter(req.query)).populate("topic", "title").sort({ createdAt: 1 }).lean();
  res.json({
    questions: questions.map((q) => ({
      text: q.text,
      type: q.type,
      ...(q.image ? { image: q.image } : {}),
      ...(q.code ? { code: q.code } : {}),
      ...(q.mono ? { mono: true } : {}),
      ...(q.type === "program" ? {
        ...(q.starter ? { starter: q.starter } : {}),
        ...(q.solution ? { solution: q.solution } : {}),
        tests: q.tests.map((t) => ({ input: t.input, output: t.output, ...(t.hidden ? { hidden: true } : {}) }))
      } : {}),
      ...(q.type === "scratch" ? {
        requirements: q.requirements.map((r) => (r.min || r.value ? { check: r.check, ...(r.min ? { min: r.min } : {}), ...(r.value ? { value: r.value } : {}) } : r.check)),
        ...(q.starterFile ? { starterFile: q.starterFile } : {})
      } : {}),
      ...(q.type === "program" || q.type === "scratch" ? {} : q.type === "text" ? { accepted: q.accepted, ...(q.caseSensitive ? { caseSensitive: true } : {}) } : {
        options: q.options.map((o) => ({
          text: o.text,
          ...(o.image ? { image: o.image } : {}),
          ...(q.type === "single" || q.type === "multiple" ? { correct: o.correct } : {}),
          ...(q.type === "match" ? { match: o.match } : {})
        }))
      }),
      ...(q.explanation ? { explanation: q.explanation } : {}),
      points: q.points,
      ...(q.topic ? { topic: q.topic.title } : {}),
      ...(q.grade ? { grade: q.grade } : {})
    }))
  });
}));

router.get("/:id", ah(async (req, res) => {
  const question = await Question.findById(req.params.id).populate("topic", "title grade");
  if (!question) throw notFound("Запитання");
  res.json({ question });
}));

const meta = z.object({ topic: optionalId, grade, subject });

function fromBody(body) {
  const { topic, grade: g, subject: subj } = parse(meta, body);
  const q = normalizeQuestion({ ...body, topic: undefined, grade: undefined, subject: undefined });
  return { ...questionFields(q), topic, grade: g, subject: subj };
}

router.post("/", ah(async (req, res) => {
  res.status(201).json({ question: await Question.create(fromBody(req.body)) });
}));

router.put("/:id", ah(async (req, res) => {
  const question = await Question.findByIdAndUpdate(req.params.id, fromBody(req.body), { returnDocument: "after", runValidators: true });
  if (!question) throw notFound("Запитання");
  res.json({ question });
}));

async function removeQuestions(ids) {
  const result = await Question.deleteMany({ _id: { $in: ids } });
  await Test.updateMany({ questions: { $in: ids } }, { $pull: { questions: { $in: ids } } });
  await ArenaAnswer.deleteMany({ question: { $in: ids } });
  return result.deletedCount;
}

router.delete("/:id", ah(async (req, res) => {
  const deleted = await removeQuestions([req.params.id]);
  if (!deleted) throw notFound("Запитання");
  res.json({ ok: true });
}));

router.post("/bulk-delete", ah(async (req, res) => {
  const { ids } = parse(z.object({ ids: z.array(objectId).min(1).max(1000) }), req.body);
  res.json({ deleted: await removeQuestions(ids) });
}));

router.post("/bulk-update", ah(async (req, res) => {
  const { ids, topic, grade: g, subject: subj } = parse(z.object({ ids: z.array(objectId).min(1).max(1000), topic: optionalId, grade, subject }), req.body);
  const set = {};
  if ("subject" in req.body) set.subject = subj;
  if ("topic" in req.body) set.topic = topic;
  if ("grade" in req.body) set.grade = g;
  const result = await Question.updateMany({ _id: { $in: ids } }, { $set: set });
  res.json({ updated: result.modifiedCount });
}));

// Знаходить або створює тему за назвою.
async function topicByTitle(title, g, subj, cache) {
  const key = `${title.toLowerCase()}|${g ?? ""}|${subj}`;
  if (cache.has(key)) return cache.get(key);
  const re = new RegExp(`^${escapeRegex(title)}$`, "i");
  const topic = (await Topic.findOne({ title: re, grade: g ?? null, subject: subj })) || (await Topic.findOne({ title: re, subject: subj })) || (await Topic.create({ title, grade: g ?? null, subject: subj }));
  cache.set(key, topic._id);
  return topic._id;
}

// Імпорт JSON. dryRun=true — лише перевірка.
router.post("/import", express.json({ limit: "10mb" }), ah(async (req, res) => {
  const { data, topic, grade: g, subject: subj, dryRun, testTitle } = parse(z.object({
    data: z.unknown(),
    topic: optionalId,
    grade,
    subject,
    dryRun: z.boolean().optional().default(false),
    testTitle: z.string().trim().max(200).optional()
  }), req.body);
  const { defaults, questions } = parseImport(data);
  if (questions.length > 2000) throw new HttpError(400, "За один раз можна імпортувати до 2000 запитань");
  if (dryRun) {
    return res.json({ ok: true, count: questions.length, preview: questions.slice(0, 200) });
  }
  const cache = new Map();
  const docs = [];
  for (const q of questions) {
    const qGrade = q.grade ?? g ?? defaults.grade ?? null;
    let topicId = topic;
    const title = q.topicTitle || (!topic ? defaults.topic : null);
    if (title) topicId = await topicByTitle(title, qGrade, subj, cache);
    docs.push({ ...questionFields(q), topic: topicId, grade: qGrade, subject: subj });
  }
  const created = await Question.insertMany(docs);
  let test = null;
  if (testTitle) {
    test = await Test.create({ title: testTitle, topic: docs[0]?.topic || null, grade: g ?? defaults.grade ?? null, subject: subj, questions: created.map((q) => q._id) });
  }
  res.status(201).json({ ok: true, count: created.length, ids: created.map((q) => q._id), test });
}));

export default router;
