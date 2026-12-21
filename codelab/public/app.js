// Майстерня коду: курси (Python, HTML, JavaScript), рівні з полями для фрагментів.
// Python — Pyodide у Web Worker з покроковим показом сцени; HTML і JS — сторінка в iframe-пісочниці.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = {
  user: null,
  levels: [],
  courses: [],
  course: 'python',
  progress: {},
  current: 0,
  drafts: {}, // levelId → [фрагменти]
  playing: null,
  preview: {}, // levelId → змінні до запуску
  teacher: null,
};

function toast(text, isError = false) {
  const el = $('toast');
  el.textContent = text;
  el.classList.toggle('error', isError);
  el.classList.remove('hidden');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), 3200);
}

async function api(path, options = {}) {
  const res = await fetch(`api/${path}`, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Помилка ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

// ==================== Python (Pyodide у Web Worker) ====================

const RUN_TIMEOUT = 4000;
let worker = null;
let workerReady = null;
let seq = 0;

function setPythonStatus(text) {
  $('python-status').textContent = text;
}

function spawnWorker() {
  worker = new Worker('worker.js', { type: 'module' });
  const w = worker;
  setPythonStatus('⏳ Завантажуємо Python (перший раз ~12 МБ, далі з кешу)…');
  workerReady = new Promise((resolve, reject) => {
    const onMessage = ({ data }) => {
      if (data.type === 'ready') {
        w.removeEventListener('message', onMessage);
        setPythonStatus('');
        resolve();
      } else if (data.type === 'failed') {
        setPythonStatus(`Не вдалося завантажити Python: ${data.error}`);
        reject(new Error(data.error));
      }
    };
    w.addEventListener('message', onMessage);
    w.addEventListener('error', (e) => reject(new Error(e.message || 'помилка воркера')));
  });
  workerReady.catch(() => {});
  w.postMessage({ type: 'init', base: new URL(self.PYODIDE_PATH, window.location.href).href });
}

function killWorker() {
  worker?.terminate();
  worker = null;
  workerReady = null;
}

async function runPython(code, watch, checks) {
  if (!worker) spawnWorker();
  await workerReady;
  const w = worker;
  const id = ++seq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      w.removeEventListener('message', onMessage);
      killWorker();
      resolve({ stdout: '', error: `Програма працює довше ${RUN_TIMEOUT / 1000} с і була зупинена. Можливо, нескінченний цикл?`, errorName: 'Timeout', steps: [], checks: [] });
    }, RUN_TIMEOUT);
    const onMessage = ({ data }) => {
      if (data.type !== 'result' || data.id !== id) return;
      clearTimeout(timer);
      w.removeEventListener('message', onMessage);
      resolve(data);
    };
    w.addEventListener('message', onMessage);
    w.postMessage({ id, code, watch, checks });
  });
}

const HINTS = {
  SyntaxError: 'Синтаксична помилка: перевірте дужки, лапки й коми.',
  IndentationError: 'Неправильний відступ.',
  NameError: 'Невідоме ім’я: змінної немає або в назві помилка (великі й малі літери різні). Текст беріть у лапки.',
  TypeError: 'Невідповідність типів: наприклад, індекс має бути цілим числом.',
  IndexError: 'Індекс за межами списку. Нумерація починається з 0, останній індекс — довжина мінус 1.',
  AttributeError: 'Такого методу в списку немає — перевірте назву.',
  ValueError: 'Неправильне значення.',
  Timeout: '',
};

const HINTS_JS = {
  SyntaxError: 'Синтаксична помилка: перевірте дужки, лапки, крапки й коми.',
  ReferenceError: 'Невідоме ім’я: змінної чи функції з такою назвою немає (великі й малі літери різні). Текст беріть у лапки.',
  TypeError: 'Так не можна: наприклад, такого методу немає (у масивів — push, а не append) або елемент не знайдено (null).',
  RangeError: '',
  Timeout: '',
};

// ==================== HTML і JavaScript (сторінка в iframe-пісочниці) ====================

