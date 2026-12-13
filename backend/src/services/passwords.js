import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { config } from "../config.js";
import { User } from "../models/index.js";
import { getVault, sealPassword } from "./vault.js";

// Паролі учнів зберігаються двічі: як bcrypt-хеш (для входу) і як копія, щоб учитель міг
// підказати забутий пароль. Копія буває двох видів:
//  - passwordSealed — у сейфі (services/vault.js), коли вчитель його створив: прочитати лише з майстер-фразою;
//  - passwordEnc — простий режим без сейфа: AES-256-GCM ключем PASSWORD_KEY або JWT_SECRET.
//    Якщо ключ змінився, старі записи просто не розшифруються — учителю запропонує задати новий пароль.
const key = () => crypto.createHash("sha256").update(`student-password:${config.passwordKey}`).digest();

export function encryptPassword(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}

export function decryptPassword(value) {
  if (!value) return null;
  try {
    const [iv, tag, data] = value.split(".").map((s) => Buffer.from(s, "base64"));
    const decipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

// Зберігає копію пароля учня: у сейф, якщо він є, інакше — у простому режимі.
// onlyIfMissing — під час входу: дописати копію лише тим, у кого її ще немає
// (документ має бути завантажений із +passwordEnc +passwordSealed).
export async function rememberPassword(user, plain, { onlyIfMissing = false } = {}) {
  if (user.role !== "student") {
    user.passwordEnc = undefined;
    user.passwordSealed = undefined;
    return;
  }
  try {
    if (await getVault()) {
      if (onlyIfMissing && user.passwordSealed) return;
      user.passwordSealed = await sealPassword(plain);
      user.passwordEnc = undefined;
    } else {
      if (onlyIfMissing && user.passwordEnc) return;
      user.passwordEnc = encryptPassword(plain);
    }
  } catch (e) {
    // Копія пароля — допоміжна річ: її збій не повинен ламати вхід чи реєстрацію.
    console.error("Не вдалося зберегти копію пароля:", e.message);
  }
}

// Встановлює пароль користувачеві; для учнів ще й зберігає копію для перегляду вчителем.
export async function setUserPassword(user, plain) {
  user.passwordHash = await bcrypt.hash(plain, 10);
  await rememberPassword(user, plain);
}

// Після створення сейфа: переносить копії з простого режиму в сейф і стирає їх.
export async function movePasswordsToVault() {
  const users = await User.find({ role: "student", passwordEnc: { $exists: true, $ne: null } }).select("+passwordEnc");
  let moved = 0;
  for (const user of users) {
    const plain = decryptPassword(user.passwordEnc);
    const update = { $unset: { passwordEnc: 1 } };
    if (plain !== null) {
      update.$set = { passwordSealed: await sealPassword(plain) };
      moved += 1;
    }
    await User.updateOne({ _id: user._id }, update);
  }
  // Учителі не мають копій паролів ні в якому режимі.
  await User.updateMany({ role: { $ne: "student" } }, { $unset: { passwordEnc: 1, passwordSealed: 1 } });
  return moved;
}
