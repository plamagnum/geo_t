// 12-бальна шкала: 0 % → 1, 100 % → 12.
export function toMark(percent) {
  if (!(percent >= 0)) return null;
  return Math.min(12, Math.max(1, Math.round(percent / 100 * 12)));
}

export function shuffle(array, random = Math.random) {
  const a = [...array];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export { scoreQuestion } from "./questionTypes.js";
