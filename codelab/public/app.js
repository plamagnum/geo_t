// Python-майстерня: рівні, поля для фрагментів, запуск у Pyodide, покроковий показ сцени.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const state = {
  user: null,
  levels: [],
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

// ==================== Код рівня з полями ====================

const TOKEN = /(#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|\b(def|return|for|in|if|else|elif|while|del|not|and|or|True|False|None|pass|lambda)\b|\b(print|len|range|list|isinstance|append)\b|\b(\d+)\b/g;

function highlight(text) {
  let out = '';
  let last = 0;
  text.replace(TOKEN, (m, comment, str, kw, fn, num, at) => {
    out += esc(text.slice(last, at));
    const cls = comment ? 'tk-com' : str ? 'tk-str' : kw ? 'tk-kw' : fn ? 'tk-fn' : 'tk-num';
    out += `<span class="${cls}">${esc(m)}</span>`;
    last = at + m.length;
    return m;
  });
  return out + esc(text.slice(last));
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
  $('vars').innerHTML = lv.watch.map((name) => {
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

function renderLevelList() {
  const total = Object.values(state.progress).reduce((s, p) => s + (p.stars || 0), 0);
  $('stars-total').textContent = `★ ${total} / ${state.levels.length * 3}`;
  $('level-list').innerHTML = state.levels.map((lv, i) => {
    const p = state.progress[lv.id];
    return `<li class="level-item${i === state.current ? ' active' : ''}${p?.solved ? ' solved' : ''}" data-index="${i}">
      <div class="level-num">${p?.solved ? '✓' : i + 1}</div>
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
  state.current = Math.max(0, Math.min(index, state.levels.length - 1));
  const lv = level();
  localStorage.setItem('codelab_level', lv.id);
  renderLevelList();
  $('level-topic').textContent = `Рівень ${state.current + 1} • ${lv.topic}`;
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
  $('btn-skip').classList.remove('hidden');
  $('output').textContent = '';

  let result;
  try {
    result = await runPython(CodeCore.fillBlanks(lv.code, fragments), lv.watch, lv.checks.map((c) => c.expr));
  } catch (err) {
    stopPlaying();
    showMessage('error', `Не вдалося запустити Python: ${esc(err.message)}`);
    return;
  }
  if (token.stopped) return;

  await playSteps(lv, result.steps || [], token);
  if (token.stopped) return;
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

  stopPlaying();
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
  const hasNext = state.current < state.levels.length - 1;
  $('btn-win-next').textContent = hasNext ? 'Наступний рівень →' : 'Усі рівні пройдено 🏆';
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
  openLevel(state.current + 1);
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
  }
  state.teacher = data;
  $('teacher-thead').innerHTML = `<tr><th>Учень</th><th>Клас</th>${data.levels.map((l, i) => `<th title="${esc(l.title)}">${i + 1}</th>`).join('')}<th>Рівнів</th><th>★</th></tr>`;
  $('teacher-tbody').innerHTML = data.students.length
    ? data.students.map((s) => `<tr>
        <td>${esc(s.name)}</td><td>${s.grade ? `${esc(s.grade)}${esc(s.classLetter || '')}` : '—'}</td>
        ${data.levels.map((l) => {
          const p = s.levels[l.id];
          const title = p?.lastFragments?.length ? `Останній код: ${p.lastFragments.join(' | ')}` : '';
          if (!p) return '<td class="muted">—</td>';
          return `<td title="${esc(title)}">${p.solved ? starsHtml(p.stars) : `<span class="muted">${p.attempts} спр.</span>`}</td>`;
        }).join('')}
        <td>${s.solved} / ${data.levels.length}</td><td>${s.stars}</td></tr>`).join('')
    : `<tr><td colspan="${data.levels.length + 4}" class="muted">Ще ніхто не грав.</td></tr>`;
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
$('btn-teacher-back').addEventListener('click', () => showScreen('game'));

// ==================== Старт ====================

async function boot() {
  try {
    const data = await api('state');
    state.user = data.user;
    state.levels = data.levels;
    state.progress = data.progress || {};
    $('site-link').href = data.siteUrl || '/';
    $('user-pill').textContent = `${data.user.name}${data.user.grade ? ` • ${data.user.grade}${data.user.classLetter || ''}` : ''}`;
    $('user-pill').classList.remove('hidden');
    $('btn-teacher').classList.toggle('hidden', data.user.role !== 'admin');
    showScreen('game');
    spawnWorker();
    const saved = localStorage.getItem('codelab_level');
    const firstUnsolved = state.levels.findIndex((l) => !state.progress[l.id]?.solved);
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
