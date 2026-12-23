import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { forgetPlays } from "../../services/play.js";
import { Submission, ResetSubmission, Question, Assignment, Test, MapWork, User, GeoQuizRun } from "../../models/index.js";
import { MAPS_CONFIG } from "../../services/geoquiz/config.js";
import { runView } from "../../services/geoquiz/runs.js";
import { ah, parse, notFound, HttpError } from "../../middleware/errors.js";
import { syncAttempt } from "../../services/attempts.js";
import { finalsFor, averageOfFinals, FINAL_MARK_LABELS } from "../../services/finalMarks.js";
import { questionView, scoreQuestion } from "../../services/questionTypes.js";
import { toMark } from "../../services/scoring.js";
import { removeUpload, submissionFiles } from "../../services/uploads.js";
import { pageParams, subjectFilter, objectId, UK } from "./common.js";
import { RESETTABLE, resetSubmissions, restoreSubmissions } from "../../services/resetMarks.js";
import { normalizeLetter } from "../../config.js";
import { subjectTitle } from "../../services/subjects.js";
import { schoolNames } from "../../services/schools.js";

const router = Router();

// Завершуємо тести, у яких вийшов час, щоб у звітах були актуальні дані.
async function finalizeExpired() {
  const open = await Submission.find({ kind: "test", status: "in_progress" }).limit(300);
  const tests = new Map();
  for (const sub of open) {
    const assignment = await Assignment.findById(sub.assignment).select("test");
    if (!assignment) continue;
    const key = String(assignment.test);
    if (!tests.has(key)) tests.set(key, await Test.findById(assignment.test));
    if (tests.get(key)) await syncAttempt(sub, tests.get(key));
  }
}

// Агрегації не перетворюють рядки на ObjectId — робимо це самі.
const toId = (value) => {
  if (!mongoose.isValidObjectId(value)) throw new HttpError(400, "Некоректний ідентифікатор");
  return new mongoose.Types.ObjectId(String(value));
};

function filterFrom(query) {
  const filter = {};
  if (query.school) filter.school = toId(query.school);
  if (query.grade) filter.grade = Number(query.grade);
  if (query.letter) filter.classLetter = normalizeLetter(query.letter);
  if (subjectFilter(query.subject)) filter.subject = query.subject;
  if (query.student) filter.student = toId(query.student);
  if (query.kind) filter.kind = query.kind;
  if (query.assignment) filter.assignment = toId(query.assignment);
  if (query.status) filter.status = { $in: String(query.status).split(",") };
  else filter.status = { $ne: "in_progress" };
  if (query.from || query.to) {
    filter.submittedAt = {};
    if (query.from) filter.submittedAt.$gte = new Date(query.from);
    if (query.to) {
      const to = new Date(query.to);
      if (/^\d{4}-\d{2}-\d{2}$/.test(query.to)) to.setHours(23, 59, 59, 999);
      filter.submittedAt.$lte = to;
    }
  }
  if (query.late === "true") filter.late = true;
  return filter;
}

const row = (s, names = new Map()) => ({
  id: s._id,
  kind: s.kind,
  game: s.game || "",
  subject: s.subject,
  status: s.status,
  attempt: s.attempt,
  school: s.school,
  schoolName: names.get(String(s.school)) || "",
  grade: s.grade,
  classLetter: s.classLetter || "",
  student: s.student ? { id: s.student._id, name: s.student.name, login: s.student.login, grade: s.student.grade, classLetter: s.student.classLetter } : null,
  assignment: s.assignment ? { id: s.assignment._id, title: s.assignment.title || s.assignment.test?.title || s.assignment.mapWork?.title || MAPS_CONFIG[s.assignment.geoquiz?.map]?.title || s.assignment.play?.title, dueAt: s.assignment.dueAt, allowLate: s.assignment.allowLate } : null,
  startedAt: s.startedAt,
  submittedAt: s.submittedAt,
  late: s.late,
  autoSubmitted: s.autoSubmitted,
  score: s.score,
  maxScore: s.maxScore,
  percent: s.percent,
  mark: s.mark,
  comment: s.comment,
  checkedAt: s.checkedAt,
  mapImage: s.mapImage,
  // Скільки різних пристроїв (IP + браузер) і IP-адрес було під час роботи.
  devices: s.clients?.length || 0,
  ips: new Set((s.clients || []).map((c) => c.ip)).size
});

const populateList = (query) => query
  .populate("student", "name login grade classLetter")
  .populate({ path: "assignment", select: "title dueAt allowLate test mapWork geoquiz play", populate: [{ path: "test", select: "title" }, { path: "mapWork", select: "title" }] });

