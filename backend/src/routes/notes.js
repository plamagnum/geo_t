import { Router } from "express";
import { z } from "zod";
import { Note } from "../models/index.js";
import { ah, parse, HttpError, notFound } from "../middleware/errors.js";
import { hasSubject } from "../services/subjects.js";

// Нотатки учня (CRUD). Монтуються в /api/student/notes,
// тож доступ уже обмежено роллю «student»; кожен запит — лише до своїх записів.
const router = Router();

export const MAX_NOTES = 500;

const noteBody = z.object({
  title: z.string().trim().min(1, "Введіть заголовок нотатки").max(200),
  content: z.string().max(20000).default(""),
  subject: z.string().max(40).default("").refine((s) => !s || hasSubject(s), "Невідомий предмет"),
  pinned: z.boolean().default(false)
});

const view = (n) => ({
  id: n._id,
  title: n.title,
  content: n.content,
  subject: n.subject,
  pinned: n.pinned,
  createdAt: n.createdAt,
  updatedAt: n.updatedAt
});

async function ownNote(req) {
  const note = await Note.findOne({ _id: req.params.id, student: req.user._id });
  if (!note) throw notFound("Нотатку");
  return note;
}

router.get("/", ah(async (req, res) => {
  const notes = await Note.find({ student: req.user._id }).sort({ pinned: -1, updatedAt: -1 });
  res.json({ notes: notes.map(view) });
}));

router.post("/", ah(async (req, res) => {
  const data = parse(noteBody, req.body);
  if (await Note.countDocuments({ student: req.user._id }) >= MAX_NOTES) {
    throw new HttpError(409, `Забагато нотаток (макс. ${MAX_NOTES}). Видаліть непотрібні.`);
  }
  const note = await Note.create({ ...data, student: req.user._id });
  res.status(201).json(view(note));
}));

router.put("/:id", ah(async (req, res) => {
  const note = await ownNote(req);
  Object.assign(note, parse(noteBody, req.body));
  await note.save();
  res.json(view(note));
}));

router.delete("/:id", ah(async (req, res) => {
  const note = await ownNote(req);
  await note.deleteOne();
  res.json({ ok: true });
}));

export default router;
