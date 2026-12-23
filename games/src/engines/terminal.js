// «Термінал»: розслідування у вигаданій комп'ютерній системі. Справа — дані (library/<гра>/case.json,
// формат — у README.md): файли, журнали подій і завдання; тут — правила, перевірка відповідей і бали.
//
// Завдання (kind):
//   read, cwd    — навчальні, без балів: прочитати файл, перейти в теку;
//   text, choice — відповідь у формі;
//   cp, block, passwd — дія командою в терміналі.
// За завдання 3 бали: мінус 1 за хибну відповідь і за підказку. Після третьої помилки гра показує розв'язок.
const { evaluate, render } = require('../expr');
const { execute, disk, LOOKALIKE } = require('./shell');

const WORTH = 3;
const LOG_LINES = 320;
const ALPHABET = 'абвгґдеєжзиіїйклмнопрстуфхцчшщьюя';
const bad = (message) => Object.assign(new Error(message), { status: 400 });
const list = (v) => (v === undefined || v === null ? [] : [].concat(v));
const pick = (array, random) => array[Math.floor(random() * array.length)];
const pad = (n) => String(n).padStart(2, '0');

function shuffle(array, random) {
  const a = [...array];
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ------------------------------------------------------------- Шифри й коди
const caesar = (text, shift) => [...String(text)].map((c) => {
  const i = ALPHABET.indexOf(c.toLowerCase());
  if (i < 0) return c;
  const next = ALPHABET[(i + (shift % 33) + 33) % 33];
  return c === c.toLowerCase() ? next : next.toUpperCase();
}).join('');
const DERIVE = {
  caesar: ([text, shift]) => caesar(text, shift),
  binary: ([n]) => n.toString(2),
  reversed: ([n]) => parseInt([...n.toString(2)].reverse().join(''), 2),
};

// ------------------------------------------------------------- Журнал входів
// Звичайні входи з учительських комп'ютерів і з дому (часом із помилкою в паролі) та одна атака ззовні.
function authLog(spec, vars, random) {
  const value = (v) => (typeof v === 'string' && v.startsWith('=') ? evaluate(v.slice(1), vars) : typeof v === 'string' ? render(v, vars) : v);
  const day = value(spec.day);
  const lines = [];
  const add = (d, seconds, ok, login, ip) => lines.push({ key: d * 86400 + seconds, text: `${spec.month}-${pad(d)} ${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)} ${ok ? 'OK    ' : 'FAILED'} login=${login} ip=${ip}` });
  const logins = spec.logins.map(value);
  for (let d = day - 2; d <= day; d += 1) {
    logins.forEach((login, i) => {
      const start = 28800 + Math.floor(random() * 14400);
      const ip = `${spec.local}${11 + i}`;
      if (random() < 0.25) add(d, start - 14, false, login, ip);
      add(d, start, true, login, ip);
    });
    if (d === day) break;
    // Хтось працює ввечері з дому: зовнішня адреса сама собою ще не ознака атаки.
    const evening = 64800 + Math.floor(random() * 5400);
    for (let k = 0; k < (d === day - 1 ? 2 : 0); k += 1) add(d, evening - 40 + k * 15, false, logins[0], value(spec.home));
    add(d, evening, true, logins[0], value(spec.home));
  }
  const victim = value(spec.victim);
  const attacker = value(spec.attacker);
  const tries = value(spec.tries);
  let time = value(spec.hour) * 3600 + 120;
  const others = logins.filter((l) => l !== victim);
  for (let k = 0; k < tries; k += 1) {
    // Спершу навмання інші логіни, далі — лише той, до якого є старий пароль.
    add(day, time, false, k < 4 ? others[k % others.length] : victim, attacker);
    time += 4 + Math.floor(random() * 8);
  }
  add(day, time, true, victim, attacker);
  return lines.sort((a, b) => a.key - b.key).map((l) => l.text).join('\n');
}

// ------------------------------------------------------------- Нова гра
const tasksOf = (data) => data.chapters.flatMap((c, i) => c.tasks.map((t, k) => ({ ...t, chapter: i, first: k === 0 })));
const isScored = (t) => !['read', 'cwd'].includes(t.kind);
const maxPoints = (data) => tasksOf(data).filter(isScored).length * WORTH;

function create(data, { random = Math.random } = {}) {
  const vars = {};
  for (const [key, def] of Object.entries(data.vars || {})) {
    if (Array.isArray(def)) vars[key] = pick(def, random);
    else if (typeof def === 'string' && def.startsWith('=')) vars[key] = evaluate(def.slice(1), vars);
    else if (def && typeof def === 'object' && def.derive) vars[key] = DERIVE[def.derive](def.from.map((n) => evaluate(n, vars)));
    else vars[key] = def;
  }
  const files = {};
  const date = (d) => render(d || data.date, vars);
  const put = (path, text, when) => { files[render(path, vars)] = { text: render(list(text).join('\n'), vars), date: date(when) }; };
  // Набори з випадковим порядком: { dir, var, items: { ключ: { date, text } } } → файли 1.txt, 2.txt…; номер — у змінній var.<ключ>.
  for (const set of data.shuffled || []) {
    vars[set.var] = {};
    shuffle(Object.keys(set.items), random).forEach((key, i) => { vars[set.var][key] = i + 1; });
    for (const [key, item] of Object.entries(set.items)) put(`${set.dir}/${vars[set.var][key]}.txt`, item.text, item.date);
  }
  for (const [path, f] of Object.entries(data.files)) put(path, f.text, f.date);
  for (const spec of data.logs || []) files[render(spec.file, vars)] = { text: authLog(spec, vars, random), date: date(spec.date) };
  const order = {};
  for (const t of tasksOf(data)) if (t.kind === 'choice') order[t.key] = shuffle(t.options.map((_, i) => i), random);
  const state = { step: 0, done: false, task: 0, vars, files, order, cwd: data.home, log: [], read: [], wrong: 0, misses: [], hints: 0, points: 0, last: null, answers: [], blocked: [] };
  announce(data, state);
  return state;
}

// ------------------------------------------------------------- Перевірка
const normal = (value, task) => {
  let s = String(value ?? '').trim().toLowerCase().replace(/[’ʼ`]/g, "'").replace(/^["'«]+|["'»]+$/g, '').replace(/\s+/g, ' ').replace(/[.,;]+$/, '');
  if (task.latin) s = [...s.replace(/\s/g, '')].map((c) => LOOKALIKE[c] ?? c).join('');
  return s.length > 1 ? s.replace(/\/$/, '') : s;
};
const same = (value, wanted, task, vars) => list(wanted).some((w) => normal(render(w, vars), task) === normal(value, task));

// Чому відповідь хибна: перший збіг зі списку mistakes, інакше — загальна порада task.wrong.
function diagnose(task, vars, value) {
  const m = list(task.mistakes).find((x) => (x.is !== undefined ? same(value, x.is, task, vars) : normal(value, task).includes(normal(render(x.has, vars), task))));
  const found = m || task.wrong || { mistake: 'неправильна відповідь', hint: 'Ні. Перевірте ще раз.' };
  return { mistake: found.mistake, hint: render(found.hint, vars) };
}

// Скільки часу займе повний перебір, якщо пробувати 10 мільярдів паролів за секунду.
function crackTime(password) {
  const pool = [[/[a-z]/, 26], [/[A-Z]/, 26], [/\d/, 10], [/[а-щьюяґєії]/, 33], [/[А-ЩЬЮЯҐЄІЇ]/, 33], [/[^\p{L}\d]/u, 32]].reduce((n, [re, k]) => n + (re.test(password) ? k : 0), 0) || 26;
  const seconds = pool ** [...password].length / 1e10;
  if (seconds < 1) return 'менш як за секунду';
  for (const [unit, size, next] of [['с', 1, 60], ['хв', 60, 3600], ['год', 3600, 86400], ['діб', 86400, 31536000]]) {
    if (seconds < next) return `приблизно за ${Math.max(1, Math.round(seconds / size))} ${unit}`;
  }
  const years = seconds / 31536000;
  if (years < 1000) return `приблизно за ${Math.max(1, Math.round(years))} р.`;
  return years < 1e6 ? 'за тисячі років' : years < 1e9 ? 'за мільйони років' : 'довше, ніж існуватиме людство';
}

const COMMON = ['password', 'parol', 'пароль', 'qwerty', 'йцукен', 'admin', 'школа', 'shkola', 'school', 'ukraine', 'україна', 'abc', '1234', '4321', '0000', '1111'];
function weakness(password, personal) {
  const low = password.toLowerCase();
  const kinds = [/\p{Ll}/u, /\p{Lu}/u, /\d/, /[^\p{L}\d]/u].filter((re) => re.test(password)).length;
  const known = [...COMMON, ...personal.filter((p) => p.length > 2)].find((w) => low.includes(w.toLowerCase()));
  if (known) return ['передбачуваний пароль', `У паролі є «${known}». Такі слова, імена й числа зловмисники пробують найпершими.`];
  if ([...password].length < 12) return ['закороткий пароль', `Лише ${[...password].length} симв. Перебором такий пароль підберуть ${crackTime(password)}. Потрібно щонайменше 12.`];
  if (new Set(low).size < 6) return ['одноманітний пароль', 'Замало різних символів: повторення легко вгадати.'];
  if (kinds < 3 && [...password].length < 20) return ['одноманітний пароль', 'Додайте символи інших видів: великі й малі літери, цифри, знаки. Або зробіть довгу фразу від 20 символів.'];
  return null;
}

// ------------------------------------------------------------- Хід гри
const say = (state, lines) => state.log.push({ system: true, out: lines });

function announce(data, state) {
  const t = tasksOf(data)[state.task];
  if (t?.first) {
    const c = data.chapters[t.chapter];
    say(state, [`── ${t.chapter + 1}. ${c.title.toUpperCase()} ──`, ...list(c.intro).map((x) => render(x, state.vars))]);
  }
}

function applyFix(state, task) {
  const answer = render(list(task.answer)[0], state.vars);
  if (task.kind === 'cp') state.files[render(task.target, state.vars)] = { ...state.files[answer] };
  if (task.kind === 'block') state.blocked.push(answer);
}

// Розбір показує сайт, де розмітки `команда` і **важливе** немає.
const plain = (text) => text.replace(/`|\*\*/g, '');

function finish(data, state, task, { won, shown }) {
  const scored = isScored(task);
  const points = won && scored ? Math.max(0, WORTH - state.wrong - state.hints) : 0;
  const { vars } = state;
  const correct = task.kind === 'choice' ? render(task.options.find((o) => o.right).text, vars) : render(task.solution || list(task.answer)[0] || '', vars);
  if (scored) {
    const first = state.misses[0];
    const clean = won && !first && !state.hints;
    state.points += points;
    state.answers.push({
      scene: task.key, title: task.title, question: plain(render(task.text, vars)), correct, right: clean, points, why: plain(render(task.why, vars)),
      picked: [first ? `${first.shown} — ${first.mistake}` : '', won ? (first ? `правильно з ${state.wrong + 1}-ї спроби` : shown) : 'розв’язок показала гра', state.hints ? `підказок: ${state.hints}` : ''].filter(Boolean).join('; '),
      ...(clean ? {} : { mistake: first?.mistake || 'знадобилася підказка' }),
    });
  }
  state.last = { kind: won ? 'right' : 'lost', title: task.title, correct: won ? '' : correct, text: render(task.why, vars), points };
  Object.assign(state, { task: state.task + 1, wrong: 0, misses: [], hints: 0 });
  if (state.task >= tasksOf(data).length) state.done = true;
  else announce(data, state);
}

function miss(data, state, task, { mistake, hint, shown }) {
  state.wrong += 1;
  state.misses.push({ mistake, shown });
  if (WORTH - state.wrong - state.hints <= 0) {
    if (task.kind !== 'passwd') applyFix(state, task);
    finish(data, state, task, { won: false });
    state.last.hint = hint;
  } else state.last = { kind: 'wrong', title: task.title, text: hint, shown };
}

function answer(data, state, task, value) {
  if (task.kind === 'choice') {
    const option = Number.isInteger(value) ? task.options[value] : null;
    if (!option) throw bad('Оберіть варіант');
    const text = render(option.text, state.vars);
    if (option.right) return finish(data, state, task, { won: true, shown: text });
    return miss(data, state, task, { mistake: option.mistake || text, hint: render(option.hint, state.vars), shown: text });
  }
  if (task.kind !== 'text') throw bad('Це завдання виконують командою в терміналі');
  if (typeof value !== 'string' && typeof value !== 'number') throw bad('Введіть відповідь');
  const shown = String(value).trim().slice(0, 200);
  if (!shown) throw bad('Введіть відповідь');
  if (same(shown, task.answer, task, state.vars)) return finish(data, state, task, { won: true, shown });
  if (state.misses.some((m) => normal(m.shown, task) === normal(shown, task))) throw bad('Цю відповідь ви вже пробували');
  return miss(data, state, task, { ...diagnose(task, state.vars, shown), shown });
}

// Команди, що змінюють систему, працюють лише в завданнях, де вони потрібні.
function toolsOf(data, state, task, outcome) {
  const late = (kind, act) => (args, sh) => (task.kind === kind ? act(args, sh) : sh.fail('зараз це не потрібно: спершу виконайте поточне завдання'));
  const judge = (value, shown, done) => {
    if (same(value, task.answer, task, state.vars)) { outcome.push(() => { applyFix(state, task); finish(data, state, task, { won: true, shown }); }); return [done]; }
    outcome.push(() => miss(data, state, task, { ...diagnose(task, state.vars, value), shown }));
    return ['Дію скасовано: див. пояснення в завданні.'];
  };
  return {
    cp: { usage: 'cp звідки куди', about: 'скопіювати файл поверх іншого', run: late('cp', (args, sh) => {
      if (args.length !== 2) sh.fail('cp: потрібно два шляхи — звідки й куди');
      const [from, to] = args.map(sh.path);
      const goal = render(task.target, state.vars);
      if (!sh.fs.isFile(from)) sh.fail(`cp: ${args[0]}: такого файла немає`);
      if (from !== goal && to !== goal) sh.fail(`cp: відновлюємо ${goal}, тож копіювати треба поверх нього`);
      return judge(from, `cp ${from} ${to}`, `Скопійовано: ${from} → ${goal}`);
    }) },
    block: { usage: 'block IP-адреса', about: 'заборонити доступ до сервера з цієї адреси', run: late('block', (args, sh) => {
      if (args.length !== 1 || !/^\d{1,3}(\.\d{1,3}){3}$/.test(args[0])) sh.fail('block: вкажіть IP-адресу — чотири числа через крапку');
      return judge(args[0], `block ${args[0]}`, `Адресу ${args[0]} заблоковано`);
    }) },
    passwd: { usage: 'passwd логін новий_пароль', about: 'змінити пароль (вигаданий, не свій справжній!)', run: late('passwd', (args, sh) => {
      if (args.length < 2) sh.fail('passwd: приклад — passwd логін новий_пароль');
      const [login, ...rest] = args;
      if (login !== render(task.login, state.vars)) sh.fail(`passwd: ${login}: захистіть той обліковий запис, який зламали`);
      const password = rest.join(' ');
      const weak = weakness(password, [...login.split(/[._-]/), ...list(task.personal).map((p) => render(p, state.vars))]);
      const shown = `пароль із ${[...password].length} симв.`;
      if (weak) { outcome.push(() => miss(data, state, task, { mistake: weak[0], hint: weak[1], shown })); return ['Пароль не прийнято: див. пояснення в завданні.']; }
      outcome.push(() => { finish(data, state, task, { won: true, shown }); state.last.text += ` Ваш пароль повним перебором підбирали б ${crackTime(password)} (якщо символи в ньому випадкові).`; });
      return [`Пароль для ${login} змінено`];
    }) },
  };
}

function command(data, state, task, line) {
  if (typeof line !== 'string' || !line.trim()) throw bad('Введіть команду');
  if (line.length > 300) throw bad('Задовга команда');
  const outcome = [];
  const prompt = promptOf(data, state);
  const text = line.trim();
  const r = execute(text, { files: state.files, cwd: state.cwd, home: data.home, user: data.user, date: render(data.date, state.vars), tools: toolsOf(data, state, task, outcome) });
  if (r.clear) state.log = [];
  // Пароль у журналі команд не зберігаємо.
  else state.log.push({ prompt, cmd: text.replace(/^(\s*passwd\s+\S+\s+).+$/, '$1********'), out: r.out.slice(0, 200), error: r.error });
  state.cwd = r.cwd;
  state.read = [...new Set([...state.read, ...r.read])].slice(-60);
  if (outcome.length) outcome[0]();
  else if (!r.error) {
    const goal = render(list(task.answer)[0] || '', state.vars);
    if ((task.kind === 'read' && r.read.includes(goal)) || (task.kind === 'cwd' && state.cwd === goal)) finish(data, state, task, { won: true, shown: text });
  }
}

function act(data, current, action) {
  if (current.done) throw bad('Гру вже закінчено');
  const state = structuredClone(current);
  const task = tasksOf(data)[state.task];
  if (action?.type === 'cmd') command(data, state, task, action.line);
  else if (action?.type === 'answer') answer(data, state, task, action.value);
  else if (action?.type === 'hint') {
    if (state.hints >= list(task.hints).length || (isScored(task) && WORTH - state.wrong - state.hints <= 1)) throw bad('Підказок більше немає');
    state.hints += 1;
  } else throw bad('Невідома дія');
  let lines = 0;
  state.log = state.log.filter((_, i, all) => { lines = all.slice(i).reduce((n, e) => n + e.out.length + 1, 0); return lines <= LOG_LINES || i === all.length - 1; });
  state.step += 1;
  return state;
}

// ------------------------------------------------------------- Що бачить учень
const promptOf = (data, state) => `${data.user}@${data.host}:${state.cwd === data.home ? '~' : state.cwd.startsWith(`${data.home}/`) ? `~${state.cwd.slice(data.home.length)}` : state.cwd}$`;
const percentOf = (data, state) => Math.round((state.points / maxPoints(data)) * 100);
const endingOf = (data, state) => [...data.endings].sort((a, b) => b.min - a.min).find((e) => percentOf(data, state) >= e.min);

function view(data, state) {
  const all = tasksOf(data);
  const t = all[Math.min(state.task, all.length - 1)];
  const chapter = data.chapters[t.chapter];
  const fs = disk(state.files);
  const left = WORTH - state.wrong - state.hints;
  const { vars } = state;
  return {
    step: state.step,
    theme: data.theme || {},
    chapters: data.chapters.map((c, i) => ({ title: c.title, state: state.done || i < t.chapter ? 'done' : i === t.chapter ? 'now' : 'next' })),
    chapter: { title: chapter.title, commands: list(chapter.commands) },
    task: state.done ? null : {
      n: chapter.tasks.findIndex((x) => x.key === t.key) + 1, total: chapter.tasks.length,
      title: t.title, text: render(t.text, vars), kind: t.kind, scored: isScored(t), placeholder: t.placeholder || '',
      options: t.kind === 'choice' ? state.order[t.key].map((i) => ({ id: i, text: render(t.options[i].text, vars) })) : [],
      worth: isScored(t) ? left : 0,
      hints: list(t.hints).slice(0, state.hints).map((h) => render(h, vars)),
      canHint: state.hints < list(t.hints).length && (!isScored(t) || left > 1),
    },
    points: { value: state.points, max: maxPoints(data) },
    prompt: promptOf(data, state),
    log: state.log,
    // Для доповнення клавішею Tab: вміст поточної теки (без прихованого) і назви тек.
    names: fs.list(state.cwd).filter((e) => !e.name.startsWith('.')).map((e) => (e.dir ? `${e.name}/` : e.name)),
    dirs: fs.dirs(),
    last: state.last,
    ending: state.done ? (({ kind, title, text }) => ({ kind, title, text: list(text).map((x) => render(x, vars)) }))(endingOf(data, state)) : null,
    answers: state.done ? state.answers : [],
  };
}

function result(data, state) {
  const end = endingOf(data, state);
  return { percent: percentOf(data, state), right: state.points, total: maxPoints(data), ending: end.title, kind: end.kind, answers: state.answers };
}

function validate(data) {
  const errors = [];
  const fail = (where, message) => errors.push(`${where}: ${message}`);
  for (const f of ['user', 'host', 'home', 'date', 'files', 'chapters', 'endings']) if (!data[f]) fail('case.json', `немає поля ${f}`);
  if (errors.length) return errors;
  if (!data.endings.some((e) => e.min === 0)) fail('endings', 'потрібна кінцівка з min: 0');
  const keys = new Set();
  for (const t of tasksOf(data)) {
    const where = t.key || '(без key)';
    if (!t.key || keys.has(t.key)) fail(where, 'key має бути в кожного завдання й не повторюватися');
    keys.add(t.key);
    if (!['read', 'cwd', 'text', 'choice', 'cp', 'block', 'passwd'].includes(t.kind)) fail(where, `невідомий kind «${t.kind}»`);
    for (const f of ['title', 'text', 'why']) if (!t[f]) fail(where, `немає ${f}`);
    if (t.kind === 'choice') {
      if (list(t.options).filter((o) => o.right).length !== 1) fail(where, 'правильний варіант має бути рівно один');
      if (list(t.options).some((o) => !o.right && !o.hint)) fail(where, 'у хибних варіантів має бути hint');
    } else if (t.kind !== 'passwd' && !list(t.answer).length) fail(where, 'немає answer');
    if (t.kind === 'cp' && !t.target) fail(where, 'немає target');
    if (t.kind === 'passwd' && !t.login) fail(where, 'немає login');
  }
  if (errors.length) return errors;
  // Пробна гра: усі підстановки мають обчислюватися, а файли із завдань — існувати.
  try {
    const s = create(data);
    for (const t of tasksOf(data)) {
      for (const text of [t.text, t.why, t.solution, ...list(t.answer), ...list(t.hints), ...list(t.mistakes).flatMap((m) => [...list(m.is), m.has, m.hint]), t.wrong?.hint, ...list(t.options).flatMap((o) => [o.text, o.hint])]) render(text, s.vars);
      const path = render(list(t.answer)[0] || '', s.vars);
      if (['read', 'cp'].includes(t.kind) && !s.files[path]) fail(t.key, `немає файла ${path}`);
      if (t.kind === 'cwd' && !disk(s.files).isDir(path)) fail(t.key, `немає теки ${path}`);
    }
    data.endings.forEach((e) => list(e.text).forEach((x) => render(x, s.vars)));
  } catch (err) { errors.push(err.message); }
  return errors;
}

module.exports = { key: 'terminal', graded: true, file: 'case.json', create, act, view, result, validate, caesar, weakness, crackTime };
