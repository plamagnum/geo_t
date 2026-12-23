import { Router } from "express";
import { z } from "zod";
import { Subject, Topic, Question, Test, Assignment, Submission, ResetSubmission } from "../../models/index.js";
import { ah, parse, notFound, HttpError } from "../../middleware/errors.js";
import { SUBJECT_FEATURES } from "../../config.js";
import { refreshSubjects, keyFromTitle, subjects } from "../../services/subjects.js";
import { escapeRegex } from "./common.js";

const router = Router();
const schema = z.object({
  title: z.string().trim().min(1, "назва обов'язкова").max(60),
  short: z.string().trim().max(12).optional().default(""),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, "колір у форматі #rrggbb").optional().default("#475569"),
  features: z.array(z.enum(SUBJECT_FEATURES)).optional().default([]).transform((f) => [...new Set(f)]),
  order: z.coerce.number().int().min(0).max(1000).optional().default(100)
});

const MODELS = { topics: Topic, questions: Question, tests: Test, assignments: Assignment, submissions: Submission };
async function usage(key) {
  const counts = await Promise.all(Object.values(MODELS).map((M) => M.countDocuments({ subject: key })));
  const result = Object.fromEntries(Object.keys(MODELS).map((name, i) => [name, counts[i]]));
  result.submissions += await ResetSubmission.countDocuments({ subject: key });
  return result;
}

async function assertUniqueTitle(title, exceptId) {
  const same = await Subject.findOne({ title: new RegExp(`^${escapeRegex(title)}$`, "i"), _id: { $ne: exceptId } });
  if (same) throw new HttpError(409, `Предмет «${same.title}» уже існує`);
}

router.get("/", ah(async (req, res) => {
  const list = await refreshSubjects();
  const withUsage = await Promise.all(list.map(async (s) => ({ ...s, usage: await usage(s.key) })));
  res.json({ subjects: withUsage, features: SUBJECT_FEATURES });
}));

router.post("/", ah(async (req, res) => {
  const data = parse(schema, req.body);
  await assertUniqueTitle(data.title);
  const subject = await Subject.create({ ...data, key: keyFromTitle(data.title) });
  await refreshSubjects();
  res.status(201).json({ subject });
}));

// Ключ не змінюється: на нього посилаються теми, запитання, тести й результати.
router.put("/:id", ah(async (req, res) => {
  const data = parse(schema, req.body);
  await assertUniqueTitle(data.title, req.params.id);
  const subject = await Subject.findByIdAndUpdate(req.params.id, data, { returnDocument: "after", runValidators: true });
  if (!subject) throw notFound("Предмет");
  await refreshSubjects();
  res.json({ subject });
}));

router.delete("/:id", ah(async (req, res) => {
  const subject = await Subject.findById(req.params.id);
  if (!subject) throw notFound("Предмет");
  if (subjects().length <= 1) throw new HttpError(409, "Не можна видалити останній предмет");
  const used = await usage(subject.key);
  if (Object.values(used).some(Boolean)) {
    throw new HttpError(409, `Предмет «${subject.title}» використовується (тем: ${used.topics}, запитань: ${used.questions}, тестів: ${used.tests}, завдань: ${used.assignments}, результатів: ${used.submissions}). Спершу перенесіть або видаліть ці матеріали.`);
  }
  await subject.deleteOne();
  await refreshSubjects();
  res.json({ ok: true });
}));

export default router;
