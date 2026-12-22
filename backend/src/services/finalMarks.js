// Підсумкова оцінка за завдання з кількома спробами: середня, найкраща або остання.
// Кожна спроба й далі зберігається окремою роботою; підсумок рахується з тих, що вже оцінені.
import { Assignment } from "../models/index.js";

export const FINAL_MARK_MODES = ["average", "best", "last"];
export const FINAL_MARK_LABELS = { average: "середня", best: "найкраща", last: "остання" };

// Спосіб підрахунку для завдання (assignment з populate("test") або з полем test.settings).
export function modeOf(assignment) {
  if (!assignment) return "average";
  if (assignment.kind === "test") return assignment.test?.settings?.finalMark || "average";
  if (assignment.kind === "geoquiz") return assignment.geoquiz?.finalMark || "average";
  if (assignment.kind === "play") return assignment.play?.finalMark || "best";
  return "last";
}

/**
 * subs — роботи одного учня за одне завдання.
 * Повертає null, якщо ще немає жодної оцінки, інакше
 * { mark — ціла оцінка для журналу, exact — з однією цифрою після коми, count — оцінених спроб,
 *   attempts — усіх спроб, pending — є здані, але ще не оцінені, mode }.
 */
export function finalMark(subs, mode = "average") {
  const sorted = [...subs].sort((a, b) => a.attempt - b.attempt);
  const marked = sorted.filter((s) => s.mark !== null && s.mark !== undefined);
  if (!marked.length) return null;
  const marks = marked.map((s) => s.mark);
  let exact;
  if (mode === "best") exact = Math.max(...marks);
  else if (mode === "last") exact = marks[marks.length - 1];
  else exact = marks.reduce((a, b) => a + b, 0) / marks.length;
  return {
    mark: Math.min(12, Math.max(1, Math.round(exact))),
    exact: Math.round(exact * 10) / 10,
    count: marked.length,
    attempts: sorted.length,
    pending: sorted.some((s) => s.mark === null && (s.status === "submitted" || s.status === "returned")),
    mode
  };
}

const keyOf = (student, assignment) => `${student}:${assignment}`;

/**
 * Підсумки для набору робіт (будь-яких учнів і завдань).
 * Повертає Map «учень:завдання» → { student, assignment, subs, final }.
 * Роботи у процесі виконання не враховуються.
 */
export async function finalsFor(subs, { assignments } = {}) {
  const groups = new Map();
  for (const s of subs) {
    if (s.status === "in_progress") continue;
    const student = String(s.student?._id || s.student);
    const assignment = String(s.assignment?._id || s.assignment);
    const key = keyOf(student, assignment);
    if (!groups.has(key)) groups.set(key, { student, assignment, subs: [] });
    groups.get(key).subs.push(s);
  }
  let byId = assignments;
  if (!byId) {
    const ids = [...new Set([...groups.values()].map((g) => g.assignment))];
    const list = await Assignment.find({ _id: { $in: ids } }).select("kind test geoquiz play").populate("test", "settings.finalMark");
    byId = new Map(list.map((a) => [String(a._id), a]));
  }
  for (const g of groups.values()) {
    g.mode = modeOf(byId.get(g.assignment));
    g.final = finalMark(g.subs, g.mode);
  }
  return groups;
}

export const finalKey = keyOf;

// Середнє з підсумкових оцінок (по одній на завдання), з однією цифрою після коми.
export function averageOfFinals(groups) {
  const marks = [...groups].map((g) => g.final?.mark).filter((m) => m !== null && m !== undefined);
  return marks.length ? Math.round((marks.reduce((a, b) => a + b, 0) / marks.length) * 10) / 10 : null;
}
