import path from "node:path";

const env = process.env;
const isProd = env.NODE_ENV === "production";

export const config = {
  isProd,
  port: Number(env.PORT || 3000),
  mongoUri: env.MONGO_URI || "mongodb://127.0.0.1:27017/geo_quiz",
  jwtSecret: env.JWT_SECRET || (isProd ? "" : "dev-secret-change-me"),
  // Ключ шифрування паролів учнів (щоб учитель міг їх переглянути). Порожньо — використовується JWT_SECRET.
  passwordKey: env.PASSWORD_KEY || env.JWT_SECRET || (isProd ? "" : "dev-secret-change-me"),
  cookieSecure: env.COOKIE_SECURE === "true",
  uploadDir: path.resolve(env.UPLOAD_DIR || "./uploads"),
  adminLogin: (env.ADMIN_LOGIN || "admin").toLowerCase(),
  adminPassword: env.ADMIN_PASSWORD || (isProd ? "" : "admin12345"),
  adminName: env.ADMIN_NAME || "Вчитель",
  // Код реєстрації для першої школи, що створюється автоматично (далі коди керуються в адмінці).
  registrationCode: env.REGISTRATION_CODE || "",
  // Запас часу (с) після завершення таймера, щоб врахувати затримку мережі.
  timerGraceSeconds: Number(env.TIMER_GRACE_SECONDS || 20)
};

export const GRADES = [5, 6, 7, 8, 9, 10, 11];

export const SUBJECTS = ["geography", "informatics"];
export const SUBJECT_TITLES = { geography: "Географія", informatics: "Інформатика" };

// Буква класу: «А», «Б»… або порожньо, якщо паралель одна.
export const normalizeLetter = (value) => String(value || "").trim().toUpperCase().replace(/[^А-ЯҐЄІЇA-Z0-9]/g, "").slice(0, 3);

// Ключі базових контурних карт (самі карти описані у frontend/src/outline/maps.js).
export const MAP_KEYS = ["world", "eurasia", "europe", "africa", "northAmerica", "southAmerica", "australia", "antarctica", "ukraine"];
// Палітра області: звичайні кольори, природні зони, класи опадів; для карти України — висоти, тектоніка, господарство.
export const MAP_PALETTES = ["default", "zones", "precip", "relief", "tectonics", "economy"];
