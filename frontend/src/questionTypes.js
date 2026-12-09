// Типи запитань: назви й перевірка, чи є відповідь.
export const QUESTION_TYPES = {
  single: "Одна відповідь",
  multiple: "Кілька відповідей",
  text: "Ввести відповідь",
  order: "Упорядкування",
  match: "Відповідність",
  program: "Програма (Python)",
  scratch: "Проєкт Scratch"
};
export const TYPE_SHORT = { single: "одна", multiple: "кілька", text: "текст", order: "порядок", match: "пари", program: "програма", scratch: "scratch" };

const trimCode = (s) => String(s || "").replace(/\s+$/gm, "").trim();

// answer — масив індексів, рядок (тип text) або { code, passed } (тип program).
export function isAnswered(question, answer) {
  if (question.type === "scratch") return Boolean(answer);
  if (question.type === "program") return Boolean(answer && trimCode(answer.code)) && trimCode(answer.code) !== trimCode(question.starter);
  if (question.type === "text") return typeof answer === "string" && answer.trim().length > 0;
  if (!Array.isArray(answer)) return false;
  if (question.type === "match") return answer.some((v) => v >= 0);
  return answer.length > 0;
}

// Початкове значення відповіді з даних спроби.
export function answerOf(q) {
  if (q.type === "text") return q.answerText || "";
  if (q.type === "scratch") return q.file || "";
  if (q.type === "program") return { code: q.answerText || q.starter || "", passed: q.passed?.length ? [...q.passed] : null };
  return [...(q.selected || [])];
}

// Програма змінилася після перевірки (або її ще не перевіряли)?
export const needsCheck = (q, answer) => q.type === "program" && (q.tests || []).length > 0 && isAnswered(q, answer) && !answer.passed;
