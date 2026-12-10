import { Router } from "express";
import { z } from "zod";
import { MapWork, Assignment } from "../../models/index.js";
import { ah, parse, notFound, HttpError } from "../../middleware/errors.js";
import { MAP_KEYS, MAP_PALETTES } from "../../config.js";
import { grade, optionalId } from "./common.js";

const router = Router();
const schema = z.object({
  title: z.string().trim().min(1, "назва обов'язкова").max(200),
  topic: optionalId,
  grade,
  baseMap: z.enum(MAP_KEYS, { message: "оберіть основу карти" }),
  palette: z.enum(MAP_PALETTES).optional().default("default"),
  instructions: z.string().max(3000).optional().default(""),
  tasks: z.array(z.string().trim().min(1).max(500)).max(50).default([]),
  maxScore: z.coerce.number().int().min(1).max(100).default(12)
});

router.get("/", ah(async (req, res) => {
  const filter = {};
  if (req.query.grade) filter.grade = Number(req.query.grade);
  res.json({ mapWorks: await MapWork.find(filter).populate("topic", "title").sort({ createdAt: -1 }).lean() });
}));

router.get("/:id", ah(async (req, res) => {
  const mapWork = await MapWork.findById(req.params.id).lean();
  if (!mapWork) throw notFound("Контурну карту");
  res.json({ mapWork });
}));

router.post("/", ah(async (req, res) => {
  res.status(201).json({ mapWork: await MapWork.create(parse(schema, req.body)) });
}));

router.put("/:id", ah(async (req, res) => {
  const mapWork = await MapWork.findByIdAndUpdate(req.params.id, parse(schema, req.body), { returnDocument: "after", runValidators: true });
  if (!mapWork) throw notFound("Контурну карту");
  res.json({ mapWork });
}));

router.delete("/:id", ah(async (req, res) => {
  if (await Assignment.exists({ mapWork: req.params.id })) throw new HttpError(409, "Карту вже видано учням. Спершу видаліть завдання з нею.");
  const mapWork = await MapWork.findByIdAndDelete(req.params.id);
  if (!mapWork) throw notFound("Контурну карту");
  res.json({ ok: true });
}));

export default router;
