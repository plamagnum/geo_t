import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";
import { config } from "./config.js";
import { loadUser, requireRole, requireUser } from "./middleware/auth.js";
import { errorHandler } from "./middleware/errors.js";
import authRoutes from "./routes/auth.js";
import studentRoutes from "./routes/student.js";
import adminRoutes from "./routes/admin/index.js";
import snippetRoutes from "./routes/snippets.js";
import geoquizRoutes from "./routes/geoquiz.js";
import { subjects } from "./services/subjects.js";
import { arenaRoutes, internalArenaRoutes } from "./routes/arena.js";
import { arenaEnabled } from "./services/arena.js";
import { gamesEnabled, syncPlay } from "./services/play.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy);
  app.use(helmet());
  app.use(cookieParser());
  // Звичайні запити — до 1 МБ. Маршрути з більшими тілами (знімок контурної карти, імпорт, парсер)
  // мають власний express.json з вищим лімітом: загальний обробник їх пропускає, інакше відхилив би першим.
  const smallJson = express.json({ limit: "1mb" });
  const BIG_BODY = [
    /^\/api\/student\/assignments\/[^/]+\/map(\/submit)?$/,
    /^\/api\/admin\/questions\/import$/,
    /^\/api\/admin\/parser\/jobs(\/[^/]+\/import)?$/,
    /^\/api\/admin\/snippets(\/[^/]+)?$/
  ];
  app.use((req, res, next) => (BIG_BODY.some((re) => re.test(req.path)) ? next() : smallJson(req, res, next)));

  app.get("/api/health", (req, res) => res.json({ ok: true, db: mongoose.connection.readyState === 1 }));

  // Завантажені зображення. Жорстка CSP — щоб SVG не міг виконувати скрипти.
  app.use("/uploads", (req, res, next) => {
    res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
    res.setHeader("Cross-Origin-Resource-Policy", "same-site");
    next();
  }, express.static(config.uploadDir, { maxAge: "7d", index: false, fallthrough: false }));

  app.use("/api", loadUser);
  // Список предметів (назви й кольори значків) — потрібен і учням, і на сторінках без входу.
  app.get("/api/subjects", (req, res) => {
    res.json({ subjects: subjects().map(({ key, title, short, color, features, order }) => ({ key, title, short, color, features, order })) });
  });
  // Що ввімкнено на сервері (для інтерфейсу).
  app.get("/api/config", (req, res) => {
    res.json({ arena: arenaEnabled() ? config.arenaUrl : null, codelab: config.codelabUrl || null, games: gamesEnabled() ? config.gamesUrl : null });
  });
  app.use("/api/internal/arena", internalArenaRoutes);
  // Модуль ігор повідомляє про закінчену гру; результат сайт забирає сам (services/play.js).
  app.post("/api/internal/games/finished", (req, res, next) => {
    syncPlay(String(req.body?.submission || "")).then((sub) => res.json({ mark: sub.mark })).catch(next);
  });
  app.use("/api/arena", arenaRoutes);
  app.use("/api/auth", authRoutes);
  app.use("/api/student", requireRole("student"), studentRoutes);
  app.use("/api/snippets", requireUser, snippetRoutes);
  app.use("/api/geoquiz", requireUser, geoquizRoutes);
  app.use("/api/admin", requireRole("admin"), adminRoutes);
  app.use("/api", (req, res) => res.status(404).json({ error: "Не знайдено" }));
  app.use(errorHandler);
  return app;
}
