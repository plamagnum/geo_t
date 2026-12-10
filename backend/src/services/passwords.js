import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { config } from "../config.js";

// Паролі учнів зберігаються двічі: як bcrypt-хеш (для входу) і зашифровано AES-256-GCM,
// щоб учитель міг підглянути забутий пароль. Ключ — PASSWORD_KEY або, якщо його немає, JWT_SECRET.
// Якщо ключ змінився, старі записи просто не розшифруються — учителю запропонує задати новий пароль.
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

// Встановлює пароль користувачеві; для учнів ще й зберігає копію для перегляду вчителем.
export async function setUserPassword(user, plain) {
  user.passwordHash = await bcrypt.hash(plain, 10);
  user.passwordEnc = user.role === "student" ? encryptPassword(plain) : undefined;
}
