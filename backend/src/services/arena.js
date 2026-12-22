import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import { config } from "../config.js";
import { Submission } from "../models/index.js";
import { toMark } from "./scoring.js";
import { bestPlays, gamesEnabled } from "./play.js";

// Зв'язок з ареною (arena/).
//  - Вхід: сайт видає короткий квиток (JWT на 60 с, підписаний ARENA_SHARED_SECRET),
//    арена обмінює його на власний токен. Пароль в арені не потрібен.
//  - Нагороди: арена сама запитує оцінки учня через внутрішній API (той самий секрет)
//    і нараховує золото й досвід. Сайт про ігрову економіку нічого не знає.
export const TICKET_AUDIENCE = "arena";
export const TICKET_ISSUER = "geo";

export const arenaEnabled = () => config.arenaSecret.length >= 32;

export function arenaTicket(user) {
  return jwt.sign(
    { login: user.login, name: user.name, role: user.role, grade: user.grade || null, classLetter: user.classLetter || "" },
    config.arenaSecret,
    { subject: String(user._id), audience: TICKET_AUDIENCE, issuer: TICKET_ISSUER, expiresIn: 60, jwtid: crypto.randomUUID() }
  );
}

export function arenaLink(user) {
  return `${config.arenaUrl}#sso=${encodeURIComponent(arenaTicket(user))}`;
}

// Порівняння секрету без витоку через час відповіді.
export function isArenaSecret(value) {
  if (!arenaEnabled() || typeof value !== "string") return false;
  const a = crypto.createHash("sha256").update(value).digest();
  const b = crypto.createHash("sha256").update(config.arenaSecret).digest();
  return crypto.timingSafeEqual(a, b);
}

// Найкраща оцінка учня за кожне перевірене завдання. Роботи, оцінку яких учитель
// приховав від учнів (showResults: "none"), не враховуються — інакше нагорода її видала б.
export async function studyProgress(userId) {
  const subs = await Submission.find({ student: userId, status: "checked", mark: { $ne: null } })
    .select("assignment mark kind subject game checkedAt submittedAt")
    .populate({ path: "assignment", select: "title kind game test mapWork play", populate: [{ path: "test", select: "title settings.showResults" }, { path: "mapWork", select: "title" }] })
    .lean();
  const best = new Map();
  for (const s of subs) {
    const a = s.assignment;
    if (!a) continue;
    if (a.kind === "test" && (!a.test || a.test.settings?.showResults === "none")) continue;
    const key = String(a._id);
    const prev = best.get(key);
    if (prev && prev.mark >= s.mark) continue;
    best.set(key, {
      assignment: key,
      title: a.title || (a.kind === "test" ? a.test?.title : a.kind === "play" ? a.play?.title : a.mapWork?.title) || "Завдання",
      kind: a.kind,
      game: a.game || "",
      subject: s.subject,
      mark: s.mark,
      checkedAt: s.checkedAt || s.submittedAt || null
    });
  }
  // Вільна гра в модулі «Ігри»: нагорода за найкращий результат, але вдвічі менша, ніж за завдання.
  const plays = gamesEnabled() ? await bestPlays(String(userId)).catch(() => []) : [];
  for (const p of plays) {
    best.set(`play-${p.game}`, { assignment: `play-${p.game}`, title: `Гра «${p.title}» (вільна)`, kind: "play", game: p.game, subject: p.subject, mark: toMark(p.percent), scale: 0.5, checkedAt: p.at });
  }
  return [...best.values()].sort((x, y) => new Date(y.checkedAt || 0) - new Date(x.checkedAt || 0));
}
