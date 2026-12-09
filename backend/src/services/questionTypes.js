// Типи запитань: як зберігати відповідь учня, як рахувати бали і що показувати.
//
// single   — одна правильна відповідь із варіантів;
// multiple — кілька правильних відповідей;
// text     — учень вводить слово або число (зокрема «що виведе програма»), правильні — accepted[];
// order    — розставити варіанти в правильному порядку (варіанти зберігаються вже в правильному порядку);
// match    — відповідність: кожному варіанту (text/image) відповідає option.match;
//            варіант без text/image, але з match — зайва відповідь (дистрактор);
// program  — програма на Python: учень пише код, він виконується в браузері (Pyodide)
//            на тестах tests[]; бал — частка пройдених тестів.
//            Код виконується на пристрої учня, тож вчитель може перезапустити тести в розборі;
// scratch  — проєкт Scratch 3 (.sb3): учень завантажує файл, сервер аналізує його й перевіряє вимоги
//            requirements[]; бал — частка виконаних вимог (без вимог — повний бал за здачу).
//
// Відповідь учня в спробі (item): selected — числа (індекси варіантів), text — рядок.
//   single/multiple: індекси обраних варіантів;
//   order: індекси варіантів у порядку, який склав учень;
//   match: selected[i] — індекс варіанта, чий match учень обрав для варіанта i (−1 — не обрано);
//   program: text — код, passed[i] — чи пройдено тест i.
import { shuffle } from "./scoring.js";
import { checkRequirements } from "./scratch.js";

export const QUESTION_TYPES = ["single", "multiple", "text", "order", "match", "program", "scratch"];
export const CHOICE_TYPES = ["single", "multiple"];

export const hasLeft = (o) => Boolean((o.text || "").trim() || o.image);
const hasRight = (o) => Boolean((o.match || "").trim());

