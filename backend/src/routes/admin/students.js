import { Router } from "express";
import { z } from "zod";
import { forgetPlays } from "../../services/play.js";
import { User, Submission, ResetSubmission, School, Note, ArenaAnswer, Activity, Snippet, GeoQuizRun } from "../../models/index.js";
import { GRADES, normalizeLetter } from "../../config.js";
import { ah, parse, notFound, HttpError } from "../../middleware/errors.js";
import { removeUpload, submissionFiles } from "../../services/uploads.js";
import { grade, escapeRegex, objectId, UK } from "./common.js";
import { schoolNames } from "../../services/schools.js";
import { setUserPassword, decryptPassword } from "../../services/passwords.js";
import { finalsFor, averageOfFinals } from "../../services/finalMarks.js";
import { vaultConfigured } from "../../services/vault.js";

const router = Router();

router.get("/", ah(async (req, res) => {
  const filter = { role: "student" };
  if (req.query.school) filter.school = req.query.school;
  if (req.query.grade) filter.grade = Number(req.query.grade);
  if (req.query.letter !== undefined && req.query.letter !== "") filter.classLetter = normalizeLetter(req.query.letter);
  if (req.query.q) {
    const re = { $regex: escapeRegex(String(req.query.q).slice(0, 60)), $options: "i" };
    filter.$or = [{ name: re }, { login: re }];
  }
  const users = await User.find(filter).sort({ grade: 1, classLetter: 1, name: 1 }).collation(UK);
  const names = await schoolNames([...new Set(users.map((u) => String(u.school)))]);
  // Середня — з підсумкових оцінок за завдання (з кількох спроб рахується одна).
  const subs = await Submission.find({ student: { $in: users.map((u) => u._id) }, status: { $ne: "in_progress" } })
    .select("student assignment attempt status mark").lean();
  const groups = await finalsFor(subs);
  const byId = new Map();
  for (const g of groups.values()) {
    if (!byId.has(g.student)) byId.set(g.student, { count: 0, groups: [] });
    const s = byId.get(g.student);
    s.count += g.subs.length;
    s.groups.push(g);
  }
  for (const s of byId.values()) s.avg = averageOfFinals(s.groups);
  res.json({
    students: users.map((u) => {
      const s = byId.get(String(u._id));
      return { ...u.toPublic(), schoolName: names.get(String(u.school)) || "", submissions: s?.count || 0, average: s?.avg ?? null };
    })
  });
}));

router.put("/:id", ah(async (req, res) => {
  const data = parse(z.object({
    name: z.string().trim().min(3).max(120).optional(),
    school: objectId.optional(),
    grade: grade.refine((g) => g !== null, "оберіть клас").optional(),
    classLetter: z.string().max(10).transform(normalizeLetter).optional(),
    active: z.boolean().optional()
  }), req.body);
  if (data.school && !(await School.exists({ _id: data.school }))) throw notFound("Школу");
  const user = await User.findOneAndUpdate({ _id: req.params.id, role: "student" }, { $set: data }, { returnDocument: "after", runValidators: true });
  if (!user) throw notFound("Учня");
  res.json({ student: user.toPublic() });
}));

// Переведення в наступний клас на початку навчального року — для однієї школи.
// Учні випускного класу вимикаються (облікові записи й результати лишаються).
router.post("/promote", ah(async (req, res) => {
  const { school } = parse(z.object({ school: objectId }), req.body);
  if (!(await School.exists({ _id: school }))) throw notFound("Школу");
  const last = GRADES.at(-1);
  const graduated = await User.updateMany({ role: "student", school, grade: last, active: true }, { $set: { active: false } });
  let promoted = 0;
  for (const g of [...GRADES].reverse().slice(1)) {
    const r = await User.updateMany({ role: "student", school, grade: g, active: true }, { $set: { grade: g + 1 } });
    promoted += r.modifiedCount;
  }
  res.json({ promoted, graduated: graduated.modifiedCount });
}));

router.post("/:id/password", ah(async (req, res) => {
  const { password } = parse(z.object({ password: z.string().min(6, "пароль — щонайменше 6 символів").max(100) }), req.body);
  const user = await User.findOne({ _id: req.params.id, role: "student" });
  if (!user) throw notFound("Учня");
  await setUserPassword(user, password);
  await user.save();
  res.json({ ok: true });
}));

// Перегляд пароля учня (null — пароль задано до появи цієї можливості і учень ще не входив відтоді).
// Якщо створено сейф, пароль тут не віддається: його відкриває POST /api/admin/vault/unlock з майстер-фразою.
router.get("/:id/password", ah(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, role: "student" }).select("+passwordEnc +passwordSealed");
  if (!user) throw notFound("Учня");
  res.set("Cache-Control", "no-store");
  if (await vaultConfigured()) return res.json({ vault: true, password: null, stored: Boolean(user.passwordSealed) });
  res.json({ vault: false, password: decryptPassword(user.passwordEnc) });
}));

router.delete("/:id", ah(async (req, res) => {
  const user = await User.findOneAndDelete({ _id: req.params.id, role: "student" });
  if (!user) throw notFound("Учня");
  const mine = { student: user._id };
  const subs = (await Promise.all([Submission, ResetSubmission].map((M) => M.find(mine).select("mapImage items.text")))).flat();
  await Promise.all(subs.flatMap(submissionFiles).map(removeUpload));
  await Submission.deleteMany(mine);
  await ResetSubmission.deleteMany(mine);
  await Note.deleteMany({ student: user._id });
  await ArenaAnswer.deleteMany({ student: user._id });
  await Activity.deleteMany({ user: user._id });
  await GeoQuizRun.deleteMany({ user: user._id });
  await forgetPlays({ user: user._id });
  await Snippet.updateMany({ "targets.students": user._id }, { $pull: { "targets.students": user._id } });
  res.json({ ok: true });
}));

export default router;
