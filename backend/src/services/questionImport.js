import { z } from "zod";
import { HttpError } from "../middleware/errors.js";
import { GRADES } from "../config.js";
import { QUESTION_TYPES } from "./questionTypes.js";
import { REQUIREMENTS } from "./scratch.js";

// Варіант відповіді: рядок або об'єкт.
const optionInput = z.union([
  z.string(),
  z.object({
    text: z.string().optional().default(""),
    image: z.string().optional().default(""),
    correct: z.boolean().optional().default(false),
    match: z.string().max(500).optional().default("")
  })
]);

const gradeInput = z.coerce.number().int().refine((g) => GRADES.includes(g), `клас має бути від ${GRADES[0]} до ${GRADES.at(-1)}`).nullable().optional();
const indexOrText = z.union([z.number().int(), z.string()]);

export const questionInput = z.object({
  text: z.string().trim().min(1, "текст запитання обов'язковий").max(5000),
  type: z.enum(QUESTION_TYPES).optional(),
  image: z.string().max(1000).optional().default(""),
  code: z.string().max(10000).optional().default(""),
  mono: z.boolean().optional(),
  options: z.array(optionInput).max(20).optional().default([]),
  // Індекс(и) правильних варіантів (з нуля) або, для типу text, правильна відповідь рядком.
  answer: z.union([indexOrText, z.array(indexOrText)]).optional(),
  answers: z.array(indexOrText).optional(),
  accepted: z.array(z.string()).optional(),
  caseSensitive: z.boolean().optional().default(false),
  // Тип match: пари [ліва, права] і зайві праві частини.
  pairs: z.array(z.tuple([z.string(), z.string()])).max(20).optional(),
  extra: z.array(z.string()).max(10).optional(),
  // Тип program: початковий код, еталонний розв'язок, тести (вхід → очікуваний вивід).
  starter: z.string().max(20000).optional().default(""),
  solution: z.string().max(20000).optional().default(""),
  tests: z.array(z.object({
    input: z.string().max(10000).optional().default(""),
    output: z.string().max(10000),
    hidden: z.boolean().optional().default(false)
  })).max(30).optional(),
  // Тип scratch: вимоги — назви перевірок ("loop") або { check, min, value }; файл-заготовка.
  requirements: z.array(z.union([
    z.string(),
    z.object({ check: z.string(), min: z.coerce.number().int().min(1).max(1000).nullable().optional(), value: z.string().max(100).optional() })
  ])).max(30).optional(),
  starterFile: z.string().max(500).optional().default(""),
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

const toOption = (o) => (typeof o === "string" ? { text: o, image: "", correct: false, match: "" } : { text: o.text || "", image: o.image || "", correct: Boolean(o.correct), match: o.match || "" });

// Приводить запитання до формату моделі; кидає помилку з номером запитання.
export function normalizeQuestion(raw, index = 0) {
  const where = `Запитання ${index + 1}`;
  const fail = (message) => { throw new HttpError(400, `${where}: ${message}`); };
  const q = questionInput.safeParse(raw);
  if (!q.success) {
    const issue = q.error.issues[0];
    fail(`${issue.path.join(".") || "дані"} — ${issue.message}`);
  }
  const data = q.data;
  const marked = [].concat(data.answers ?? (data.answer !== undefined ? data.answer : []));
  let options = data.options.map(toOption);
  if (data.pairs?.length) {
    options = [...data.pairs.map(([text, match]) => ({ text, image: "", correct: false, match })), ...(data.extra || []).map((match) => ({ text: "", image: "", correct: false, match }))];
  }
  const type = data.type
    || (data.tests?.length ? "program" : null)
    || (data.requirements?.length ? "scratch" : null)
    || (data.pairs?.length || options.some((o) => o.match) ? "match"
      : (data.accepted?.length || (marked.length && marked.every((m) => typeof m === "string")) || (!options.length && marked.length)) ? "text"
        : null);
  const base = {
    text: data.text,
    image: data.image || "",
    code: data.code || "",
    mono: Boolean(data.mono),
    explanation: data.explanation || "",
    points: data.points ?? 1,
    topicTitle: data.topic,
    grade: data.grade ?? null,
    options: [],
    accepted: [],
    caseSensitive: false,
    starter: "",
    solution: "",
    tests: [],
    starterFile: "",
    requirements: []
  };

  if (type === "scratch") {
    const requirements = (data.requirements || []).map((r, i) => {
      const req = typeof r === "string" ? { check: r } : r;
      if (!REQUIREMENTS[req.check]) fail(`невідома вимога «${req.check}» (${i + 1}). Можливі: ${Object.keys(REQUIREMENTS).join(", ")}`);
      if (req.check === "opcode" && !req.value) fail(`для вимоги opcode вкажіть value — код блока (${i + 1})`);
      return { check: req.check, min: req.min ?? null, value: req.check === "opcode" ? req.value : "" };
    });
    if (data.starterFile && !/^\/uploads\/scratch\/[\w.-]+\.sb3$/.test(data.starterFile)) fail("starterFile — це має бути файл, завантажений на цей сайт");
    return { ...base, type, mono: false, requirements, starterFile: data.starterFile || "" };
  }

  if (type === "program") {
    const tests = data.tests || [];
    if (!tests.length) fail("додайте хоча б один тест (tests: [{ input, output }])");
    return { ...base, type, mono: false, starter: data.starter, solution: data.solution, tests };
  }

  if (type === "text") {
    const accepted = [...new Set([...(data.accepted || []), ...marked].map((a) => String(a).trim()).filter(Boolean))];
    if (!accepted.length) fail("вкажіть правильну відповідь (accepted або answer)");
    return { ...base, type, accepted: accepted.slice(0, 20), caseSensitive: data.caseSensitive };
  }

  if (type === "order") {
    if (options.length < 2) fail("для впорядкування потрібно щонайменше 2 елементи");
    options.forEach((o, i) => { if (!o.text.trim() && !o.image) fail(`елемент ${i + 1} порожній`); });
    return { ...base, type, options: options.map((o) => ({ ...o, correct: false, match: "" })) };
  }

  if (type === "match") {
    const lefts = options.filter((o) => o.text.trim() || o.image);
    if (lefts.length < 2) fail("для відповідності потрібно щонайменше 2 пари");
    options.forEach((o, i) => { if (!o.match.trim()) fail(`у парі ${i + 1} не вказано відповідність (match)`); });
    return { ...base, type, options: options.map((o) => ({ ...o, correct: false })) };
  }

  // single / multiple
  if (options.length < 2) fail("потрібно щонайменше 2 варіанти");
  marked.forEach((i) => {
    if (typeof i !== "number" || !options[i]) fail(`немає варіанта з індексом ${i}`);
    options[i].correct = true;
  });
  options.forEach((o, i) => { if (!o.text.trim() && !o.image) fail(`варіант ${i + 1} порожній`); });
  const correctCount = options.filter((o) => o.correct).length;
  if (!correctCount) fail("не позначено правильної відповіді");
  const choiceType = type || (correctCount > 1 ? "multiple" : "single");
  if (choiceType === "single" && correctCount !== 1) fail("для типу single має бути рівно 1 правильна відповідь");
  return { ...base, type: choiceType, options: options.map((o) => ({ ...o, match: "" })) };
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