// Порівняння текстових відповідей: без зайвих пробілів, без різниці в регістрі (якщо не вимкнено),
// апострофи уніфіковано, числа порівнюються як числа (кома = крапка).
export function normalizeText(value, caseSensitive = false) {
  let s = String(value ?? "").trim().replace(/\s+/g, " ").replace(/[’ʼ`‘]/g, "'");
  if (!caseSensitive) s = s.toLowerCase();
  return s;
}
const asNumber = (s) => {
  const t = String(s).trim().replace(",", ".");
  return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? Number(t) : null;
};
export function textMatches(answer, accepted, caseSensitive = false) {
  const given = normalizeText(answer, caseSensitive);
  if (!given) return false;
  const n = asNumber(given);
  return accepted.some((a) => {
    const m = asNumber(a);
    if (n !== null && m !== null) return Math.abs(n - m) <= 1e-9 * Math.max(1, Math.abs(m));
    return normalizeText(a, caseSensitive) === given;
  });
}

// Найдовша зростаюча підпослідовність — скільки варіантів стоять у правильному взаємному порядку.
function longestIncreasing(list) {
  const tails = [];
  list.forEach((x) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = x;
  });
  return tails.length;
}

// Нова спроба: порядок показу варіантів (і правих частин для відповідності).
export function initialItem(q, shuffleOptions) {
  const indices = q.options.map((_, i) => i);
  const item = { question: q._id, selected: [], text: "", optionOrder: indices, matchOrder: [] };
  if (q.type === "order") {
    // Завжди перемішуємо, і так, щоб порядок не збігся з правильним.
    let order = shuffle(indices);
    for (let k = 0; k < 10 && indices.length > 1 && order.every((v, i) => v === i); k += 1) order = shuffle(indices);
    item.optionOrder = order;
  } else if (q.type === "match") {
    const lefts = indices.filter((i) => hasLeft(q.options[i]));
    item.optionOrder = shuffleOptions ? shuffle(lefts) : lefts;
    item.matchOrder = shuffle(indices.filter((i) => hasRight(q.options[i])));
  } else if (q.type === "text" || q.type === "program" || q.type === "scratch") {
    item.optionOrder = [];
  } else if (shuffleOptions) {
    item.optionOrder = shuffle(indices);
  }
  return item;
}

export const MAX_CODE = 20000;
const sameCode = (a, b) => String(a || "").replace(/\s+$/gm, "").trim() === String(b || "").replace(/\s+$/gm, "").trim();

// Перевіряє й приводить відповідь учня до формату item.
// value — масив чисел, рядок (text) або { code, passed } (program).
// Для scratch повертає null: файл приймає лише окремий маршрут завантаження, а не автозбереження.
export function cleanAnswer(q, value) {
  const n = q.options.length;
  if (q.type === "scratch") return null;
  if (q.type === "text") return { selected: [], text: typeof value === "string" ? value.slice(0, 500) : "" };
  if (q.type === "program") {
    const code = typeof value?.code === "string" ? value.code.slice(0, MAX_CODE) : typeof value === "string" ? value.slice(0, MAX_CODE) : "";
    const tests = q.tests?.length || 0;
    const passed = Array.isArray(value?.passed) && value.passed.length === tests ? value.passed.map((p) => p === true) : [];
    return { selected: [], text: code, passed };
  }
  const list = Array.isArray(value) ? value.map(Number) : [];
  if (q.type === "match") {
    const selected = q.options.map((o, i) => {
      const v = list[i];
      return hasLeft(o) && Number.isInteger(v) && v >= 0 && v < n && hasRight(q.options[v]) ? v : -1;
    });
    return { selected: selected.some((v) => v >= 0) ? selected : [], text: "" };
  }
  const unique = [...new Set(list)].filter((i) => Number.isInteger(i) && i >= 0 && i < n);
  if (q.type === "single") return { selected: unique.slice(0, 1), text: "" };
  return { selected: unique, text: "" };
}


export function isAnswered(q, item) {
  if (q.type === "text") return Boolean((item.text || "").trim());
  if (q.type === "program") return Boolean((item.text || "").trim()) && !sameCode(item.text, q.starter);
  if (q.type === "scratch") return Boolean(item.text);
  if (q.type === "match") return (item.selected || []).some((v) => v >= 0);
  return (item.selected || []).length > 0;
}

// Чи правильну пару обрав учень для варіанта i (однакові праві частини вважаються рівноцінними).
const matchHit = (q, i, v) => Number.isInteger(v) && v >= 0 && Boolean(q.options[v]) && normalizeText(q.options[v].match) === normalizeText(q.options[i].match);

const round = (x) => Math.round(x * 100) / 100;

// Бали за запитання. Повертає { score, points, correct }.
export function scoreQuestion(q, item) {
  const points = q.points || 1;
  const selected = item?.selected || [];
  const result = (share) => ({ score: round(Math.max(0, share) * points), points, correct: share === 1 });

  if (q.type === "text") return result(textMatches(item?.text, q.accepted || [], q.caseSensitive) ? 1 : 0);

  if (q.type === "scratch") {
    if (!item?.text || !item.meta) return result(0);
    const reqs = q.requirements || [];
    if (!reqs.length) return result(1);
    return result(checkRequirements(item.meta, reqs).filter((c) => c.passed).length / reqs.length);
  }

  if (q.type === "program") {
    const n = q.tests?.length || 0;
    if (!n || !(item?.text || "").trim()) return result(0);
    const passed = item?.passed || [];
    return result(q.tests.filter((_, i) => passed[i] === true).length / n);
  }

  if (q.type === "order") {
    const n = q.options.length;
    const valid = selected.filter((i) => Number.isInteger(i) && i >= 0 && i < n);
    if (!valid.length) return result(0);
    // Повний правильний порядок — 1; інакше частка варіантів у правильному взаємному порядку.
    return result(longestIncreasing(valid) / n);
  }

  if (q.type === "match") {
    const lefts = q.options.map((o, i) => (hasLeft(o) ? i : -1)).filter((i) => i >= 0);
    if (!lefts.length) return result(0);
    const hits = lefts.filter((i) => matchHit(q, i, selected[i])).length;
    return result(hits / lefts.length);
  }

  const chosen = [...new Set(selected.map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < q.options.length);
  const correctIdx = q.options.map((o, i) => (o.correct ? i : -1)).filter((i) => i >= 0);
  if (!correctIdx.length) return result(0);
  if (q.type === "single") return result(chosen.length === 1 && correctIdx.includes(chosen[0]) ? 1 : 0);
  // multiple — частковий бал: (правильні вибрані − неправильні вибрані) / усі правильні.
  const hits = chosen.filter((i) => correctIdx.includes(i)).length;
  return result((hits - (chosen.length - hits)) / correctIdx.length);
}

// Подання запитання для учня (або для розбору). reveal — показати правильні відповіді;
// teacher — додати еталонний розв'язок (лише для вчителя).
export function questionView(q, item, { reveal = false, teacher = false } = {}) {
  const base = {
    id: q._id,
    type: q.type,
    text: q.text,
    image: q.image,
    code: q.code || "",
    mono: Boolean(q.mono),
    points: q.points,
    selected: item.selected || [],
    answerText: item.text || ""
  };
  const opt = (i) => ({ id: i, text: q.options[i].text, image: q.options[i].image });
  if (q.type === "text") {
    base.options = [];
    if (reveal) base.accepted = q.accepted || [];
  } else if (q.type === "program") {
    base.options = [];
    base.starter = q.starter || "";
    // Тести потрібні браузеру учня, щоб перевірити програму (приховані теж — їх просто не показуємо).
    base.tests = (q.tests || []).map((t) => ({ input: t.input, output: t.output, hidden: Boolean(t.hidden) }));
    base.passed = item.passed || [];
    if (teacher) base.solution = q.solution || "";
  } else if (q.type === "scratch") {
    base.options = [];
    base.starterFile = q.starterFile || "";
    base.file = item.text || "";
    base.fileName = item.fileName || "";
    // Вимоги видно одразу: учень бачить, що вже виконано, ще до здачі.
    base.checks = checkRequirements(item.text ? item.meta : null, q.requirements || []);
    if (item.meta) base.summary = item.meta.totals;
    if (teacher && item.meta) base.sprites = item.meta.sprites;
  } else if (q.type === "match") {
    base.options = (item.optionOrder || []).filter((i) => q.options[i]).map((i) => ({
      ...opt(i),
      ...(reveal ? { correctMatch: q.options[i].match, matchCorrect: matchHit(q, i, item.selected?.[i]) } : {})
    }));
    base.matches = (item.matchOrder || []).filter((i) => q.options[i]).map((i) => ({ id: i, text: q.options[i].match }));
  } else {
    base.options = (item.optionOrder || []).filter((i) => q.options[i]).map((i) => ({
      ...opt(i),
      ...(reveal && CHOICE_TYPES.includes(q.type) ? { correct: q.options[i].correct } : {})
    }));
    if (reveal && q.type === "order") base.correctOrder = q.options.map((_, i) => i);
  }
  if (reveal) Object.assign(base, { explanation: q.explanation, score: item.score, correct: item.correct, revealed: true });
  return base;
}
