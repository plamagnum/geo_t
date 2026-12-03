import { Router } from "express";
import { z } from "zod";
import { Assignment, Submission, Test, MapWork, User } from "../../models/index.js";
import { ah, parse, notFound, HttpError } from "../../middleware/errors.js";
import { removeUpload } from "../../services/uploads.js";
import { GRADES } from "../../config.js";
import { objectId, optionalId } from "./common.js";

const router = Router();
const date = z.union([z.coerce.date(), z.literal(""), z.null()]).optional().transform((v) => (v ? v : null));
const schema = z.object({
  kind: z.enum(["test", "map"]),
  test: optionalId,
  mapWork: optionalId,
  title: z.string().trim().max(200).optional().default(""),
  note: z.string().max(2000).optional().default(""),
  targets: z.object({
    grades: z.array(z.coerce.number().int().refine((g) => GRADES.includes(g))).default([]),
    students: z.array(objectId).max(1000).default([])
  }),
  availableFrom: date,
  dueAt: date,
  allowLate: z.boolean().optional().default(true),
  active: z.boolean().optional().default(true)
}).superRefine((v, ctx) => {
  if (v.kind === "test" && !v.test) ctx.addIssue({ code: "custom", path: ["test"], message: "оберіть тест" });
  if (v.kind === "map" && !v.mapWork) ctx.addIssue({ code: "custom", path: ["mapWork"], message: "оберіть контурну карту" });
  if (!v.targets.grades.length && !v.targets.students.length) ctx.addIssue({ code: "custom", path: ["targets"], message: "оберіть класи або учнів" });
  if (v.availableFrom && v.dueAt && v.dueAt < v.availableFrom) ctx.addIssue({ code: "custom", path: ["dueAt"], message: "термін здачі раніше за початок" });
});

async function prepare(body) {
  const data = parse(schema, body);
  if (data.kind === "test") {
    if (!(await Test.exists({ _id: data.test }))) throw notFound("Тест");
    data.mapWork = null;
  } else {
    if (!(await MapWork.exists({ _id: data.mapWork }))) throw notFound("Контурну карту");
    data.test = null;
  }
  const students = await User.countDocuments({ _id: { $in: data.targets.students }, role: "student" });
  if (students !== data.targets.students.length) throw new HttpError(400, "Серед обраних є неіснуючі учні");
  if (!data.availableFrom) data.availableFrom = new Date();
  return data;
}

router.get("/", ah(async (req, res) => {
  const filter = {};
  if (req.query.kind) filter.kind = req.query.kind;
  if (req.query.grade) filter["targets.grades"] = Number(req.query.grade);
  const assignments = await Assignment.find(filter)
    .populate("test", "title")
    .populate("mapWork", "title baseMap")
    .populate("targets.students", "name grade")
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
  const gradeCounts = Object.fromEntries((await User.aggregate([{ $match: { role: "student", active: true } }, { $group: { _id: "$grade", n: { $sum: 1 } } }])).map((g) => [g._id, g.n]));
  res.json({
    assignments: assignments.map((a) => {
      const fromGrades = a.targets.grades.reduce((sum, g) => sum + (gradeCounts[g] || 0), 0);
      const extra = a.targets.students.filter((s) => !a.targets.grades.includes(s.grade)).length;
      return { ...a, stats: byId[String(a._id)] || {}, audience: fromGrades + extra };
    })
  });
}));

router.get("/:id", ah(async (req, res) => {
  const assignment = await Assignment.findById(req.params.id).populate("test", "title").populate("mapWork", "title baseMap").populate("targets.students", "name grade login").lean();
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
  if ((existing.test && String(existing.test) !== String(data.test)) || (existing.mapWork && String(existing.mapWork) !== String(data.mapWork))) {
    if (await Submission.exists({ assignment: existing._id })) throw new HttpError(409, "Учні вже почали роботу — тест або карту змінити не можна");
  }
  existing.set(data);
  await existing.save();
  res.json({ assignment: existing });
}));

router.delete("/:id", ah(async (req, res) => {
  const assignment = await Assignment.findByIdAndDelete(req.params.id);
  if (!assignment) throw notFound("Завдання");
  const subs = await Submission.find({ assignment: assignment._id }).select("mapImage");
  await Promise.all(subs.map((s) => removeUpload(s.mapImage)));
  await Submission.deleteMany({ assignment: assignment._id });
  res.json({ ok: true, removedSubmissions: subs.length });
}));

export default router;
