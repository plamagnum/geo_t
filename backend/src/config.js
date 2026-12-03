import path from "node:path";

const env = process.env;
const isProd = env.NODE_ENV === "production";

export const config = {
  isProd,
  port: Number(env.PORT || 3000),
  mongoUri: env.MONGO_URI || "mongodb://127.0.0.1:27017/geo_quiz",
  jwtSecret: env.JWT_SECRET || (isProd ? "" : "dev-secret-change-me"),
  cookieSecure: env.COOKIE_SECURE === "true",
  uploadDir: path.resolve(env.UPLOAD_DIR || "./uploads"),
  adminLogin: (env.ADMIN_LOGIN || "admin").toLowerCase(),
  adminPassword: env.ADMIN_PASSWORD || (isProd ? "" : "admin12345"),
  adminName: env.ADMIN_NAME || "Вчитель",
  // Якщо задано — учні вводять цей код під час реєстрації.
  registrationCode: env.REGISTRATION_CODE || "",
  // Запас часу (с) після завершення таймера, щоб врахувати затримку мережі.
  timerGraceSeconds: Number(env.TIMER_GRACE_SECONDS || 20)
};

export const GRADES = [6, 7, 8, 9];

// Ключі базових контурних карт (самі карти описані у frontend/src/outline/maps.js).
export const MAP_KEYS = ["world", "eurasia", "europe", "africa", "northAmerica", "southAmerica", "australia", "antarctica", "ukraine"];
