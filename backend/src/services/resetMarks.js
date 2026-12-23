// Скидання оцінок: спроби переносяться з Submission у ResetSubmission і назад.
// Порядок «спершу записати, потім видалити»: якщо сервер зупиниться посередині, робота не зникне.
import { Submission, ResetSubmission } from "../models/index.js";

// Ігри модуля «Ігри» не скидаємо; роботу, яку учень ще виконує, теж не чіпаємо.
export const RESETTABLE = { kind: { $ne: "play" }, status: { $ne: "in_progress" } };

const without = (doc, ...keys) => Object.fromEntries(Object.entries(doc).filter(([k]) => !keys.includes(k)));
const copy = (Model, docs) => Model.collection.bulkWrite(docs.map((d) => ({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } })));

export async function resetSubmissions(ids, adminId) {
  const docs = await Submission.find({ $and: [{ _id: { $in: ids } }, RESETTABLE] }).lean();
  if (!docs.length) return 0;
  const resetAt = new Date();
  await copy(ResetSubmission, docs.map((d) => ({ ...d, resetAt, resetBy: adminId })));
  await Submission.deleteMany({ _id: { $in: docs.map((d) => d._id) } });
  return docs.length;
}

// Номери спроб після повернення йдуть за часом початку: поки роботи були скинуті, учень міг пройти тест ще раз.
export async function restoreSubmissions(ids) {
  const docs = await ResetSubmission.find({ _id: { $in: ids } }).lean();
  const groups = new Map();
  for (const d of docs) {
    const key = `${d.assignment}:${d.student}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(d);
  }
  for (const back of groups.values()) {
    const mine = { assignment: back[0].assignment, student: back[0].student };
    const backIds = new Set(back.map((d) => String(d._id)));
    const now = (await Submission.find(mine).select("attempt startedAt").lean()).filter((d) => !backIds.has(String(d._id)));
    const order = [...now, ...back].sort((a, b) => a.startedAt - b.startedAt || a.attempt - b.attempt);
    const number = new Map(order.map((d, i) => [String(d._id), i + 1]));
    // Номер спроби унікальний, тому спершу відсуваємо наявні, а тоді розставляємо всі.
    const top = Math.max(0, ...now.map((d) => d.attempt)) + order.length;
    if (now.length) await Submission.updateMany({ _id: { $in: now.map((d) => d._id) } }, { $inc: { attempt: top } }, { timestamps: false });
    await copy(Submission, back.map((d) => ({ ...without(d, "resetAt", "resetBy"), attempt: number.get(String(d._id)) })));
    if (now.length) await Submission.bulkWrite(now.map((d) => ({ updateOne: { filter: { _id: d._id }, update: { $set: { attempt: number.get(String(d._id)) } }, timestamps: false } })));
    await ResetSubmission.deleteMany({ _id: { $in: back.map((d) => d._id) } });
  }
  return docs.length;
}
