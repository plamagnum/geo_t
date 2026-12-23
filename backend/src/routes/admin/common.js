import { z } from "zod";
import mongoose from "mongoose";
import { GRADES } from "../../config.js";
import { hasSubject, defaultSubjectKey } from "../../services/subjects.js";

export const objectId = z.string().refine((v) => mongoose.isValidObjectId(v), "некоректний ідентифікатор");
export const optionalId = z.union([objectId, z.literal(""), z.null()]).optional().transform((v) => v || null);
export const grade = z.union([z.coerce.number().int().refine((g) => GRADES.includes(g), `клас має бути від ${GRADES[0]} до ${GRADES.at(-1)}`), z.literal(""), z.null()])
  .optional().transform((v) => (v === "" || v === undefined ? null : v));
// Ключ предмета (предмети — у базі, розділ «Предмети»). Не вказано — перший предмет.
export const subject = z.union([z.string(), z.literal(""), z.null()]).optional()
  .transform((v) => v || defaultSubjectKey())
  .refine(hasSubject, "невідомий предмет");
// Значення фільтра «предмет» із запиту (порожньо — усі).
export const subjectFilter = (value) => (hasSubject(value) ? value : undefined);
// Порядок літер для сортування в базі: без цього «І», «Є», «Ґ» опиняються перед «А».
export const UK = { locale: "uk" };
export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function pageParams(query, maxLimit = 200) {
  const limit = Math.min(maxLimit, Math.max(1, Number(query.limit) || 50));
  const page = Math.max(1, Number(query.page) || 1);
  return { limit, page, skip: (page - 1) * limit };
}
