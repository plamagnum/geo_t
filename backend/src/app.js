import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import mongoose from "mongoose";
import { config } from "./config.js";
import { loadUser, requireRole } from "./middleware/auth.js";
import { errorHandler } from "./middleware/errors.js";
import authRoutes from "./routes/auth.js";
import studentRoutes from "./routes/student.js";
import adminRoutes from "./routes/admin/index.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(helmet());
  app.use(cookieParser());
  app.use(express.json({ limit: "1mb" }));

  app.get("/api/health", (req, res) => res.json({ ok: true, db: mongoose.connection.readyState === 1 }));

  // Завантажені зображення. Жорстка CSP — щоб SVG не міг виконувати скрипти.
  app.use("/uploads", (req, res, next) => {
    res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
    res.setHeader("Cross-Origin-Resource-Policy", "same-site");
    next();
  }, express.static(config.uploadDir, { maxAge: "7d", index: false, fallthrough: false }));

  app.use("/api", loadUser);
  app.use("/api/auth", authRoutes);
  app.use("/api/student", requireRole("student"), studentRoutes);
  app.use("/api/admin", requireRole("admin"), adminRoutes);
  app.use("/api", (req, res) => res.status(404).json({ error: "Не знайдено" }));
  app.use(errorHandler);
  return app;
}