// Роботи за алфавітом: клас, прізвище, а в одного учня — новіші спершу. Ім'я лежить у колекції учнів, тож сортуємо через $lookup.
async function byName(Model, filter, { skip = 0, limit }) {
  const order = await Model.aggregate([
    { $match: filter },
    { $project: { student: 1, grade: 1, classLetter: 1, submittedAt: 1 } },
    { $lookup: { from: User.collection.name, localField: "student", foreignField: "_id", as: "user", pipeline: [{ $project: { name: 1 } }] } },
    { $set: { name: { $ifNull: [{ $first: "$user.name" }, ""] } } },
    { $sort: { grade: 1, classLetter: 1, name: 1, student: 1, submittedAt: -1, _id: -1 } },
    { $skip: skip }, { $limit: limit }, { $project: { _id: 1 } }
  ]).collation(UK).allowDiskUse(true);
  const subs = await populateList(Model.find({ _id: { $in: order.map((x) => x._id) } }));
  const byId = new Map(subs.map((s) => [String(s._id), s]));
  return order.map((x) => byId.get(String(x._id))).filter(Boolean);
}

router.get("/", ah(async (req, res) => {
  await finalizeExpired();
  const filter = filterFrom(req.query);
  const { limit, skip, page } = pageParams(req.query, 500);
  const [subs, total, summary] = await Promise.all([
    req.query.sort === "name" ? byName(Submission, filter, { skip, limit }) : populateList(Submission.find(filter)).sort({ submittedAt: -1, updatedAt: -1 }).skip(skip).limit(limit),
    Submission.countDocuments(filter),
    Submission.aggregate([{ $match: filter }, { $group: { _id: null, avg: { $avg: "$mark" }, toCheck: { $sum: { $cond: [{ $eq: ["$status", "submitted"] }, 1, 0] } } } }])
  ]);
  const names = await schoolNames([...new Set(subs.map((s) => String(s.school)))]);
  res.json({ submissions: subs.map((s) => row(s, names)), total, page, limit, average: summary[0]?.avg ? Math.round(summary[0].avg * 10) / 10 : null, toCheck: summary[0]?.toCheck || 0 });
}));

// Підсумкові оцінки: один рядок на учня й завдання, з усіма спробами.
const kindLabel = (r) => (r.kind === "test" ? (r.game ? `гра (${r.game})` : "тест") : r.kind === "geoquiz" ? "вгадай на карті" : r.kind === "play" ? "гра" : "контурна карта");

async function finalRows(query) {
  const subs = await populateList(Submission.find(filterFrom(query))).sort({ attempt: 1 }).limit(20000);
  const groups = await finalsFor(subs);
  const names = await schoolNames([...new Set(subs.map((s) => String(s.school)))]);
  const rows = [...groups.values()].map((g) => {
    const first = row(g.subs[0], names);
    const last = g.subs[g.subs.length - 1];
    return {
      id: `${g.student}:${g.assignment}`,
      kind: first.kind,
      game: first.game,
      subject: first.subject,
      school: first.school,
      schoolName: first.schoolName,
      grade: last.grade,
      classLetter: last.classLetter || "",
      student: first.student,
      assignment: first.assignment,
      submittedAt: g.subs.reduce((d, s) => (s.submittedAt && (!d || s.submittedAt > d) ? s.submittedAt : d), null),
      attempts: g.subs.map((s) => ({ id: s._id, attempt: s.attempt, status: s.status, mark: s.mark, late: s.late, startedAt: s.startedAt, submittedAt: s.submittedAt })),
      mode: g.mode,
      final: g.final
    };
  });
  const collator = new Intl.Collator("uk");
  rows.sort((a, b) => a.grade - b.grade || collator.compare(a.classLetter, b.classLetter)
    || collator.compare(a.student?.name || "", b.student?.name || "") || collator.compare(a.assignment?.title || "", b.assignment?.title || ""));
  return { rows, average: averageOfFinals(groups.values()) };
}

router.get("/finals", ah(async (req, res) => {
  await finalizeExpired();
  const { limit, skip, page } = pageParams(req.query, 500);
  const { rows, average } = await finalRows(req.query);
  res.json({ rows: rows.slice(skip, skip + limit), total: rows.length, page, limit, average });
}));

// CSV для Excel (роздільник «;», BOM для кирилиці).
const csvEscape = (v) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const sendCsv = (res, lines, name) => {
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
  res.send(`\ufeff${lines.join("\r\n")}`);
};

