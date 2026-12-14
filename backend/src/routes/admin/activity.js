import { Router } from "express";
import mongoose from "mongoose";
import { Activity, ACTIVITY_ACTIONS, User } from "../../models/index.js";
import { ah, HttpError } from "../../middleware/errors.js";
import { pageParams, escapeRegex } from "./common.js";
import { normalizeLetter, config } from "../../config.js";

// Журнал дій (входи, тести, ігри, карти) з IP-адресами й браузерами, та зведення за IP.
const router = Router();

const toId = (value) => {
  if (!mongoose.isValidObjectId(value)) throw new HttpError(400, "Некоректний ідентифікатор");
  return new mongoose.Types.ObjectId(String(value));
};

// Фільтр за учнями: конкретний учень, школа/клас/буква, пошук за ім'ям чи логіном.
async function userIds(query) {
  if (query.student) return [toId(query.student)];
  const filter = {};
  if (query.school) filter.school = toId(query.school);
  if (query.grade) filter.grade = Number(query.grade);
  if (query.letter) filter.classLetter = normalizeLetter(query.letter);
  if (query.q) {
    const re = { $regex: escapeRegex(String(query.q).slice(0, 60)), $options: "i" };
    filter.$or = [{ name: re }, { login: re }];
  }
  if (!Object.keys(filter).length) return null;
  return (await User.find(filter).select("_id").limit(5000).lean()).map((u) => u._id);
}

async function filterFrom(query) {
  const filter = {};
  const ids = await userIds(query);
  if (ids) filter.user = { $in: ids };
  if (query.action) filter.action = { $in: String(query.action).split(",").filter((a) => ACTIVITY_ACTIONS.includes(a)) };
  if (query.ip) filter.ip = { $regex: `^${escapeRegex(String(query.ip).trim().slice(0, 64))}` };
  if (query.days) filter.createdAt = { $gte: new Date(Date.now() - Math.min(Number(query.days) || 1, 3650) * 86400_000) };
  return filter;
}

const userFields = "name login role grade classLetter school";

router.get("/", ah(async (req, res) => {
  const filter = await filterFrom(req.query);
  const { limit, skip, page } = pageParams(req.query, 500);
  const [rows, total] = await Promise.all([
    Activity.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit)
      .populate("user", userFields)
      .populate({ path: "assignment", select: "title test mapWork", populate: [{ path: "test", select: "title" }, { path: "mapWork", select: "title" }] })
      .lean(),
    Activity.countDocuments(filter)
  ]);
  res.json({
    rows: rows.map((r) => ({
      id: r._id, action: r.action, at: r.createdAt, ip: r.ip, ua: r.ua, login: r.login,
      user: r.user ? { id: r.user._id, name: r.user.name, login: r.user.login, role: r.user.role, grade: r.user.grade, classLetter: r.user.classLetter } : null,
      title: r.title || r.assignment?.title || r.assignment?.test?.title || r.assignment?.mapWork?.title || "",
      submission: r.submission
    })),
    total, page, limit,
    retentionDays: config.logRetentionDays
  });
}));

// Зведення за IP: скільки різних користувачів, хто саме, скільки дій, остання активність.
// Шкільна мережа виходить в інтернет з однієї адреси, тож багато учнів на одній IP — це нормально.
router.get("/ips", ah(async (req, res) => {
  const match = await filterFrom(req.query);
  const rows = await Activity.aggregate([
    { $match: { ...match, ip: match.ip || { $ne: "" } } },
    { $group: { _id: "$ip", users: { $addToSet: "$user" }, count: { $sum: 1 }, failed: { $sum: { $cond: [{ $eq: ["$action", "login_failed"] }, 1, 0] } }, first: { $min: "$createdAt" }, last: { $max: "$createdAt" }, uas: { $addToSet: "$ua" } } },
    { $addFields: { userCount: { $size: { $setDifference: ["$users", [null]] } }, uaCount: { $size: "$uas" } } },
    { $sort: { userCount: -1, last: -1 } },
    { $limit: 300 }
  ]);
  const ids = [...new Set(rows.flatMap((r) => r.users.filter(Boolean).slice(0, 40).map(String)))];
  const users = new Map((await User.find({ _id: { $in: ids } }).select(userFields).lean()).map((u) => [String(u._id), u]));
  res.json({
    ips: rows.map((r) => ({
      ip: r._id, count: r.count, failed: r.failed, first: r.first, last: r.last, userCount: r.userCount, uaCount: r.uaCount,
      users: r.users.filter(Boolean).slice(0, 40).map((id) => users.get(String(id))).filter(Boolean).map((u) => ({ id: u._id, name: u.name, login: u.login, role: u.role, grade: u.grade, classLetter: u.classLetter }))
    }))
  });
}));

// Пристрої та адреси одного користувача.
router.get("/user/:id", ah(async (req, res) => {
  const user = toId(req.params.id);
  const group = (field) => Activity.aggregate([
    { $match: { user } },
    { $group: { _id: `$${field}`, count: { $sum: 1 }, first: { $min: "$createdAt" }, last: { $max: "$createdAt" } } },
    { $sort: { last: -1 } },
    { $limit: 100 }
  ]);
  const [ips, uas] = await Promise.all([group("ip"), group("ua")]);
  res.json({ ips: ips.map((r) => ({ ip: r._id, count: r.count, first: r.first, last: r.last })), uas: uas.map((r) => ({ ua: r._id, count: r.count, first: r.first, last: r.last })) });
}));

export default router;
