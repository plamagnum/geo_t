// Типи запитань: назви й перевірка, чи є відповідь.
export const QUESTION_TYPES = {
  single: "Одна відповідь",
  multiple: "Кілька відповідей",
  text: "Ввести відповідь",
  order: "Упорядкування",
  match: "Відповідність"
};
export const TYPE_SHORT = { single: "одна", multiple: "кілька", text: "текст", order: "порядок", match: "пари" };

// answer — масив індексів або рядок (тип text).
export function isAnswered(question, answer) {
  if (question.type === "text") return typeof answer === "string" && answer.trim().length > 0;
  if (!Array.isArray(answer)) return false;
  if (question.type === "match") return answer.some((v) => v >= 0);
  return answer.length > 0;
}

// Початкове значення відповіді з даних спроби.
export const answerOf = (q) => (q.type === "text" ? q.answerText || "" : [...(q.selected || [])]);