router.get("/finals.csv", ah(async (req, res) => {
  const { rows } = await finalRows(req.query);
  const lines = [["Учень", "Логін", "Школа", "Клас", "Предмет", "Завдання", "Тип", "Спроб", "Оцінки за спроби", "Підсумок", "Середнє точно", "Підсумкова оцінка"].join(";")];
  rows.forEach((r) => {
    lines.push([
      r.student?.name, r.student?.login, r.schoolName, `${r.grade}${r.classLetter ? `-${r.classLetter}` : ""}`, subjectTitle(r.subject), r.assignment?.title, kindLabel(r),
      r.attempts.length, r.attempts.map((a) => a.mark ?? "—").join(", "), FINAL_MARK_LABELS[r.mode], r.final ? String(r.final.exact).replace(".", ",") : "", r.final?.mark ?? ""
    ].map(csvEscape).join(";"));
  });
  sendCsv(res, lines, "final-marks.csv");
}));

router.get("/export.csv", ah(async (req, res) => {
  const subs = await byName(Submission, filterFrom(req.query), { limit: 10000 });
  const fmt = (d) => (d ? new Date(d).toLocaleString("uk-UA", { timeZone: process.env.TZ || "Europe/Kyiv" }) : "");
  const statuses = { submitted: "на перевірці", checked: "перевірено", returned: "повернено", in_progress: "виконується" };
  const names = await schoolNames([...new Set(subs.map((s) => String(s.school)))]);
  const lines = [["Учень", "Логін", "Школа", "Клас", "Предмет", "Завдання", "Тип", "Спроба", "Статус", "Здано", "Із запізненням", "Бали", "Відсоток", "Оцінка", "Коментар", "IP-адреси", "Пристроїв"].join(";")];
  subs.forEach((s) => {
    const r = row(s, names);
    lines.push([
      r.student?.name, r.student?.login, r.schoolName, `${r.grade}${r.classLetter ? `-${r.classLetter}` : ""}`, subjectTitle(r.subject), r.assignment?.title, kindLabel(r), r.attempt,
      statuses[r.status], fmt(r.submittedAt), r.late ? "так" : "", r.score !== null ? `${r.score}/${r.maxScore}` : "", r.percent ?? "", r.mark ?? "", r.comment,
      [...new Set((s.clients || []).map((c) => c.ip))].join(", "), r.devices || ""
    ].map(csvEscape).join(";"));
  });
  sendCsv(res, lines, "results.csv");
}));

// ------------------------------------------------------------ Скидання оцінок
// Учень набрав кілька спроб помилково (не розібрався, як проходити тест) — учитель скидає їх:
// вони не рахуються, спроби повертаються учневі. Скинуте можна повернути назад.
const idList = z.object({ ids: z.array(objectId).min(1).max(2000) });
const MAX_PREVIEW = 1000;

// Які спроби з оцінкою не вище max потрапляють під фільтр (для скидання одразу кільком учням).
router.get("/reset/preview", ah(async (req, res) => {
  const { max } = parse(z.object({ max: z.coerce.number().int().min(1).max(12) }), req.query);
  if (!req.query.assignment && !req.query.student && !req.query.grade) throw new HttpError(400, "Спершу оберіть клас, учня або завдання");
  const filter = { $and: [filterFrom(req.query), RESETTABLE, { mark: { $ne: null, $lte: max } }] };
  const [subs, total] = await Promise.all([
    byName(Submission, filter, { limit: MAX_PREVIEW }),
    Submission.countDocuments(filter)
  ]);
  res.json({ submissions: subs.map((s) => row(s)), total });
}));

router.post("/reset", ah(async (req, res) => {
  res.json({ reset: await resetSubmissions(parse(idList, req.body).ids, req.user._id) });
}));

router.get("/reset", ah(async (req, res) => {
  const filter = filterFrom(req.query);
  const { limit, skip, page } = pageParams(req.query, 500);
  const [subs, total] = await Promise.all([
    req.query.sort === "name" ? byName(ResetSubmission, filter, { skip, limit }) : populateList(ResetSubmission.find(filter)).sort({ resetAt: -1, student: 1, attempt: 1 }).skip(skip).limit(limit),
    ResetSubmission.countDocuments(filter)
  ]);
  const names = await schoolNames([...new Set(subs.map((s) => String(s.school)))]);
  res.json({ submissions: subs.map((s) => ({ ...row(s, names), resetAt: s.resetAt })), total, page, limit });
}));

router.post("/restore", ah(async (req, res) => {
  res.json({ restored: await restoreSubmissions(parse(idList, req.body).ids) });
}));

