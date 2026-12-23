import { Activity, Submission, ResetSubmission } from "../models/index.js";
import { config } from "../config.js";

// IP-адреса (з урахуванням TRUST_PROXY) і браузер клієнта.
export function clientOf(req) {
  return { ip: String(req.ip || "").replace(/^::ffff:/, "").slice(0, 64), ua: String(req.get?.("user-agent") || "").slice(0, 400) };
}

// Запис у журнал. Помилка запису не повинна ламати дію учня, тож лише логуємо її.
export function logActivity(req, action, { user = req.user, login = "", assignment = null, submission = null, snippet = null, title = "" } = {}) {
  const { ip, ua } = clientOf(req);
  return Activity.create({ user: user?._id || user || null, login: String(login).slice(0, 40), action, assignment: assignment?._id || assignment || null, submission: submission?._id || submission || null, snippet: snippet?._id || snippet || null, title: String(title || "").slice(0, 200), ip, ua })
    .catch((err) => console.error("Журнал дій:", err.message));
}

const MAX_CLIENTS = 10;

// Позначає пристрій, з якого прийшов запит до роботи учня (тест, гра, карта).
export async function touchClient(sub, req) {
  if (!sub?._id) return;
  const { ip, ua } = clientOf(req);
  const now = new Date();
  try {
    const hit = await Submission.updateOne(
      { _id: sub._id, clients: { $elemMatch: { ip, ua } } },
      { $set: { "clients.$.lastAt": now }, $inc: { "clients.$.hits": 1 } },
      { timestamps: false }
    );
    if (hit.matchedCount) return;
    await Submission.updateOne(
      { _id: sub._id, [`clients.${MAX_CLIENTS - 1}`]: { $exists: false } },
      { $push: { clients: { ip, ua, firstAt: now, lastAt: now, hits: 1 } } },
      { timestamps: false }
    );
  } catch (err) {
    console.error("Пристрої роботи:", err.message);
  }
}

// Видаляє старі записи журналу й відомості про пристрої в старих роботах.
export async function cleanupActivity(days = config.logRetentionDays) {
  const cutoff = new Date(Date.now() - days * 86400_000);
  const old = { "clients.0": { $exists: true }, clients: { $not: { $elemMatch: { lastAt: { $gte: cutoff } } } } };
  const [logs, subs] = await Promise.all([
    Activity.deleteMany({ createdAt: { $lt: cutoff } }),
    Submission.updateMany(old, { $unset: { clients: 1 } }, { timestamps: false }),
    ResetSubmission.updateMany(old, { $unset: { clients: 1 } }, { timestamps: false })
  ]);
  return { logs: logs.deletedCount, submissions: subs.modifiedCount };
}

export function startActivityCleanup() {
  const run = () => cleanupActivity().catch((err) => console.error("Очищення журналу:", err.message));
  run();
  setInterval(run, 6 * 3600_000).unref();
}
