// Рівні майстерні. Кожен рівень — готова програма з пропусками «___»: учень вписує фрагменти,
// програма запускається в браузері учня, а перевірки кажуть, чи вийшло.
//
// Курси (поле lang): python (Pyodide у Web Worker), html (сторінка в iframe), js (сторінка + скрипт в iframe).
// Рівні кожного курсу — у src/levels/<курс>.js; порядок у файлі — порядок у грі.
//
// Спільні поля:
//  id        — незмінний ключ (за ним зберігається прогрес);
//  title, topic, story, goal, hint — тексти для учня;
//  code      — програма; кожне «___» — поле для фрагмента учня (по порядку, один рядок);
//  solution  — правильні фрагменти (бачить лише вчитель; ними ж перевіряються тести);
//  checks    — вирази, які мають бути істинними після запуску, і що сказати, якщо ні;
//  require / forbid — регулярні вирази для вписаних фрагментів ({ pattern, flags?, fail });
//  preview   — чим заповнити пропуски для показу до запуску.
//
// Python:
//  watch     — змінні для сцени й панелі «Змінні» (записуються після кожного рядка);
//  scene     — як намалювати змінні (train, route, boxes, grid, counter, bars, gate);
//  checks    — вирази Python; без preview до запуску виконуються рядки до першого пропуску.
//
// HTML:
//  code      — вміст <body> (можна з <style>); pageTitle — заголовок вкладки;
//  checks    — вирази JavaScript над сторінкою учня. Помічники: $(селектор), $$(селектор),
//              text(селектор) — текст без зайвих пробілів, css(селектор, властивість) — обчислений стиль,
//              sameColor(селектор, властивість, колір) — чи збігається колір (будь-який запис кольору).
//
// JavaScript:
//  page      — HTML сторінки (незмінний), code — скрипт учня, що виконується на ній;
//  watch     — глобальні змінні, які показати після запуску;
//  checks    — вирази JavaScript; бачать змінні скрипту, ті самі помічники й logs (рядки console.log).

const PYTHON = require('./levels/python');
const HTML = require('./levels/html');
const JS = require('./levels/js');

const COURSES = [
  { key: 'python', title: 'Python', icon: '🐍', file: 'main.py' },
  { key: 'html', title: 'HTML і CSS', icon: '🌐', file: 'index.html' },
  { key: 'js', title: 'JavaScript', icon: '⚡', file: 'script.js' },
];

const LEVELS = [
  ...PYTHON.map((l) => ({ lang: 'python', ...l })),
  ...HTML.map((l) => ({ lang: 'html', ...l })),
  ...JS.map((l) => ({ lang: 'js', ...l })),
];

const BLANK = '___';

function blanksIn(code) {
  return code.split(BLANK).length - 1;
}

// Для учня — без розв'язку.
function publicLevel(level, { withSolution = false } = {}) {
  const { solution, ...rest } = level;
  return { ...rest, blanks: blanksIn(level.code), ...(withSolution ? { solution } : {}) };
}

const byId = new Map(LEVELS.map((l) => [l.id, l]));

module.exports = { LEVELS, COURSES, BLANK, blanksIn, publicLevel, byId };
