import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { User, Submission } from "../../models/index.js";
import { ah, parse, notFound, HttpError } from "../../middleware/errors.js";
import { removeUpload } from "../../services/uploads.js";
import { grade, escapeRegex } from "./common.js";

const router = Router();

router.get("/", ah(async (req, res) => {
  const filter = { role: "student" };
  if (req.query.grade) filter.grade = Number(req.query.grade);
  if (req.query.q) {
    const re = { $regex: escapeRegex(String(req.query.q).slice(0, 60)), $options: "i" };
    filter.$or = [{ name: re }, { login: re }];
  }
  const users = await User.find(filter).sort({ grade: 1, name: 1 });
  const stats = await Submission.aggregate([
    { $match: { student: { $in: users.map((u) => u._id) }, status: { $ne: "in_progress" } } },
    { $group: { _id: "$student", count: { $sum: 1 }, avg: { $avg: "$mark" } } }
  ]);
  const byId = new Map(stats.map((s) => [String(s._id), s]));
  res.json({
    students: users.map((u) => {
      const s = byId.get(String(u._id));
      return { ...u.toPublic(), submissions: s?.count || 0, average: s?.avg ? Math.round(s.avg * 10) / 10 : null };
    })
  });
}));

router.put("/:id", ah(async (req, res) => {
  const data = parse(z.object({
    name: z.string().trim().min(3).max(120).optional(),
    grade: grade.refine((g) => g !== null, "оберіть клас").optional(),
    active: z.boolean().optional()
  }), req.body);
  const user = await User.findOneAndUpdate({ _id: req.params.id, role: "student" }, { $set: data }, { returnDocument: "after", runValidators: true });
  if (!user) throw notFound("Учня");
  res.json({ student: user.toPublic() });
}));

// Масове переведення в наступний клас (наприклад, на початку навчального року).
router.post("/promote", ah(async (req, res) => {
  const { from, to } = parse(z.object({ from: z.coerce.number().int(), to: z.coerce.number().int() }), req.body);
  if (![6, 7, 8, 9].includes(from) || ![6, 7, 8, 9].includes(to)) throw new HttpError(400, "Класи 6–9");
  const result = await User.updateMany({ role: "student", grade: from }, { $set: { grade: to } });
  res.json({ updated: result.modifiedCount });
}));

router.post("/:id/password", ah(async (req, res) => {
  const { password } = parse(z.object({ password: z.string().min(6, "пароль — щонайменше 6 символів").max(100) }), req.body);
  const user = await User.findOne({ _id: req.params.id, role: "student" });
  if (!user) throw notFound("Учня");
  user.passwordHash = await bcrypt.hash(password, 10);
  await user.save();
  res.json({ ok: true });
}));

router.delete("/:id", ah(async (req, res) => {
  const user = await User.findOneAndDelete({ _id: req.params.id, role: "student" });
  if (!user) throw notFound("Учня");
  const subs = await Submission.find({ student: user._id }).select("mapImage");
  await Promise.all(subs.map((s) => removeUpload(s.mapImage)));
  await Submission.deleteMany({ student: user._id });
  res.json({ ok: true });
}));

export default router;
