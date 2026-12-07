import { z } from "zod";
import { HttpError } from "../middleware/errors.js";
import { GRADES } from "../config.js";

// Варіант відповіді: рядок або об'єкт.
const optionInput = z.union([
  z.string(),
  z.object({
    text: z.string().optional().default(""),
    image: z.string().optional().default(""),
    correct: z.boolean().optional().default(false)
  })
]);

const gradeInput = z.coerce.number().int().refine((g) => GRADES.includes(g), `клас має бути від ${GRADES[0]} до ${GRADES.at(-1)}`).nullable().optional();

export const questionInput = z.object({
  text: z.string().trim().min(1, "текст запитання обов'язковий").max(5000),
  type: z.enum(["single", "multiple"]).optional(),
  image: z.string().max(1000).optional().default(""),
  options: z.array(optionInput).min(2, "потрібно щонайменше 2 варіанти").max(12),
  // Альтернатива позначці correct: індекс(и) правильних варіантів, з нуля.
  answer: z.union([z.number().int(), z.array(z.number().int())]).optional(),
  answers: z.array(z.number().int()).optional(),
  explanation: z.string().max(5000).optional().default(""),
  points: z.coerce.number().min(0.5).max(10).optional().default(1),
  topic: z.string().max(200).optional(),
  grade: gradeInput
});

export const importFile = z.union([
  z.array(questionInput),
  z.object({
    topic: z.string().max(200).optional(),
    grade: gradeInput,
    questions: z.array(questionInput).min(1)
  })
]);

// Приводить запитання до формату моделі; кидає помилку з номером запитання.
export function normalizeQuestion(raw, index = 0) {
  const where = `Запитання ${index + 1}`;
  const q = questionInput.safeParse(raw);
  if (!q.success) {
    const issue = q.error.issues[0];
    throw new HttpError(400, `${where}: ${issue.path.join(".") || "дані"} — ${issue.message}`);
  }
  const data = q.data;
  const options = data.options.map((o) => (typeof o === "string" ? { text: o, image: "", correct: false } : { ...o }));
  const marked = [].concat(data.answers ?? (data.answer !== undefined ? data.answer : []));
  marked.forEach((i) => {
    if (!options[i]) throw new HttpError(400, `${where}: немає варіанта з індексом ${i}`);
    options[i].correct = true;
  });
  options.forEach((o, i) => {
    if (!o.text.trim() && !o.image) throw new HttpError(400, `${where}: варіант ${i + 1} порожній`);
  });
  const correctCount = options.filter((o) => o.correct).length;
  if (!correctCount) throw new HttpError(400, `${where}: не позначено правильної відповіді`);
  const type = data.type || (correctCount > 1 ? "multiple" : "single");
  if (type === "single" && correctCount !== 1) throw new HttpError(400, `${where}: для типу single має бути рівно 1 правильна відповідь`);
  return {
    text: data.text,
    type,
    image: data.image || "",
    options,
    explanation: data.explanation || "",
    points: data.points ?? 1,
    topicTitle: data.topic,
    grade: data.grade ?? null
  };
}

// Розбирає файл імпорту; повертає { defaults, questions }.
export function parseImport(payload) {
  const parsed = importFile.safeParse(payload);
  const list = Array.isArray(payload) ? payload : payload?.questions;
  if (!parsed.success) {
    // Спершу шукаємо помилку в конкретному запитанні — так повідомлення зрозуміліше.
    if (Array.isArray(list)) list.forEach((raw, i) => normalizeQuestion(raw, i));
    const issue = parsed.error.issues[0];
    throw new HttpError(400, `Файл: ${issue.path.join(".") || "структура"} — ${issue.message}`);
  }
  const defaults = Array.isArray(parsed.data) ? {} : { topic: parsed.data.topic, grade: parsed.data.grade ?? null };
  return { defaults, questions: list.map((raw, i) => normalizeQuestion(raw, i)) };
}
