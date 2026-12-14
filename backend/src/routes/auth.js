import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { User, School } from "../models/index.js";
import { publicUser, normalizeCode } from "../services/schools.js";
import { ah, parse, HttpError } from "../middleware/errors.js";
import { issueToken, clearToken } from "../middleware/auth.js";
import { GRADES, normalizeLetter } from "../config.js";
import { rememberPassword, setUserPassword } from "../services/passwords.js";
import { logActivity } from "../services/activity.js";

const router = Router();

// Обмеження частоти. Цілий клас заходить зі шкільного Wi-Fi з однієї IP-адреси, тож:
//  - вхід: рахуються лише невдалі спроби — 10 на пару «IP + логін» (підбір пароля до одного учня)
//    і 100 на IP (перебір багатьох логінів);
//  - реєстрація, перевірка коду школи, зміна пароля — 200 запитів на IP.
const WINDOW = 15 * 60 * 1000;
const common = { windowMs: WINDOW, standardHeaders: "draft-7", legacyHeaders: false, message: { error: "Забагато спроб. Спробуйте пізніше." } };
const limiter = rateLimit({ ...common, limit: 200 });
const loginIpLimiter = rateLimit({ ...common, limit: 100, skipSuccessfulRequests: true });
const loginLimiter = rateLimit({
  ...common,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${ipKeyGenerator(req.ip)}|${String(req.body?.login || "").trim().toLowerCase().slice(0, 40)}`
});

const loginField = z.string().trim().toLowerCase().min(3, "логін — щонайменше 3 символи").max(40)
  .regex(/^[a-z0-9._-]+$/, "логін: лише латинські літери, цифри, . _ -");

const registerSchema = z.object({
  name: z.string().trim().min(3, "вкажіть прізвище та ім'я").max(120),
  login: loginField,
  password: z.string().min(6, "пароль — щонайменше 6 символів").max(100),
  grade: z.coerce.number().int().refine((g) => GRADES.includes(g), `оберіть клас від ${GRADES[0]} до ${GRADES.at(-1)}`),
  classLetter: z.string().max(10).optional().default("").transform(normalizeLetter),
  code: z.string().trim().min(1, "введіть код школи від учителя").max(40)
});

async function schoolByCode(code) {
  const school = await School.findOne({ code: normalizeCode(code) });
  if (!school) throw new HttpError(404, "Школу з таким кодом не знайдено. Перевірте код у вчителя.");
  if (!school.registrationOpen) throw new HttpError(403, "Реєстрацію в цій школі закрито. Зверніться до вчителя.");
  return school;
}

router.get("/config", (req, res) => {
  res.json({ grades: GRADES });
});

// Перевірка коду школи під час реєстрації: показуємо учневі назву школи.
router.get("/school", limiter, ah(async (req, res) => {
  const school = await schoolByCode(String(req.query.code || ""));
  res.json({ school: { name: school.name } });
}));

router.post("/register", limiter, ah(async (req, res) => {
  const data = parse(registerSchema, req.body);
  const school = await schoolByCode(data.code);
  if (await User.exists({ login: data.login })) throw new HttpError(409, "Такий логін уже зайнятий");
  const user = new User({
    name: data.name,
    login: data.login,
    passwordHash: await bcrypt.hash(data.password, 10),
    role: "student",
    school: school._id,
    grade: data.grade,
    classLetter: data.classLetter,
    lastLoginAt: new Date()
  });
  await rememberPassword(user, data.password);
  await user.save();
  issueToken(res, user);
  logActivity(req, "register", { user });
  res.status(201).json({ user: await publicUser(user) });
}));

router.post("/login", loginIpLimiter, loginLimiter, ah(async (req, res) => {
  const { login, password } = parse(z.object({ login: z.string().trim().toLowerCase(), password: z.string() }), req.body);
  const user = await User.findOne({ login }).select("+passwordEnc +passwordSealed");
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    logActivity(req, "login_failed", { user, login });
    throw new HttpError(401, "Невірний логін або пароль");
  }
  if (!user.active) {
    logActivity(req, "login_failed", { user, login, title: "обліковий запис вимкнено" });
    throw new HttpError(403, "Обліковий запис вимкнено. Зверніться до вчителя.");
  }
  user.lastLoginAt = new Date();
  // Учні, зареєстровані до появи перегляду паролів або до створення сейфа: зберігаємо копію під час входу.
  await rememberPassword(user, password, { onlyIfMissing: true });
  await user.save();
  issueToken(res, user);
  logActivity(req, "login", { user });
  res.json({ user: await publicUser(user) });
}));

router.post("/logout", (req, res) => {
  if (req.user) logActivity(req, "logout");
  clearToken(res);
  res.json({ ok: true });
});

router.get("/me", ah(async (req, res) => {
  res.json({ user: await publicUser(req.user) });
}));

router.post("/password", limiter, ah(async (req, res) => {
  if (!req.user) throw new HttpError(401, "Потрібно увійти");
  const { current, next } = parse(z.object({ current: z.string(), next: z.string().min(6, "новий пароль — щонайменше 6 символів").max(100) }), req.body);
  if (!(await bcrypt.compare(current, req.user.passwordHash))) throw new HttpError(400, "Поточний пароль невірний");
  await setUserPassword(req.user, next);
  await req.user.save();
  logActivity(req, "password");
  res.json({ ok: true });
}));

export default router;
