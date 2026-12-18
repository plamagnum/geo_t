import { Router } from "express";
import { z } from "zod";
import { Assignment, Submission, Test, MapWork, User, School, GeoQuizRun, GEOQUIZ_DIFFICULTIES } from "../../models/index.js";
import { MAPS_CONFIG } from "../../services/geoquiz/config.js";
import { audienceFilter } from "../../services/visibility.js";
import { ah, parse, notFound, HttpError } from "../../middleware/errors.js";
import { removeUpload, submissionFiles } from "../../services/uploads.js";
import { GRADES, normalizeLetter } from "../../config.js";
import { objectId, optionalId, subjectFilter } from "./common.js";
import { mapSubjectKey } from "../../services/subjects.js";

const router = Router();
const date = z.union([z.coerce.date(), z.literal(""), z.null()]).optional().transform((v) => (v ? v : null));
const schema = z.object({
  kind: z.enum(["test", "map", "geoquiz"]),
  geoquiz: z.object({
    map: z.string().max(40).refine((m) => Boolean(MAPS_CONFIG[m]), "невідома карта"),
    difficulty: z.enum(GEOQUIZ_DIFFICULTIES).default("normal"),
    attempts: z.coerce.number().int().min(1).max(100).default(3),
    finalMark: z.enum(["average", "best", "last"]).default("average")
  }).nullable().optional(),
  test: optionalId,
  mapWork: optionalId,
  // Формат тесту: порожньо — звичайний тест, інакше ключ гри (теки frontend/src/games/).
  game: z.string().regex(/^[a-z0-9_-]{0,50}$/, "некоректна гра").optional().default(""),
  title: z.string().trim().max(200).optional().default(""),
  note: z.string().max(2000).optional().default(""),
  targets: z.object({
    classes: z.array(z.object({
      school: objectId,
      grade: z.coerce.number().int().refine((g) => GRADES.includes(g), "некоректний клас"),
      letter: z.string().max(10).optional().default("").transform(normalizeLetter)
    })).max(200).default([]),
    students: z.array(objectId).max(1000).default([])
  }),
  availableFrom: date,
  dueAt: date,
  allowLate: z.boolean().optional().default(true),
  active: z.boolean().optional().default(true)
}).superRefine((v, ctx) => {
  if (v.kind === "test" && !v.test) ctx.addIssue({ code: "custom", path: ["test"], message: "оберіть тест" });
  if (v.kind === "map" && !v.mapWork) ctx.addIssue({ code: "custom", path: ["mapWork"], message: "оберіть контурну карту" });
  if (v.kind === "geoquiz" && !v.geoquiz) ctx.addIssue({ code: "custom", path: ["geoquiz"], message: "оберіть карту вікторини" });
  if (!v.targets.classes.length && !v.targets.students.length) ctx.addIssue({ code: "custom", path: ["targets"], message: "оберіть класи або учнів" });
  if (v.availableFrom && v.dueAt && v.dueAt < v.availableFrom) ctx.addIssue({ code: "custom", path: ["dueAt"], message: "термін здачі раніше за початок" });
});

async function prepare(body) {
  const data = parse(schema, body);
  if (data.kind === "test") {
    const test = await Test.findById(data.test).select("subject");
    if (!test) throw notFound("Тест");
    data.subject = test.subject || "geography";
    data.mapWork = null;
  } else if (data.kind === "map") {
    data.subject = mapSubjectKey();
    data.game = "";
    if (!(await MapWork.exists({ _id: data.mapWork }))) throw notFound("Контурну карту");
    data.test = null;
  } else {
    // «Вгадай на карті» — предмет, у якого ввімкнено контурні карти (географія).
    data.subject = mapSubjectKey();
    data.game = "";
    data.test = null;
    data.mapWork = null;
  }
  if (data.kind !== "geoquiz") data.geoquiz = undefined;
  const students = await User.countDocuments({ _id: { $in: data.targets.students }, role: "student" });
  if (students !== data.targets.students.length) throw new HttpError(400, "Серед обраних є неіснуючі учні");
  const schoolIds = [...new Set(data.targets.classes.map((c) => c.school))];
  if (await School.countDocuments({ _id: { $in: schoolIds } }) !== schoolIds.length) throw new HttpError(400, "Серед обраних є неіснуюча школа");
  // Без дублікатів; якщо обрано всю паралель, окремі букви цієї паралелі зайві.
  const seen = new Set();
  data.targets.classes = data.targets.classes.filter((c) => {
    const key = `${c.school}:${c.grade}:${c.letter}`;
    const whole = `${c.school}:${c.grade}:`;
    if (seen.has(key) || (c.letter && data.targets.classes.some((o) => `${o.school}:${o.grade}:${o.letter}` === whole))) return false;
    seen.add(key);
    return true;
  });
  if (!data.availableFrom) data.availableFrom = new Date();
  return data;
}

