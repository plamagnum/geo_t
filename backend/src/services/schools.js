import crypto from "node:crypto";
import { School } from "../models/index.js";

// Без літер і цифр, які легко сплутати (O/0, I/1).
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function randomCode(length = 6) {
  const bytes = crypto.randomBytes(length);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

export async function uniqueCode() {
  for (;;) {
    const code = randomCode();
    if (!(await School.exists({ code }))) return code;
  }
}

export const normalizeCode = (code) => String(code || "").trim().toUpperCase().replace(/\s+/g, "");

// Назви шкіл для відповіді клієнту.
export async function schoolNames(ids) {
  const schools = await School.find({ _id: { $in: ids.filter(Boolean) } }).select("name").lean();
  return new Map(schools.map((s) => [String(s._id), s.name]));
}

export async function publicUser(user) {
  if (!user) return null;
  const data = user.toPublic();
  if (user.school) data.schoolName = (await School.findById(user.school).select("name").lean())?.name || "";
  return data;
}
