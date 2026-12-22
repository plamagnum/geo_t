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
  timerGraceSeconds: Number(env.TIMER_GRACE_SECONDS || 20),
  // Скільки проксі стоїть перед API: 1 — лише nginx контейнера (ноутбук), 2 — ще й nginx сервера.
  // Від цього залежить, чи бачить сервер справжню IP-адресу учня (для обмеження спроб входу).
  trustProxy: Number(env.TRUST_PROXY || 1),
  // Арена (arena/): спільний секрет для входу з сайту й запитів арени до API прогресу.
  // Порожньо — арену не підключено. ARENA_URL — де її відкривати (за замовчуванням /arena/ на цьому ж домені).
  arenaSecret: env.ARENA_SHARED_SECRET || "",
  arenaUrl: env.ARENA_URL || "/arena/",
  // Майстерня коду (codelab/): адреса гри; порожньо — посилання на неї не показуються.
  codelabUrl: env.CODELAB_URL || "",
  // Модуль «Ігри» (games/): адреса для учнів і внутрішній API (окремий порт, назовні не відкритий).
  gamesUrl: env.GAMES_URL || "",
  gamesApi: (env.GAMES_API_URL || "").replace(/\/+$/, ""),
  // Скільки днів зберігати журнал входів і дій з IP-адресами та браузерами (персональні дані — не довше потрібного).
  logRetentionDays: Math.max(1, Number(env.LOG_RETENTION_DAYS || 180))
};

export const GRADES = [5, 6, 7, 8, 9, 10, 11];

// Можливості, які предмет вмикає в інтерфейсі: контурні карти, програмування (Python і Scratch).
export const SUBJECT_FEATURES = ["maps", "code"];
// Предмети, що створюються під час першого запуску. Далі предмети керуються в адмінці («Предмети»).
export const DEFAULT_SUBJECTS = [
  { key: "geography", title: "Географія", short: "геогр.", color: "#22593a", features: ["maps"], order: 1 },
  { key: "informatics", title: "Інформатика", short: "інформ.", color: "#2c3f8f", features: ["code"], order: 2 },
  { key: "health", title: "Основи здоров'я", short: "здоров.", color: "#9a3412", features: [], order: 3 }
];

// Буква класу: «А», «Б»… або порожньо, якщо паралель одна.
export const normalizeLetter = (value) => String(value || "").trim().toUpperCase().replace(/[^А-ЯҐЄІЇA-Z0-9]/g, "").slice(0, 3);

// Ключі базових контурних карт (самі карти описані у frontend/src/outline/maps.js).
export const MAP_KEYS = ["world", "eurasia", "europe", "africa", "northAmerica", "southAmerica", "australia", "antarctica", "ukraine"];
// Палітра області: звичайні кольори, природні зони, класи опадів; для карти України — висоти, тектоніка, господарство.
export const MAP_PALETTES = ["default", "zones", "precip", "relief", "tectonics", "economy"];