const web = { frame: null, runId: null, resolve: null, timer: null, seq: 0 };

window.addEventListener('message', (e) => {
  if (!web.frame || e.source !== web.frame.contentWindow || !e.data) return;
  if (e.data.__codelabLink && e.data.__codelabLink === web.runId) {
    toast(`Посилання веде на ${e.data.href} — у грі сторінки не відкриваються.`);
  } else if (e.data.__codelab === web.runId && web.resolve) {
    const resolve = web.resolve;
    web.resolve = null;
    clearTimeout(web.timer);
    resolve(e.data.result);
  }
});

function cancelWeb() {
  if (web.resolve) web.resolve(null);
  web.resolve = null;
  clearTimeout(web.timer);
}

function browserScene(lv) {
  $('scene').className = 'scene browser-scene';
  $('scene').innerHTML = `
    <div class="browser-bar"><span class="browser-dots">●●●</span>
      <span id="browser-tab" class="browser-tab">${esc(lv.pageTitle || 'Моя сторінка')}</span>
      <span class="browser-address">${lv.lang === 'js' ? 'index.html + script.js' : 'index.html'}</span></div>
    <div id="browser-holder"></div>
    <div class="browser-hint">Це справжня сторінка: її можна прокручувати${lv.lang === 'js' ? ' й натискати кнопки' : ''}.</div>`;
}

// Відкриває сторінку рівня в новому iframe і чекає на результат перевірок (або null, якщо скасовано).
function runWeb(lv, fragments, { preview = false } = {}) {
  cancelWeb();
  if (!$('browser-holder')) browserScene(lv);
  const runId = `r${++web.seq}`;
  const frame = document.createElement('iframe');
  frame.className = 'browser-frame';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.title = 'Сторінка з вашим кодом';
  return new Promise((resolve) => {
    web.runId = runId;
    web.frame = frame;
    web.resolve = resolve;
    web.timer = setTimeout(() => {
      if (web.resolve !== resolve) return;
      web.resolve = null;
      resolve({ logs: [], errors: [{ name: 'Timeout', message: `Сторінка не відповіла за ${RUN_TIMEOUT / 1000} с — можливо, нескінченний цикл?`, line: null }], checks: [], vars: {}, title: '' });
    }, RUN_TIMEOUT);
    frame.srcdoc = CodeWeb.buildPage(lv, fragments, { runId, preview, origin: window.location.origin });
    $('browser-holder').replaceChildren(frame);
  });
}

// ==================== Код рівня з полями ====================

// Підсвітка коду: регулярний вираз з групами й клас для кожної групи.
function makeHighlighter(re, classes) {
  return (text) => {
    let out = '';
    let last = 0;
    text.replace(re, (...args) => {
      const m = args[0];
      const at = args[args.length - 2];
      const group = args.slice(1, args.length - 2).findIndex((g) => g !== undefined);
      out += esc(text.slice(last, at));
      out += `<span class="${classes[group] || ''}">${esc(m)}</span>`;
      last = at + m.length;
      return m;
    });
    return out + esc(text.slice(last));
  };
}

