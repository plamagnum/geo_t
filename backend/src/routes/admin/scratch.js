// Scratch для вчителя: перелік можливих вимог, завантаження заготовки, перевірка проєкту-прикладу.
import { Router } from "express";
import { z } from "zod";
import { ah, parse, HttpError } from "../../middleware/errors.js";
import { memoryUpload, saveBuffer } from "../../services/uploads.js";
import { REQUIREMENTS, readProject, analyzeProject, checkRequirements, MAX_SB3_BYTES } from "../../services/scratch.js";

const router = Router();

router.get("/requirements", (req, res) => {
  res.json({
    requirements: Object.entries(REQUIREMENTS).map(([key, def]) => ({
      key, label: def.label, kind: def.custom ? "custom" : def.total ? "count" : "usage", min: def.min ?? 1
    }))
  });
});

// Файл-заготовка для учнів.
router.post("/upload", memoryUpload(MAX_SB3_BYTES), ah(async (req, res) => {
  if (!req.file) throw new HttpError(400, "Файл не отримано");
  const summary = analyzeProject(readProject(req.file.buffer));
  res.status(201).json({ url: await saveBuffer(req.file.buffer, "scratch", ".sb3"), summary });
}));

export const requirementInput = z.object({
  check: z.enum(Object.keys(REQUIREMENTS)),
  min: z.coerce.number().int().min(1).max(1000).nullable().optional(),
  value: z.string().max(100).optional().default("")
});

// Перевірити вимоги на проєкті-прикладі (файл не зберігається).
router.post("/analyze", memoryUpload(MAX_SB3_BYTES), ah(async (req, res) => {
  if (!req.file) throw new HttpError(400, "Файл не отримано");
  let raw;
  try { raw = JSON.parse(req.body.requirements || "[]"); } catch { throw new HttpError(400, "Некоректні вимоги"); }
  const requirements = parse(z.array(requirementInput).max(30), raw);
  const summary = analyzeProject(readProject(req.file.buffer));
  res.json({ summary, checks: checkRequirements(summary, requirements) });
}));

export default router;
