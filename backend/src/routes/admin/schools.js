import { Router } from "express";
import { z } from "zod";
import { School, User, Assignment } from "../../models/index.js";
import { ah, parse, notFound, HttpError } from "../../middleware/errors.js";
import { uniqueCode, normalizeCode } from "../../services/schools.js";

const router = Router();
const schema = z.object({
  name: z.string().trim().min(2, "вкажіть назву школи").max(200),
  code: z.string().optional().transform((v) => normalizeCode(v)).refine((v) => !v || /^[A-Z0-9-]{4,20}$/.test(v), "код: 4–20 латинських літер або цифр"),
  registrationOpen: z.boolean().optional().default(true)
});

// Школи з переліком класів (паралель + буква) і кількістю учнів.
router.get("/", ah(async (req, res) => {
  const [schools, classes] = await Promise.all([
    School.find().sort({ name: 1 }).lean(),
    User.aggregate([
      { $match: { role: "student", active: true } },
      { $group: { _id: { school: "$school", grade: "$grade", letter: "$classLetter" }, n: { $sum: 1 } } },
      { $sort: { "_id.grade": 1, "_id.letter": 1 } }
    ])
  ]);
  res.json({
    schools: schools.map((s) => {
      const own = classes.filter((c) => String(c._id.school) === String(s._id));
      return { ...s, students: own.reduce((sum, c) => sum + c.n, 0), classes: own.map((c) => ({ grade: c._id.grade, letter: c._id.letter || "", students: c.n })) };
    })
  });
}));

async function checkCode(code, exceptId) {
  if (await School.exists({ code, ...(exceptId ? { _id: { $ne: exceptId } } : {}) })) throw new HttpError(409, "Такий код уже має інша школа");
}

router.post("/", ah(async (req, res) => {
  const data = parse(schema, req.body);
  data.code = data.code || await uniqueCode();
  await checkCode(data.code);
  res.status(201).json({ school: await School.create(data) });
}));

router.put("/:id", ah(async (req, res) => {
  const data = parse(schema, req.body);
  const school = await School.findById(req.params.id);
  if (!school) throw notFound("Школу");
  if (data.code) await checkCode(data.code, school._id);
  else delete data.code;
  school.set(data);
  await school.save();
  res.json({ school });
}));

// Новий випадковий код (наприклад, якщо старий потрапив до сторонніх).
router.post("/:id/code", ah(async (req, res) => {
  const school = await School.findByIdAndUpdate(req.params.id, { $set: { code: await uniqueCode() } }, { returnDocument: "after" });
  if (!school) throw notFound("Школу");
  res.json({ school });
}));

router.delete("/:id", ah(async (req, res) => {
  const [students, assignments] = await Promise.all([
    User.countDocuments({ school: req.params.id }),
    Assignment.countDocuments({ "targets.classes.school": req.params.id })
  ]);
  if (students || assignments) throw new HttpError(409, `У школі є учні (${students}) або видані завдання (${assignments}). Спершу перенесіть або видаліть їх.`);
  if (await School.countDocuments() <= 1) throw new HttpError(409, "Має лишитися хоча б одна школа");
  const school = await School.findByIdAndDelete(req.params.id);
  if (!school) throw notFound("Школу");
  res.json({ ok: true });
}));

export default router;