router.get("/", ah(async (req, res) => {
  const filter = {};
  if (req.query.kind) filter.kind = req.query.kind;
  if (subjectFilter(req.query.subject)) filter.subject = req.query.subject;
  if (req.query.grade || req.query.school) {
    filter["targets.classes"] = { $elemMatch: { ...(req.query.grade ? { grade: Number(req.query.grade) } : {}), ...(req.query.school ? { school: req.query.school } : {}) } };
  }
  const assignments = await Assignment.find(filter)
    .populate("test", "title")
    .populate("mapWork", "title baseMap")
    .populate("targets.students", "name grade classLetter")
    .populate("targets.classes.school", "name")
    .sort({ createdAt: -1 })
    .lean();
  const stats = await Submission.aggregate([
    { $match: { assignment: { $in: assignments.map((a) => a._id) } } },
    { $group: { _id: { a: "$assignment", s: "$status" }, n: { $sum: 1 } } }
  ]);
  const byId = {};
  stats.forEach(({ _id, n }) => {
    const key = String(_id.a);
    byId[key] = byId[key] || {};
    byId[key][_id.s] = n;
  });
  // Скільки учнів мають виконати завдання.
  const audiences = await Promise.all(assignments.map((a) => {
    const filter = audienceFilter({
      classes: a.targets.classes.filter((c) => c.school).map((c) => ({ ...c, school: c.school._id })),
      students: a.targets.students.map((s) => s._id)
    });
    return filter ? User.countDocuments(filter) : 0;
  }));
  res.json({
    assignments: assignments.map((a, i) => ({ ...a, stats: byId[String(a._id)] || {}, audience: audiences[i] }))
  });
}));

router.get("/:id", ah(async (req, res) => {
  const assignment = await Assignment.findById(req.params.id).populate("test", "title").populate("mapWork", "title baseMap").populate("targets.students", "name grade classLetter login").populate("targets.classes.school", "name").lean();
  if (!assignment) throw notFound("Завдання");
  res.json({ assignment });
}));

router.post("/", ah(async (req, res) => {
  res.status(201).json({ assignment: await Assignment.create(await prepare(req.body)) });
}));

router.put("/:id", ah(async (req, res) => {
  const data = await prepare(req.body);
  const existing = await Assignment.findById(req.params.id);
  if (!existing) throw notFound("Завдання");
  const geoChanged = existing.kind === "geoquiz" && (data.kind !== "geoquiz" || existing.geoquiz?.map !== data.geoquiz?.map || existing.geoquiz?.difficulty !== data.geoquiz?.difficulty);
  if (geoChanged || (existing.test && String(existing.test) !== String(data.test)) || (existing.mapWork && String(existing.mapWork) !== String(data.mapWork))) {
    if (await Submission.exists({ assignment: existing._id })) throw new HttpError(409, "Учні вже почали роботу — тест, карту чи рівень змінити не можна");
  }
  existing.set(data);
  await existing.save();
  res.json({ assignment: existing });
}));

router.delete("/:id", ah(async (req, res) => {
  const assignment = await Assignment.findByIdAndDelete(req.params.id);
  if (!assignment) throw notFound("Завдання");
  const subs = await Submission.find({ assignment: assignment._id }).select("mapImage items.text");
  await Promise.all(subs.flatMap(submissionFiles).map(removeUpload));
  await Submission.deleteMany({ assignment: assignment._id });
  await GeoQuizRun.deleteMany({ assignment: assignment._id });
  res.json({ ok: true, removedSubmissions: subs.length });
}));

export default router;
