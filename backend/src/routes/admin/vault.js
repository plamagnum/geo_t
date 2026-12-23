import { Router } from "express";
import { z } from "zod";
import { User } from "../../models/index.js";
import { ah, parse, HttpError } from "../../middleware/errors.js";
import { grade, optionalId, objectId, UK } from "./common.js";
import { normalizeLetter } from "../../config.js";
import { schoolNames } from "../../services/schools.js";
import { MIN_PHRASE, getVault, createVault, unlockVault, changePhrase, deleteVault, openPassword, forgetKeys } from "../../services/vault.js";
import { movePasswordsToVault } from "../../services/passwords.js";

// Сейф паролів учнів (з geo_CO_46). Розшифровані паролі віддаються лише у відповіді на запит
// з майстер-фразою і ніде не кешуються.
const router = Router();

const MAX_FAILS = 5;
const LOCK_MS = 5 * 60 * 1000;
const fails = new Map(); // id вчителя → { count, until }

function lockedFor(req) {
  const entry = fails.get(String(req.user._id));
  return entry?.until > Date.now() ? Math.ceil((entry.until - Date.now()) / 1000) : 0;
}
function checkLock(req) {
  const seconds = lockedFor(req);
  if (seconds) throw new HttpError(429, `Сейф заблоковано ще на ${Math.ceil(seconds / 60)} хв.`);
}
function fail(req) {
  const id = String(req.user._id);
  const entry = fails.get(id) || { count: 0, until: 0 };
  entry.count += 1;
  if (entry.count >= MAX_FAILS) {
    fails.set(id, { count: 0, until: Date.now() + LOCK_MS });
    throw new HttpError(429, "Забагато невдалих спроб. Сейф заблоковано на 5 хвилин.");
  }
  fails.set(id, entry);
  throw new HttpError(403, "Невірна майстер-фраза");
}
const succeed = (req) => fails.delete(String(req.user._id));

const phrase = z.string().min(MIN_PHRASE, `майстер-фраза — щонайменше ${MIN_PHRASE} символів`).max(200);

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/", ah(async (req, res) => {
  const [total, sealed, simple] = await Promise.all([
    User.countDocuments({ role: "student" }),
    User.countDocuments({ role: "student", passwordSealed: { $exists: true, $ne: null } }),
    User.countDocuments({ role: "student", passwordEnc: { $exists: true, $ne: null } })
  ]);
  const vault = await getVault();
  res.json({ configured: Boolean(vault), createdAt: vault?.createdAt || null, minPhrase: MIN_PHRASE, total, sealed, simple, lockedFor: lockedFor(req) });
}));

router.post("/create", ah(async (req, res) => {
  const data = parse(z.object({ phrase, confirm: z.string() }), req.body);
  if (data.phrase !== data.confirm) throw new HttpError(400, "Фрази не збігаються");
  if (await getVault()) throw new HttpError(409, "Сейф уже створено");
  await createVault(data.phrase);
  const moved = await movePasswordsToVault();
  res.status(201).json({ ok: true, moved });
}));

const filters = z.object({
  phrase: z.string().max(200),
  student: objectId.optional(),
  school: optionalId,
  grade: grade.optional(),
  classLetter: z.string().max(3).optional().default("")
});

router.post("/unlock", ah(async (req, res) => {
  checkLock(req);
  const data = parse(filters, req.body);
  if (!(await getVault())) throw new HttpError(409, "Сейф ще не створено");
  const keys = await unlockVault(data.phrase);
  if (!keys) fail(req);
  succeed(req);
  try {
    const query = { role: "student" };
    if (data.student) query._id = data.student;
    if (data.school) query.school = data.school;
    if (data.grade) query.grade = data.grade;
    if (data.classLetter) query.classLetter = normalizeLetter(data.classLetter);
    const users = await User.find(query).select("+passwordSealed").sort({ school: 1, grade: 1, classLetter: 1, name: 1 }).collation(UK).limit(2000);
    const names = await schoolNames(users.map((u) => u.school));
    res.json({
      students: users.map((u) => ({
        id: u._id,
        name: u.name,
        login: u.login,
        school: u.school,
        schoolName: names.get(String(u.school)) || "",
        grade: u.grade,
        classLetter: u.classLetter || "",
        active: u.active,
        password: openPassword(u.passwordSealed, keys)
      }))
    });
  } finally {
    forgetKeys(keys);
  }
}));

router.post("/change", ah(async (req, res) => {
  checkLock(req);
  const data = parse(z.object({ old: z.string().max(200), phrase, confirm: z.string() }), req.body);
  if (data.phrase !== data.confirm) throw new HttpError(400, "Нові фрази не збігаються");
  if (!(await getVault())) throw new HttpError(409, "Сейф ще не створено");
  if (!(await changePhrase(data.old, data.phrase))) fail(req);
  succeed(req);
  res.json({ ok: true });
}));

// Коли фразу забуто: сейф і всі копії в ньому видаляються. Нові паролі знову
// зберігатимуться в простому режимі, доки не буде створено новий сейф.
router.post("/destroy", ah(async (req, res) => {
  const { confirm } = parse(z.object({ confirm: z.string() }), req.body);
  if (confirm.trim() !== "ВИДАЛИТИ") throw new HttpError(400, "Для видалення введіть слово ВИДАЛИТИ");
  await deleteVault();
  const { modifiedCount } = await User.updateMany({}, { $unset: { passwordSealed: 1 } });
  res.json({ ok: true, cleared: modifiedCount });
}));

export default router;