router.get("/:id", ah(async (req, res) => {
  const sub = await populateList(Submission.findById(req.params.id));
  if (!sub) throw notFound("Роботу");
  const result = row(sub, await schoolNames([String(sub.school)]));
  result.clients = sub.clients || [];
  if (sub.kind === "test") {
    const questions = await Question.find({ _id: { $in: sub.items.map((i) => i.question) } }).lean();
    const byId = new Map(questions.map((q) => [String(q._id), q]));
    // Подання як у розборі для учня (з правильними відповідями) — фронтенд показує його тим самим компонентом.
    result.items = sub.items.map((item) => {
      const q = byId.get(String(item.question));
      return {
        view: q ? questionView(q, item, { reveal: true, teacher: true }) : null,
        selected: item.selected,
        correct: item.correct,
        score: item.score,
        points: item.points ?? q?.points
      };
    });
  } else if (sub.kind === "geoquiz") {
    // Хід гри: скільки відгадано з першої спроби, помилки, час і регіони з помилками.
    const run = await GeoQuizRun.findOne({ submission: sub._id });
    result.geoquiz = run ? { ...runView(run), title: MAPS_CONFIG[run.mapId]?.title || run.mapId } : null;
  } else if (sub.kind === "play") {
    // Гра модуля «Ігри»: чим закінчилася і всі рішення учня з поясненнями.
    result.play = sub.play || null;
  } else {
    const assignment = await Assignment.findById(sub.assignment._id).select("mapWork");
    result.mapWork = assignment && await MapWork.findById(assignment.mapWork).lean();
    result.objects = sub.mapObjects || [];
  }
  res.json({ submission: result });
}));

// Перевірка: оцінка, коментар, статус (checked — зараховано, returned — на доопрацювання).
router.patch("/:id", ah(async (req, res) => {
  const data = parse(z.object({
    mark: z.union([z.coerce.number().int().min(1).max(12), z.null()]).optional(),
    comment: z.string().max(3000).optional(),
    status: z.enum(["checked", "returned", "submitted"]).optional()
  }), req.body);
  const sub = await Submission.findById(req.params.id);
  if (!sub) throw notFound("Роботу");
  if (sub.status === "in_progress" && sub.kind !== "map") throw new HttpError(409, "Учень ще виконує завдання");
  if (data.mark !== undefined) sub.mark = data.mark;
  if (data.comment !== undefined) sub.comment = data.comment;
  if (data.status) sub.status = data.status;
  if (sub.status === "checked") {
    sub.checkedAt = new Date();
    sub.checkedBy = req.user._id;
  }
  await sub.save();
  res.json({ submission: row(await populateList(Submission.findById(sub._id)), await schoolNames([String(sub.school)])) });
}));

// Програми учнів виконуються в їхньому браузері. Вчитель може перезапустити тести у своєму
// браузері й зарахувати отримані результати: бали за запитання й за роботу перераховуються.
router.post("/:id/recheck", ah(async (req, res) => {
  const { question, passed } = parse(z.object({ question: z.string(), passed: z.array(z.boolean()).max(50) }), req.body);
  const sub = await Submission.findById(req.params.id);
  if (!sub || sub.kind !== "test") throw notFound("Роботу");
  if (sub.status === "in_progress") throw new HttpError(409, "Учень ще виконує тест");
  const item = sub.items.find((i) => String(i.question) === question);
  const q = item && await Question.findById(question);
  if (!q || q.type !== "program") throw new HttpError(400, "Це не завдання з програмуванням");
  if (passed.length !== q.tests.length) throw new HttpError(400, "Кількість результатів не збігається з кількістю тестів");
  item.passed = passed;
  const result = scoreQuestion(q, item);
  Object.assign(item, { score: result.score, points: result.points, correct: result.correct });
  const score = sub.items.reduce((sum, i) => sum + (i.score || 0), 0);
  const autoMarkBefore = toMark(sub.percent ?? 0);
  sub.score = Math.round(score * 100) / 100;
  sub.percent = sub.maxScore ? Math.round(score / sub.maxScore * 1000) / 10 : 0;
  // Якщо оцінку не змінювали вручну — оновлюємо й її.
  if (sub.mark === null || sub.mark === autoMarkBefore) sub.mark = toMark(sub.percent);
  sub.markModified("items");
  await sub.save();
  res.json({ ok: true, score: sub.score, percent: sub.percent, mark: sub.mark });
}));

// Видалення роботи — учень зможе пройти тест або здати карту заново.
router.delete("/:id", ah(async (req, res) => {
  const sub = await Submission.findByIdAndDelete(req.params.id);
  if (!sub) throw notFound("Роботу");
  await Promise.all(submissionFiles(sub).map(removeUpload));
  await GeoQuizRun.deleteMany({ submission: sub._id });
  if (sub.kind === "play") await forgetPlays({ refs: [sub._id] });
  res.json({ ok: true });
}));

router.get("/meta/students", ah(async (req, res) => {
  const filter = { role: "student" };
  if (req.query.school) filter.school = req.query.school;
  res.json({ students: await User.find(filter).select("name grade classLetter login school").sort({ grade: 1, classLetter: 1, name: 1 }).collation(UK).lean() });
}));

export default router;
