import crypto from "node:crypto";
import { z } from "zod";
import { Snippet, SNIPPET_LANGS, User, School } from "../models/index.js";
import { HttpError } from "../middleware/errors.js";
import { classMatches } from "./visibility.js";
import { GRADES, normalizeLetter } from "../config.js";
import { hasSubject } from "./subjects.js";

// Короткий код без схожих символів (0/O, 1/I/L), щоб його легко було продиктувати.
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const CODE_LENGTH = 4;
export const DEFAULT_DAYS = 30;
export const MAX_TOTAL = 2_000_000;

export const normalizeCode = (value) => String(value || "").trim().toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 12);

export async function newCode() {
  for (let i = 0; i < 50; i += 1) {
    const length = CODE_LENGTH + Math.floor(i / 20); // якщо 4-символьні закінчаться — довші
    const bytes = crypto.randomBytes(length);
    const code = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("");
    if (!(await Snippet.exists({ code }))) return code;
  }
  throw new HttpError(500, "Не вдалося створити код");
}

export const defaultExpiry = (from = Date.now()) => new Date(from + DEFAULT_DAYS * 86400_000);

const fileName = z.string().trim().min(1, "вкажіть назву файлу").max(100)
  .regex(/^[\p{L}\p{N}_.\- ]+$/u, "назва файлу: літери, цифри, . _ -");
const fileSchema = z.object({
  name: fileName,
  lang: z.enum(SNIPPET_LANGS).default("text"),
  content: z.string().max(200000, "файл завеликий (до 200 000 символів)").default("")
});
const stepSchema = z.object({
  title: z.string().trim().max(200).default(""),
  note: z.string().max(5000).default(""),
  files: z.array(fileSchema).min(1, "у кроці має бути хоча б один файл").max(10, "до 10 файлів у кроці")
}).superRefine((s, ctx) => {
  const names = s.files.map((f) => f.name.toLowerCase());
  if (new Set(names).size !== names.length) ctx.addIssue({ code: "custom", path: ["files"], message: "назви файлів у кроці повторюються" });
});

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "некоректний ідентифікатор");

export const snippetSchema = z.object({
  title: z.string().trim().min(1, "вкажіть назву").max(200),
  description: z.string().max(5000).default(""),
  subject: z.string().max(40).default("").refine((v) => !v || hasSubject(v), "невідомий предмет"),
  steps: z.array(stepSchema).min(1).max(30, "до 30 кроків"),
  openSteps: z.coerce.number().int().min(1).optional(),
  access: z.enum(["all", "targets"]).default("all"),
  targets: z.object({
    classes: z.array(z.object({
      school: objectId,
      grade: z.coerce.number().int().refine((g) => GRADES.includes(g), "некоректний клас"),
      letter: z.string().max(10).optional().default("").transform(normalizeLetter)
    })).max(200).default([]),
    students: z.array(objectId).max(1000).default([])
  }).default({ classes: [], students: [] }),
  expiresAt: z.coerce.date().optional(),
  active: z.boolean().default(true)
}).superRefine((v, ctx) => {
  const total = v.steps.reduce((n, s) => n + s.files.reduce((m, f) => m + f.content.length, 0), 0);
  if (total > MAX_TOTAL) ctx.addIssue({ code: "custom", path: ["steps"], message: "забагато коду (разом до 2 млн символів)" });
  if (v.access === "targets" && !v.targets.classes.length && !v.targets.students.length) ctx.addIssue({ code: "custom", path: ["targets"], message: "оберіть класи або учнів" });
});

export async function checkTargets(targets) {
  const students = await User.countDocuments({ _id: { $in: targets.students }, role: "student" });
  if (students !== targets.students.length) throw new HttpError(400, "Серед обраних є неіснуючі учні");
  const schoolIds = [...new Set(targets.classes.map((c) => c.school))];
  if (await School.countDocuments({ _id: { $in: schoolIds } }) !== schoolIds.length) throw new HttpError(400, "Серед обраних є неіснуюча школа");
  // Без дублікатів; якщо обрано всю паралель, окремі букви цієї паралелі зайві.
  const seen = new Set();
  targets.classes = targets.classes.filter((c) => {
    const key = `${c.school}:${c.grade}:${c.letter}`;
    if (seen.has(key) || (c.letter && targets.classes.some((o) => `${o.school}:${o.grade}:${o.letter}` === `${c.school}:${c.grade}:`))) return false;
    seen.add(key);
    return true;
  });
  targets.students = [...new Set(targets.students)];
  return targets;
}

// Чи може користувач відкрити код. Повертає null або текст причини з кодом HTTP.
export function denyReason(snippet, user, now = new Date()) {
  if (user.role === "admin") return null;
  if (!snippet.active) return [403, "Учитель закрив доступ до цього коду."];
  if (snippet.expiresAt < now) return [410, "Термін дії цього коду минув. Попросіть учителя продовжити його."];
  if (snippet.access === "targets") {
    const ok = snippet.targets.classes.some((c) => classMatches(c, user)) || snippet.targets.students.some((id) => String(id) === String(user._id));
    if (!ok) return [403, "Цей код призначено іншому класу."];
  }
  return null;
}

// Умова MongoDB: коди, адресовані учневі (для списку «Код для уроку»).
export function snippetFilterFor(student, now = new Date()) {
  return {
    active: true,
    expiresAt: { $gt: now },
    access: "targets",
    $or: [
      { "targets.classes": { $elemMatch: { school: student.school, grade: student.grade, letter: { $in: ["", student.classLetter || ""] } } } },
      { "targets.students": student._id }
    ]
  };
}

// Подання для учня: лише відкриті кроки. Учитель бачить усі (закриті позначено).
export function snippetView(snippet, user) {
  const teacher = user.role === "admin";
  const open = Math.min(snippet.openSteps, snippet.steps.length);
  const steps = (teacher ? snippet.steps : snippet.steps.slice(0, open)).map((s, i) => ({
    title: s.title, note: s.note, open: i < open,
    files: s.files.map((f) => ({ name: f.name, lang: f.lang, content: f.content }))
  }));
  return {
    id: snippet._id,
    code: snippet.code,
    title: snippet.title,
    description: snippet.description,
    subject: snippet.subject,
    totalSteps: snippet.steps.length,
    openSteps: open,
    expiresAt: snippet.expiresAt,
    teacher,
    steps
  };
}
