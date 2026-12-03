import bcrypt from "bcryptjs";
import { User } from "./models/index.js";
import { config } from "./config.js";

// Створює обліковий запис вчителя під час першого запуску.
export async function ensureAdmin() {
  if (await User.exists({ role: "admin" })) return null;
  if (!config.adminPassword) throw new Error("Задайте ADMIN_PASSWORD для створення першого адміністратора");
  const admin = await User.create({
    name: config.adminName,
    login: config.adminLogin,
    passwordHash: await bcrypt.hash(config.adminPassword, 10),
    role: "admin"
  });
  console.log(`Створено адміністратора «${admin.login}». Змініть пароль після входу.`);
  return admin;
}
