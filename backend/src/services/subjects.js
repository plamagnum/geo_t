// Предмети зберігаються в базі, а тут — їхня копія в пам'яті, щоб перевіряти ключі синхронно
// (у схемах Mongoose і Zod). Копія оновлюється після кожної зміни предметів в адмінці.
import { Subject } from "../models/Subject.js";
import { DEFAULT_SUBJECTS } from "../config.js";

let list = DEFAULT_SUBJECTS.map((s) => ({ ...s }));
let byKey = new Map(list.map((s) => [s.key, s]));

const plain = (s) => ({ key: s.key, title: s.title, short: s.short || "", color: s.color, features: [...(s.features || [])], order: s.order ?? 100 });

export async function refreshSubjects() {
  const docs = await Subject.find().sort({ order: 1, title: 1 }).lean();
  list = docs.map((d) => ({ _id: d._id, ...plain(d) }));
  byKey = new Map(list.map((s) => [s.key, s]));
  return list;
}

// Перший запуск (або оновлення зі старої версії, де предмети були в коді): створює стандартні предмети.
export async function ensureSubjects() {
  if (!(await Subject.exists({}))) {
    await Subject.insertMany(DEFAULT_SUBJECTS);
    console.log(`Створено предмети: ${DEFAULT_SUBJECTS.map((s) => s.title).join(", ")}`);
  }
  return refreshSubjects();
}

export const subjects = () => list;
export const hasSubject = (key) => byKey.has(key);
export const subjectTitle = (key) => byKey.get(key)?.title || "";
export const hasFeature = (key, feature) => Boolean(byKey.get(key)?.features.includes(feature));
// Предмет за замовчуванням для нових матеріалів — перший у списку.
export const defaultSubjectKey = () => list[0]?.key || "geography";
// Предмет завдань із контурними картами — перший предмет, у якого ввімкнено карти.
export const mapSubjectKey = () => list.find((s) => s.features.includes("maps"))?.key || defaultSubjectKey();

// Ключ із назви: транслітерація українських літер, лише латиниця, цифри й дефіс.
const TRANSLIT = {
  а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ie", ж: "zh", з: "z", и: "y", і: "i", ї: "i", й: "i",
  к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts",
  ч: "ch", ш: "sh", щ: "shch", ь: "", ю: "iu", я: "ia", "'": "", "’": "", "ʼ": ""
};
export function keyFromTitle(title) {
  const base = [...String(title).toLowerCase()].map((c) => TRANSLIT[c] ?? c).join("")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30).replace(/^[^a-z]+/, "");
  const stem = base.length >= 2 ? base : "subject";
  let key = stem;
  for (let n = 2; byKey.has(key); n += 1) key = `${stem}-${n}`;
  return key;
}
