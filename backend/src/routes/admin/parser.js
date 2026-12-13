import { Router } from "express";
import express from "express";
import { z } from "zod";
import { ParseJob, Question, Test } from "../../models/index.js";
import { ah, parse, notFound, HttpError } from "../../middleware/errors.js";
import { normalizeQuestion } from "../../services/questionImport.js";
import { grade, optionalId, subject } from "./common.js";

const router = Router();

// Готові шаблони. Селектори для конкретних сайтів — у parser/geoparser/presets.py, а тут:
//   title     — назва в списку;
//   hint      — підказка для вчителя на сторінці «Парсер»;
//   noAnswers — на сторінках сайту немає правильних відповідей (їх позначають вручну);
//   match     — ознаки, за якими шаблон обирається сам: url — регулярний вираз для посилання,
//               html — для вставленого коду сторінки.
export const PRESETS = [
  {
    id: "naurok",
    title: "«На Урок» (naurok.com.ua/test/…)",
    hint: "Вставте посилання на сторінку тесту (naurok.com.ua/test/…) або збережений HTML-код цієї сторінки (Ctrl+U у браузері → скопіювати все). Парсер забирає текст запитань, варіанти й зображення; градуси (3000⁰) перетворюються на «°». Назва тесту підставляється автоматично.",
    noAnswers: true,
    match: { url: "naurok\\.com\\.ua", html: "tb-single-q" }
  },
  {
    id: "vseosvita",
    title: "«Всеосвіта» (vseosvita.ua/test/…)",
    hint: "Вставте посилання на сторінку тесту (vseosvita.ua/test/…) або її збережений HTML-код. Беруться запитання з однією та кількома правильними відповідями, зображення й назва тесту; запитання інших типів (відповідність, відкрита відповідь) пропускаються. Якщо вставити збережену сторінку власних результатів, позначені варіанти стануть правильними.",
    noAnswers: true,
    match: { url: "vseosvita\\.ua", html: "vr-quest" }
  },
  {
    id: "simple",
    title: "Простий HTML (div.question, ul.answers)",
    hint: "Для власних сторінок і файлів «Школи Онлайн»: блок div.question, текст .question-text, варіанти ul.answers > li. Правильний варіант — клас correct або атрибут data-correct=\"true\".",
    match: { html: "class=[\"']?question-text" }
  },
  { id: "generic", title: "Універсальний (свої CSS-селектори)" },
  {
    id: "auto",
    title: "Автовизначення (списки з варіантами)",
    hint: "Шукає групи перемикачів (radio/checkbox) з однаковою назвою і списки після запитань зі знаком «?». Правильні відповіді визначаються за класами correct, right, правильн…, атрибутом data-correct або позначкою checked. Для конкретного сайту краще додати окремий шаблон."
  }
];