const HIGHLIGHT = {
  python: makeHighlighter(
    /(#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\b(def|return|for|in|if|else|elif|while|del|not|and|or|True|False|None|pass|lambda)\b|\b(print|len|range|list|str|sorted|isinstance|append|insert|pop|sort)\b|\b(\d+)\b/g,
    ['tk-com', 'tk-str', 'tk-kw', 'tk-fn', 'tk-num'],
  ),
  js: makeHighlighter(
    /(\/\/.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(const|let|var|function|return|if|else|for|while|of|in|new|true|false|null|undefined|typeof)\b|\b(console|document|log|querySelector|addEventListener|push|map|join|includes)\b|\b(\d+(?:\.\d+)?)\b/g,
    ['tk-com', 'tk-str', 'tk-kw', 'tk-fn', 'tk-num'],
  ),
  html: makeHighlighter(
    /(<!--.*?-->)|(<\/?[a-zA-Z][\w-]*|\/?>)|("[^"]*")|\b([a-zA-Z-]+)(?==|:\s)/g,
    ['tk-com', 'tk-tag', 'tk-str', 'tk-attr'],
  ),
};

function courseOf(key) {
  return state.courses.find((c) => c.key === key) || { key, title: key, icon: '', file: '' };
}

function courseLevels(key = state.course) {
  return state.levels.filter((l) => l.lang === key);
}

function level() {
  return state.levels[state.current];
}

function fragmentsOf(lv) {
  if (!state.drafts[lv.id]) {
    const saved = state.progress[lv.id]?.lastFragments;
    state.drafts[lv.id] = saved && saved.length === lv.blanks ? [...saved] : Array(lv.blanks).fill('');
  }
  return state.drafts[lv.id];
}

function renderCode() {
  const lv = level();
  const fragments = fragmentsOf(lv);
  let blank = 0;
  $('code').innerHTML = lv.code.split('\n').map((line, i) => {
    const parts = line.split(CodeCore.BLANK);
    const highlight = HIGHLIGHT[lv.lang] || esc;
    const html = parts.map((p, j) => {
      let s = highlight(p);
      if (j < parts.length - 1) {
        const value = fragments[blank] || '';
        s += `<input class="blank" data-blank="${blank}" value="${esc(value)}" size="${Math.max(8, value.length + 2)}" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="Пропуск ${blank + 1}" />`;
        blank += 1;
      }
      return s;
    }).join('');
    return `<div class="line" data-line="${i + 1}"><span class="ln">${i + 1}</span><span class="src">${html || ' '}</span></div>`;
  }).join('');
  $('code').querySelectorAll('input.blank').forEach((input) => {
    input.addEventListener('input', () => {
      fragmentsOf(lv)[Number(input.dataset.blank)] = input.value;
      input.size = Math.max(8, input.value.length + 2);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        runLevel();
      }
    });
  });
}

function highlightLine(n) {
  $('code').querySelectorAll('.line').forEach((el) => el.classList.toggle('active', Number(el.dataset.line) === n));
}

function renderVars(step, prevStep) {
  const lv = level();
  const text = step?.text || {};
  const before = prevStep?.text || {};
  $('vars').innerHTML = (lv.watch || []).map((name) => {
    const has = Object.prototype.hasOwnProperty.call(text, name);
    const changed = has && prevStep && before[name] !== text[name];
    return `<div class="var${changed ? ' changed' : ''}${has ? '' : ' absent'}"><span class="var-name">${esc(name)}</span> = <span class="var-value">${has ? esc(text[name]) : '<i>ще немає</i>'}</span></div>`;
  }).join('');
}

function showMessage(kind, html) {
  const el = $('message');
  el.className = `message ${kind}`;
  el.innerHTML = html;
}

function hideMessage() {
  $('message').className = 'message hidden';
}

// ==================== Рівні ====================

function starsHtml(n, max = 3) {
  return `<span class="stars">${'★'.repeat(n)}<span class="off">${'★'.repeat(max - n)}</span></span>`;
}

function renderCourseTabs() {
  $('course-tabs').innerHTML = state.courses.map((c) => {
    const list = courseLevels(c.key);
    const solved = list.filter((l) => state.progress[l.id]?.solved).length;
    return `<button class="course-tab${c.key === state.course ? ' active' : ''}" type="button" role="tab" aria-selected="${c.key === state.course}" data-course="${esc(c.key)}">
      <b>${esc(c.icon)}</b>${esc(c.title)}<span class="small">${solved} / ${list.length}</span></button>`;
  }).join('');
  $('course-tabs').querySelectorAll('.course-tab').forEach((btn) => {
    btn.addEventListener('click', () => switchCourse(btn.dataset.course));
  });
}

function switchCourse(key) {
  if (key === state.course) return;
  const list = courseLevels(key);
  if (!list.length) return;
  const saved = localStorage.getItem(`codelab_level_${key}`);
  const target = list.find((l) => l.id === saved) || list.find((l) => !state.progress[l.id]?.solved) || list[0];
  openLevel(state.levels.indexOf(target));
}

function renderLevelList() {
  const list = courseLevels();
  const total = list.reduce((s, l) => s + (state.progress[l.id]?.stars || 0), 0);
  $('stars-total').textContent = `★ ${total} / ${list.length * 3}`;
  renderCourseTabs();
  $('level-list').innerHTML = list.map((lv, n) => {
    const i = state.levels.indexOf(lv);
    const p = state.progress[lv.id];
    return `<li class="level-item${i === state.current ? ' active' : ''}${p?.solved ? ' solved' : ''}" data-index="${i}">
      <div class="level-num">${p?.solved ? '✓' : n + 1}</div>
      <div class="level-info"><div class="level-name">${esc(lv.title)}</div><div class="muted small">${esc(lv.topic)}</div></div>
      <div>${p?.solved ? starsHtml(p.stars) : p?.attempts ? `<span class="muted small">${p.attempts} спр.</span>` : ''}</div>
    </li>`;
  }).join('');
  $('level-list').querySelectorAll('.level-item').forEach((li) => {
    li.addEventListener('click', () => openLevel(Number(li.dataset.index)));
  });
}

async function openLevel(index) {
  stopPlaying();
  cancelWeb();
  state.current = Math.max(0, Math.min(index, state.levels.length - 1));
  const lv = level();
  state.course = lv.lang;
  localStorage.setItem('codelab_level', lv.id);
  localStorage.setItem(`codelab_level_${lv.lang}`, lv.id);
  renderLevelList();
  const number = courseLevels().indexOf(lv) + 1;
  $('level-topic').textContent = `${courseOf(lv.lang).icon} Рівень ${number} • ${lv.topic}`;
  $('code-file').textContent = courseOf(lv.lang).file;
  const isWeb = lv.lang !== 'python';
  const hasVars = (lv.watch || []).length > 0;
  $('side-box').classList.toggle('hidden', lv.lang === 'html');
  $('work').classList.toggle('single', lv.lang === 'html');
  $('vars-title').classList.toggle('hidden', !hasVars);
  $('vars').classList.toggle('hidden', !hasVars);
  $('output-title').textContent = lv.lang === 'js' ? 'Консоль (console.log)' : 'Вивід';
  $('python-status').classList.toggle('hidden', isWeb);
  $('levels-note').textContent = isWeb ? 'Сторінка відкривається в ізольованому вікні прямо у вашому браузері.' : 'Python виконується прямо у вашому браузері.';
  $('level-title').textContent = lv.title;
  $('level-story').textContent = lv.story;
  $('level-goal').textContent = lv.goal;
  const p = state.progress[lv.id];
  $('level-stars').innerHTML = p?.solved ? starsHtml(p.stars) : '';
  $('btn-solution').classList.toggle('hidden', !lv.solution);
  $('output').textContent = '';
  hideMessage();
  renderCode();
  highlightLine(null);
  await showPreview(lv);
}

// Сцена до запуску: що є в програмі до пропусків.
async function showPreview(lv) {
  if (lv.lang !== 'python') {
    browserScene(lv);
    renderVars(null);
    const r = await runWeb(lv, null, { preview: true });
    if (r && level() === lv && $('browser-tab')) $('browser-tab').textContent = r.title || lv.pageTitle || '';
    return;
  }
  $('scene').className = 'scene';
  if (!state.preview[lv.id]) {
    Scenes.render($('scene'), lv, { vars: {}, phase: 'idle' });
    renderVars(null);
    try {
      const r = await runPython(CodeCore.previewCode(lv), lv.watch, []);
      state.preview[lv.id] = r.steps?.length ? r.steps[r.steps.length - 1] : { vars: {}, text: {} };
    } catch (err) {
      state.preview[lv.id] = { vars: {}, text: {} };
    }
  }
  if (level() !== lv || state.playing) return;
  const step = state.preview[lv.id];
  Scenes.render($('scene'), lv, { vars: step.vars, phase: 'idle' });
  renderVars(step);
}

// ==================== Запуск і перевірка ====================

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function stopPlaying() {
  if (state.playing) state.playing.stopped = true;
  state.playing = null;
  $('btn-skip').classList.add('hidden');
  $('btn-run').disabled = false;
}

async function playSteps(lv, steps, token) {
  const delay = Math.max(150, Math.min(700, 4500 / Math.max(1, steps.length)));
  for (let i = 0; i < steps.length; i += 1) {
    if (token.stopped || token.skip) break;
    const step = steps[i];
    highlightLine(step.line);
    Scenes.render($('scene'), lv, { vars: step.vars, prev: steps[i - 1]?.vars, phase: 'play' });
    renderVars(step, steps[i - 1]);
    await sleep(delay);
  }
}

async function runLevel() {
  const lv = level();
  if (state.playing) return;
  const fragments = fragmentsOf(lv).map((f) => f.trim());
  const problem = CodeCore.fragmentError(lv, fragments);
  if (problem) {
    showMessage('warn', `✋ ${esc(problem)}`);
    return;
  }
  hideMessage();
  const token = { stopped: false, skip: false };
  state.playing = token;
  $('btn-run').disabled = true;
  $('output').textContent = '';
  const ok = lv.lang === 'python' ? await runPythonLevel(lv, fragments, token) : await runWebLevel(lv, fragments, token);
  if (ok == null) return;
  stopPlaying();
  await saveAttempt(lv, fragments, ok);
}

async function runWebLevel(lv, fragments, token) {
  highlightLine(null);
  const result = await runWeb(lv, fragments);
  if (!result || token.stopped) return null;
  const logs = result.logs || [];
  $('output').textContent = logs.join('\n');
  renderVars({ text: result.vars || {} });
  if ($('browser-tab')) $('browser-tab').textContent = result.title || lv.pageTitle || '';
  const failed = (result.checks || []).findIndex((c) => !c.ok);
  const error = result.errors?.[0];
  const ok = !error && result.checks?.length > 0 && failed < 0;
  $('scene').classList.toggle('success', ok);
  $('scene').classList.toggle('fail', !ok);
  if (error) {
    const hint = HINTS_JS[error.name];
    const where = error.line ? `рядок ${error.line}: ` : '';
    $('output').textContent = `${logs.length ? `${logs.join('\n')}\n` : ''}${error.name}: ${where}${error.message}`;
    if (error.line) highlightLine(error.line);
    const title = error.name === 'Timeout' ? esc(error.message) : `Помилка JavaScript (${esc(error.name)})${error.line ? `, рядок ${error.line}` : ''}`;
    showMessage('error', `<b>${title}</b>${hint ? `<div>${esc(hint)}</div>` : ''}${error.name !== 'Timeout' ? `<div class="muted small">${esc(error.message)}</div>` : ''}`);
  } else if (!ok) {
    const check = result.checks[failed];
    showMessage('error', `❌ ${esc(lv.checks[failed]?.fail || 'Ще не те.')}${check?.error ? `<div class="muted small">${esc(check.error)}</div>` : ''}`);
  } else {
    showMessage('success', lv.lang === 'html' ? '✅ Сторінка виглядає як треба!' : '✅ Скрипт працює правильно!');
  }
  return ok;
}

async function runPythonLevel(lv, fragments, token) {
  $('btn-skip').classList.remove('hidden');
  let result;
  try {
    result = await runPython(CodeCore.fillBlanks(lv.code, fragments), lv.watch, lv.checks.map((c) => c.expr));
  } catch (err) {
    stopPlaying();
    showMessage('error', `Не вдалося запустити Python: ${esc(err.message)}`);
    return null;
  }
  if (token.stopped) return null;

  await playSteps(lv, result.steps || [], token);
  if (token.stopped) return null;
  const steps = result.steps || [];
  const last = steps[steps.length - 1] || { vars: {}, text: {} };
  highlightLine(null);
  renderVars(last, steps[steps.length - 2]);
  $('output').textContent = result.stdout || '';

  const failed = (result.checks || []).findIndex((c) => !c.ok);
  const ok = !result.error && result.checks?.length && failed < 0;
  Scenes.render($('scene'), lv, { vars: last.vars, prev: steps[steps.length - 2]?.vars, phase: ok ? 'success' : 'fail' });

  if (result.error) {
    const hint = HINTS[result.errorName];
    $('output').textContent = `${result.stdout || ''}${result.error}`;
    showMessage('error', `<b>Помилка Python (${esc(result.errorName)})</b>${hint ? `<div>${esc(hint)}</div>` : ''}`);
  } else if (!ok) {
    const check = result.checks[failed];
    showMessage('error', `❌ ${esc(lv.checks[failed]?.fail || 'Ще не те.')}${check?.error ? `<div class="muted small">${esc(check.error)}</div>` : ''}`);
  } else {
    showMessage('success', '✅ Програма працює правильно!');
  }
  return Boolean(ok);
}

async function saveAttempt(lv, fragments, ok) {
  try {
    const saved = await api(`levels/${encodeURIComponent(lv.id)}/attempt`, { method: 'POST', body: JSON.stringify({ fragments, ok: Boolean(ok) }) });
    state.progress[lv.id] = saved.progress;
    renderLevelList();
    $('level-stars').innerHTML = saved.progress.solved ? starsHtml(saved.progress.stars) : '';
    if (ok) showWin(lv, saved.progress, saved.firstSolve);
  } catch (err) {
    if (ok) showWin(lv, { stars: 0 }, false);
    toast(err.message, true);
  }
}

function attemptsWord(n) {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return 'спробу';
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return 'спроби';
  return 'спроб';
}

function showWin(lv, progress, first) {
  $('win-title').textContent = `«${lv.title}» — готово!`;
  $('win-stars').innerHTML = progress.stars ? starsHtml(progress.stars) : '';
  $('win-text').textContent = first
    ? (progress.stars === 3 ? 'З першої спроби — чудово!' : `Розв'язано за ${progress.attempts} ${attemptsWord(progress.attempts)}.`)
    : 'Ви вже розв\'язували цей рівень — зірки збережено.';
  const list = courseLevels(lv.lang);
  const hasNext = list.indexOf(lv) < list.length - 1;
  $('btn-win-next').textContent = hasNext ? 'Наступний рівень →' : 'Курс пройдено 🏆';
  $('btn-win-next').disabled = !hasNext;
  $('win').classList.remove('hidden');
}

$('btn-run').addEventListener('click', runLevel);
$('btn-skip').addEventListener('click', () => {
  if (state.playing) state.playing.skip = true;
});
$('btn-hint').addEventListener('click', () => showMessage('info', `💡 ${esc(level().hint)}`));
$('btn-reset').addEventListener('click', () => {
  const lv = level();
  stopPlaying();
  cancelWeb();
  state.drafts[lv.id] = Array(lv.blanks).fill('');
  renderCode();
  hideMessage();
  $('output').textContent = '';
  showPreview(lv);
});
$('btn-solution').addEventListener('click', () => {
  const lv = level();
  if (!lv.solution) return;
  state.drafts[lv.id] = [...lv.solution];
  renderCode();
  showMessage('info', '👁 Розв\'язок вписано (бачите лише ви як учитель). Спроби вчителя теж рахуються.');
});
$('btn-win-stay').addEventListener('click', () => $('win').classList.add('hidden'));
$('btn-win-next').addEventListener('click', () => {
  $('win').classList.add('hidden');
  const list = courseLevels(level().lang);
  const next = list[list.indexOf(level()) + 1];
  if (next) openLevel(state.levels.indexOf(next));
});

// ==================== Учитель: прогрес учнів ====================

function classKey(c) {
  return `${c.grade}|${c.classLetter || ''}`;
}

async function loadTeacher() {
  const [grade, letter] = ($('teacher-class').value || '').split('|');
  const q = grade ? `?grade=${encodeURIComponent(grade)}${letter ? `&classLetter=${encodeURIComponent(letter)}` : ''}` : '';
  const data = await api(`teacher/progress${q}`);
  if (!$('teacher-class').options.length || !state.teacher) {
    $('teacher-class').innerHTML = `<option value="">Усі класи</option>${data.classes.map((c) => `<option value="${esc(classKey(c))}">${esc(c.grade)}${esc(c.classLetter || '')} клас</option>`).join('')}`;
    $('teacher-course').innerHTML = data.courses.map((c) => `<option value="${esc(c.key)}">${esc(c.icon)} ${esc(c.title)}</option>`).join('');
    $('teacher-course').value = state.course;
  }
  state.teacher = data;
  renderTeacher();
}

function renderTeacher() {
  const data = state.teacher;
  const course = $('teacher-course').value || 'python';
  const levels = data.levels.filter((l) => l.lang === course);
  const students = data.students
    .map((s) => {
      const mine = levels.map((l) => s.levels[l.id]).filter(Boolean);
      return { ...s, solved: mine.filter((p) => p.solved).length, stars: mine.reduce((n, p) => n + (p.stars || 0), 0), played: mine.length };
    })
    .filter((s) => s.played > 0);
  $('teacher-thead').innerHTML = `<tr><th>Учень</th><th>Клас</th>${levels.map((l, i) => `<th title="${esc(l.title)}">${i + 1}</th>`).join('')}<th>Рівнів</th><th>★</th></tr>`;
  $('teacher-tbody').innerHTML = students.length
    ? students.map((s) => `<tr>
        <td>${esc(s.name)}</td><td>${s.grade ? `${esc(s.grade)}${esc(s.classLetter || '')}` : '—'}</td>
        ${levels.map((l) => {
          const p = s.levels[l.id];
          const title = p?.lastFragments?.length ? `Останній код: ${p.lastFragments.join(' | ')}` : '';
          if (!p) return '<td class="muted">—</td>';
          return `<td title="${esc(title)}">${p.solved ? starsHtml(p.stars) : `<span class="muted">${p.attempts} спр.</span>`}</td>`;
        }).join('')}
        <td>${s.solved} / ${levels.length}</td><td>${s.stars}</td></tr>`).join('')
    : `<tr><td colspan="${levels.length + 4}" class="muted">У цьому курсі ще ніхто не грав.</td></tr>`;
}

function showScreen(name) {
  ['login', 'game', 'teacher'].forEach((s) => $(`screen-${s}`).classList.toggle('hidden', s !== name));
}

$('btn-teacher').addEventListener('click', async () => {
  try {
    await loadTeacher();
    showScreen('teacher');
  } catch (err) {
    toast(err.message, true);
  }
});
$('teacher-class').addEventListener('change', () => loadTeacher().catch((err) => toast(err.message, true)));
$('teacher-course').addEventListener('change', () => renderTeacher());
$('btn-teacher-back').addEventListener('click', () => showScreen('game'));

// ==================== Старт ====================

async function boot() {
  try {
    const data = await api('state');
    state.user = data.user;
    state.levels = data.levels;
    state.courses = data.courses || [];
    state.progress = data.progress || {};
    $('site-link').href = data.siteUrl || '/';
    $('user-pill').textContent = `${data.user.name}${data.user.grade ? ` • ${data.user.grade}${data.user.classLetter || ''}` : ''}`;
    $('user-pill').classList.remove('hidden');
    $('btn-teacher').classList.toggle('hidden', data.user.role !== 'admin');
    showScreen('game');
    const saved = localStorage.getItem('codelab_level');
    const firstUnsolved = courseLevels('python').findIndex((l) => !state.progress[l.id]?.solved);
    const index = state.levels.findIndex((l) => l.id === saved);
    await openLevel(index >= 0 ? index : Math.max(0, firstUnsolved));
  } catch (err) {
    if (err.status === 401) {
      const next = encodeURIComponent(window.location.pathname);
      $('login-link').href = `${err.data?.loginUrl || '/login'}?next=${next}`;
      showScreen('login');
    } else {
      showScreen('login');
      toast(err.message, true);
    }
  }
}

boot();
