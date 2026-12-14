import { Router } from "express";
import rateLimit from "express-rate-limit";
import { Snippet, Activity } from "../models/index.js";
import { ah, HttpError } from "../middleware/errors.js";
import { logActivity } from "../services/activity.js";
import { normalizeCode, denyReason, snippetFilterFor, snippetView } from "../services/snippets.js";

// «Код для уроку» для тих, хто увійшов на сайт (учні й учитель).
const router = Router();

// Перебір кодів: 60 запитів за хвилину на користувача (цілий клас сидить за однією IP-адресою).
router.use(rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => `u:${req.user._id}`,
  message: { error: "Забагато запитів. Зачекайте хвилину." }
}));

// Коди, адресовані учневі (класу або особисто); учителю — усі чинні.
router.get("/", ah(async (req, res) => {
  const now = new Date();
  const filter = req.user.role === "admin" ? { active: true, expiresAt: { $gt: now } } : snippetFilterFor(req.user, now);
  const items = await Snippet.find(filter).select("code title subject openSteps expiresAt updatedAt").sort({ updatedAt: -1 }).limit(100).lean();
  res.json({ items: items.map((s) => ({ code: s.code, title: s.title, subject: s.subject, expiresAt: s.expiresAt, updatedAt: s.updatedAt })) });
}));

const VIEW_GAP = 10 * 60_000;

router.get("/:code", ah(async (req, res) => {
  const code = normalizeCode(req.params.code);
  const snippet = code.length >= 4 ? await Snippet.findOne({ code }) : null;
  if (!snippet) throw new HttpError(404, "Код не знайдено. Перевірте, чи правильно його введено.");
  const deny = denyReason(snippet, req.user);
  if (deny) throw new HttpError(deny[0], deny[1]);
  res.set("Cache-Control", "no-store");
  res.json(snippetView(snippet, req.user));
  // Перегляди учнів: не частіше одного запису на 10 хвилин (оновлення сторінки не рахуються).
  if (req.user.role !== "admin") {
    const recent = await Activity.exists({ user: req.user._id, snippet: snippet._id, action: "snippet", createdAt: { $gt: new Date(Date.now() - VIEW_GAP) } }).catch(() => true);
    if (!recent) {
      await logActivity(req, "snippet", { snippet, title: `${snippet.code} · ${snippet.title}` });
      await Snippet.updateOne({ _id: snippet._id }, { $inc: { views: 1 } }, { timestamps: false }).catch(() => {});
    }
  }
}));

export default router;
