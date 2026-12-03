import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import rateLimit from "express-rate-limit";
import { User } from "../models/index.js";
import { ah, parse, HttpError } from "../middleware/errors.js";
import { issueToken, clearToken } from "../middleware/auth.js";
import { config, GRADES } from "../config.js";

const router = Router();

const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false, message: { error: "Забагато спроб. Спробуйте пізніше." } });

const loginField = z.string().trim().toLowerCase().min(3, "логін — щонайменше 3 символи").max(40)
  .regex(/^[a-z0-9._-]+$/, "логін: лише латинські літери, цифри, . _ -");

const registerSchema = z.object({
  name: z.string().trim().min(3, "вкажіть прізвище та ім'я").max(120),
  login: loginField,
  password: z.string().min(6, "пароль — щонайменше 6 символів").max(100),
  grade: z.coerce.number().int().refine((g) => GRADES.includes(g), "оберіть клас від 6 до 9"),
  code: z.string().optional()
});

router.get("/config", (req, res) => {
  res.json({ registrationCodeRequired: Boolean(config.registrationCode), grades: GRADES });
});

router.post("/register", limiter, ah(async (req, res) => {
  const data = parse(registerSchema, req.body);
  if (config.registrationCode && data.code !== config.registrationCode) throw new HttpError(403, "Невірний код реєстрації");
  if (await User.exists({ login: data.login })) throw new HttpError(409, "Такий логін уже зайнятий");
  const user = await User.create({
    name: data.name,
    login: data.login,
    passwordHash: await bcrypt.hash(data.password, 10),
    role: "student",
    grade: data.grade,
    lastLoginAt: new Date()
  });
  issueToken(res, user);
  res.status(201).json({ user: user.toPublic() });
}));

router.post("/login", limiter, ah(async (req, res) => {
  const { login, password } = parse(z.object({ login: z.string().trim().toLowerCase(), password: z.string() }), req.body);
  const user = await User.findOne({ login });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw new HttpError(401, "Невірний логін або пароль");
  if (!user.active) throw new HttpError(403, "Обліковий запис вимкнено. Зверніться до вчителя.");
  user.lastLoginAt = new Date();
  await user.save();
  issueToken(res, user);
  res.json({ user: user.toPublic() });
}));

router.post("/logout", (req, res) => {
  clearToken(res);
  res.json({ ok: true });
});

router.get("/me", (req, res) => {
  res.json({ user: req.user ? req.user.toPublic() : null });
});

router.post("/password", limiter, ah(async (req, res) => {
  if (!req.user) throw new HttpError(401, "Потрібно увійти");
  const { current, next } = parse(z.object({ current: z.string(), next: z.string().min(6, "новий пароль — щонайменше 6 символів").max(100) }), req.body);
  if (!(await bcrypt.compare(current, req.user.passwordHash))) throw new HttpError(400, "Поточний пароль невірний");
  req.user.passwordHash = await bcrypt.hash(next, 10);
  await req.user.save();
  res.json({ ok: true });
}));

export default router;