const url = z.string().trim().url("некоректне посилання").refine((u) => /^https?:\/\//i.test(u), "лише http/https");
const selectors = z.object({
  question: z.string().max(300).optional().default(""),
  text: z.string().max(300).optional().default(""),
  image: z.string().max(300).optional().default(""),
  option: z.string().max(300).optional().default(""),
  optionText: z.string().max(300).optional().default(""),
  optionImage: z.string().max(300).optional().default(""),
  correct: z.string().max(300).optional().default(""),
  explanation: z.string().max(300).optional().default(""),
  nextPage: z.string().max(300).optional().default(""),
  multiple: z.string().max(300).optional().default("")
}).partial().default({});

const jobSchema = z.object({
  urls: z.array(url).max(50).default([]),
  html: z.string().max(5_000_000).optional().default(""),
  baseUrl: z.union([url, z.literal("")]).optional().default(""),
  preset: z.string().max(50).optional().default("generic"),
  selectors,
  followPagination: z.boolean().optional().default(false),
  maxPages: z.coerce.number().int().min(1).max(50).optional().default(1),
  topic: optionalId,
  grade
}).refine((v) => v.urls.length || v.html.trim(), { message: "додайте посилання або HTML-код сторінки", path: ["urls"] });

router.get("/presets", (req, res) => res.json({ presets: PRESETS }));

router.get("/jobs", ah(async (req, res) => {
  const jobs = await ParseJob.find().select("-items -input.html").populate("topic", "title").sort({ createdAt: -1 }).limit(100).lean();
  const counts = await ParseJob.aggregate([{ $project: { n: { $size: "$items" }, imported: { $size: { $filter: { input: "$items", cond: "$$this.imported" } } } } }]);
  const byId = new Map(counts.map((c) => [String(c._id), c]));
  res.json({ jobs: jobs.map((j) => ({ ...j, itemCount: byId.get(String(j._id))?.n || 0, importedCount: byId.get(String(j._id))?.imported || 0 })) });
}));

router.post("/jobs", express.json({ limit: "6mb" }), ah(async (req, res) => {
  const data = parse(jobSchema, req.body);
  if (!PRESETS.some((p) => p.id === data.preset)) throw new HttpError(400, "Невідомий шаблон парсера");
  if (data.preset === "generic" && !data.selectors.question) throw new HttpError(400, "Для універсального шаблону вкажіть селектор блоку запитання");
  const job = await ParseJob.create({
    input: { urls: data.urls, html: data.html, baseUrl: data.baseUrl, preset: data.preset, selectors: data.selectors, followPagination: data.followPagination, maxPages: data.maxPages },
    topic: data.topic,
    grade: data.grade,
    createdBy: req.user._id
  });
  res.status(201).json({ job: { _id: job._id, status: job.status } });
}));

router.get("/jobs/:id", ah(async (req, res) => {
  const job = await ParseJob.findById(req.params.id).select("-input.html").populate("topic", "title").lean();
  if (!job) throw notFound("Завдання парсера");
  res.json({ job });
}));

router.post("/jobs/:id/retry", ah(async (req, res) => {
  const job = await ParseJob.findOneAndUpdate({ _id: req.params.id, status: { $in: ["done", "error"] } }, { $set: { status: "queued", items: [], log: [], error: "", pageTitle: "" } }, { returnDocument: "after" });
  if (!job) throw new HttpError(409, "Завдання ще виконується");
  res.json({ job: { _id: job._id, status: job.status } });
}));

router.delete("/jobs/:id", ah(async (req, res) => {
  const job = await ParseJob.findByIdAndDelete(req.params.id);
  if (!job) throw notFound("Завдання парсера");
  res.json({ ok: true });
}));

// Імпорт обраних (і, можливо, відредагованих) результатів у банк запитань.
router.post("/jobs/:id/import", express.json({ limit: "6mb" }), ah(async (req, res) => {
  const { items, topic, grade: g, subject: subj, testTitle } = parse(z.object({
    items: z.array(z.object({ itemId: z.string(), question: z.record(z.string(), z.unknown()) })).min(1).max(2000),
    topic: optionalId,
    grade,
    subject,
    testTitle: z.string().trim().max(200).optional()
  }), req.body);
  const job = await ParseJob.findById(req.params.id);
  if (!job) throw notFound("Завдання парсера");
  const docs = items.map(({ question }, i) => {
    const q = normalizeQuestion(question, i);
    const item = job.items.id(items[i].itemId);
    return { text: q.text, type: q.type, image: q.image, code: q.code, mono: q.mono, options: q.options, accepted: q.accepted, caseSensitive: q.caseSensitive, starter: q.starter, solution: q.solution, tests: q.tests, starterFile: q.starterFile, requirements: q.requirements, explanation: q.explanation, points: q.points, topic: topic ?? job.topic, grade: g ?? job.grade, subject: subj, source: { url: item?.sourceUrl || "", job: job._id } };
  });
  const created = await Question.insertMany(docs);
  items.forEach(({ itemId }) => {
    const item = job.items.id(itemId);
    if (item) item.imported = true;
  });
  await job.save();
  const test = testTitle ? await Test.create({ title: testTitle, topic: topic ?? job.topic, grade: g ?? job.grade, subject: subj, questions: created.map((q) => q._id) }) : null;
  res.status(201).json({ count: created.length, test });
}));

export default router;
