// Запуск Python у браузері (Pyodide у Web Worker) і перевірка програм тестами.
// Pyodide завантажується один раз (~12 МБ, потім із кешу браузера).
import { ref } from "vue";

// idle → loading → ready; failed — не вдалося завантажити.
export const pythonStatus = ref("idle");
export const pythonError = ref("");

export const TEST_TIMEOUT = 5000;
export const RUN_TIMEOUT = 10000;

let worker = null;
let ready = null;
let seq = 0;
let queue = Promise.resolve();

function spawn() {
  pythonStatus.value = "loading";
  worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  const w = worker;
  ready = new Promise((resolve, reject) => {
    const onMessage = ({ data }) => {
      if (data.type === "ready") {
        w.removeEventListener("message", onMessage);
        pythonStatus.value = "ready";
        resolve();
      } else if (data.type === "failed") {
        fail(data.error);
        reject(new Error(data.error));
      }
    };
    w.addEventListener("message", onMessage);
    w.addEventListener("error", (e) => {
      fail(e.message || "помилка воркера");
      reject(new Error(e.message));
    });
  });
  ready.catch(() => {});
}

function fail(message) {
  pythonStatus.value = "failed";
  pythonError.value = message;
  worker?.terminate();
  worker = null;
}

// Почати завантаження заздалегідь (коли на сторінці є завдання з програмуванням).
export function preloadPython() {
  if (!worker) spawn();
  return ready;
}

function kill() {
  worker?.terminate();
  worker = null;
  ready = null;
}

// Один запуск. Повертає { stdout, stderr, error, errorName, timeout, ms }.
async function execute(code, stdin, { echo = false, timeout = RUN_TIMEOUT } = {}) {
  await preloadPython();
  const w = worker;
  const id = ++seq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      w.removeEventListener("message", onMessage);
      kill(); // зупиняємо нескінченний цикл; наступний запуск створить воркер заново
      resolve({ stdout: "", stderr: "", error: `Програма працює довше ${timeout / 1000} с і була зупинена. Можливо, нескінченний цикл?`, errorName: "Timeout", timeout: true, ms: timeout });
    }, timeout);
    const onMessage = ({ data }) => {
      if (data.type !== "result" || data.id !== id) return;
      clearTimeout(timer);
      w.removeEventListener("message", onMessage);
      resolve(data);
    };
    w.addEventListener("message", onMessage);
    w.postMessage({ id, code, stdin, echo });
  });
}

// Запуски виконуються по черзі (один воркер).
export function runPython(code, stdin = "", options = {}) {
  const job = queue.then(() => execute(code, stdin, options));
  queue = job.catch(() => {});
  return job;
}

// Порівняння виводу: без пробілів у кінці рядків і порожніх рядків наприкінці.
export function normalizeOutput(text) {
  const lines = String(text ?? "").replace(/\r\n?/g, "\n").split("\n").map((l) => l.replace(/\s+$/, ""));
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines.join("\n");
}
export const sameOutput = (a, b) => normalizeOutput(a) === normalizeOutput(b);

// Перевірка програми тестами: [{ input, output }] → [{ passed, stdout, error, timeout }].
export async function runTests(code, tests, onProgress) {
  const results = [];
  for (const [i, t] of tests.entries()) {
    const r = await runPython(code, t.input || "", { timeout: TEST_TIMEOUT });
    results.push({ passed: !r.error && sameOutput(r.stdout, t.output), stdout: r.stdout, error: r.error || "", errorName: r.errorName || "", timeout: Boolean(r.timeout) });
    onProgress?.(i + 1, results);
  }
  return results;
}

// Підказки до типових помилок початківців.
const HINTS = {
  SyntaxError: "Синтаксична помилка: перевірте дужки, лапки, двокрапки після if/for/while/def.",
  IndentationError: "Неправильний відступ: рядки всередині if/for/while/def мають бути зсунуті однаково (4 пробіли).",
  TabError: "Змішано табуляцію й пробіли у відступах.",
  NameError: "Невідоме ім’я: змінну не створено або в назві помилка (великі й малі літери різні).",
  TypeError: "Невідповідність типів: наприклад, рядок + число. Можливо, забули int() для input()?",
  ValueError: "Неправильне значення: наприклад, int() від тексту, який не є числом.",
  ZeroDivisionError: "Ділення на нуль.",
  IndexError: "Індекс за межами списку чи рядка.",
  KeyError: "Такого ключа немає в словнику.",
  AttributeError: "Такого методу чи властивості немає в цього об’єкта.",
  EOFError: "Програма викликала input() більше разів, ніж є рядків у вхідних даних.",
  RecursionError: "Занадто глибока рекурсія — можливо, функція викликає себе без зупинки.",
  ModuleNotFoundError: "Такого модуля немає у браузерному Python."
};
export const errorHint = (name) => HINTS[name] || "";
