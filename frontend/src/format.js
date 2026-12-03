const tz = undefined;

export function dateTime(value) {
  if (!value) return "—";
  return new Date(value).toLocaleString("uk-UA", { timeZone: tz, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function date(value) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString("uk-UA", { timeZone: tz, day: "2-digit", month: "2-digit", year: "numeric" });
}

// Для <input type="datetime-local">.
export function toLocalInput(value) {
  if (!value) return "";
  const d = new Date(value);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function duration(seconds) {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m >= 60) return `${Math.floor(m / 60)} год ${m % 60} хв`;
  return m ? `${m}:${String(rest).padStart(2, "0")}` : `${rest} с`;
}

export function timerLabel(timer) {
  if (!timer || timer.mode === "off") return "без обмеження часу";
  if (timer.mode === "total") return `${Math.round(timer.seconds / 60)} хв на тест`;
  return `${timer.seconds} с на запитання`;
}

export const STATUS = {
  in_progress: { label: "Виконується", cls: "badge-progress" },
  submitted: { label: "На перевірці", cls: "badge-wait" },
  checked: { label: "Перевірено", cls: "badge-ok" },
  returned: { label: "На доопрацювання", cls: "badge-bad" }
};

export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return many;
  if (b > 1 && b < 5) return few;
  if (b === 1) return one;
  return many;
}

export function markClass(mark) {
  if (mark === null || mark === undefined) return "";
  if (mark >= 10) return "mark-high";
  if (mark >= 7) return "mark-good";
  if (mark >= 4) return "mark-mid";
  return "mark-low";
}
