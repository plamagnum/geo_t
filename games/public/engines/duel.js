import { W, GUTTER, svg, calm, arrow, frame, labels, protractor, rulerLine, pointIn, flight } from '../chart.js';

// Екран «Дуелі»: виклик, розстановка, бій, фінал. Стан партії веде сервер; браузер раз на дві секунди питає, чи є новини.
const MODES = {
  plain: { name: 'Прості (x; y)', about: 'відстань від кута карти в кілометрах, напр. (4,3; 1,7)', fields: ['x, км', 'y, км'],
    howto: ['Точка (0; 0) — лівий нижній кут карти. Сторона квадрата сітки — 1 км.', 'x — скільки кілометрів праворуч, y — скільки вгору. Спочатку завжди x.', 'Частини квадрата оцінюйте на око або лінійкою: 1 см на карті — це 0,25 км. Приклад: (4,3; 1,7).'] },
  xy: { name: 'Топографічні X і Y', about: 'прямокутні координати в метрах, напр. X = 66 700, Y = 15 300', fields: ['X, м', 'Y, м'],
    howto: ['X — на північ: підпис горизонтальної лінії під ціллю (кілометри) і метри від неї вгору.', 'Y — на схід: підпис вертикальної лінії ліворуч від цілі й метри від неї праворуч.', 'Лінійка вимірює сантиметри: 1 см — 250 м. Якщо лінія 66 і ще 1,8 см, то X = 66 450.'] },
  polar: { name: 'Азимут і відстань', about: 'кут від півночі та метри від батареї, напр. 75° і 2 900', fields: ['Азимут, °', 'Відстань, м'],
    howto: ['Азимут — кут від напрямку на північ за годинниковою стрілкою. Північ — угорі.', 'Оберіть батарею, увімкніть транспортир і проведіть лінійку від неї через ціль: на шкалі видно азимут.', 'Відстань: сантиметри на лінійці × 250 м. У кожної батареї свої азимут і відстань.'] },
};
const PACES = { 60: 'Швидко: 60 с на раунд', 120: 'Звичайно: 2 хв', 180: 'Спокійно: 3 хв' };
const LEVELS = { training: 'Тренувальний', easy: 'Легкий', medium: 'Середній', hard: 'Влучний' };
const LEVEL_ABOUT = { training: 'введені координати видно лініями на карті', easy: 'часто хибить', medium: 'влучає приблизно двічі з трьох', hard: 'рідко хибить' };
// Кольори ліній для кожної гармати.
const GUIDE = { bat1: '#7a1fa2', bat2: '#00695c', hq: '#7a1fa2' };
const CAMP = { scout: '🔭 Розвідка', repair: '🔨 Ремонт', move: '🐎 Перевезти', powder: '🛢 Порох +1' };
const CAMP_ABOUT = {
  scout: 'Знайти ще один ворожий об’єкт. Без вежі — лише приблизний район.',
  repair: 'Повернути одну поділку міцності. Оберіть, що лагодити.',
  move: 'Перевезти будівлю до 1 500 м, і ворог її загубить. Оберіть будівлю й торкніться місця на карті.',
  powder: 'Привезти ще одну бочку пороху.',
};
const plural = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);

export function start({ root, actions, run, el, api, toast, back }) {
  const { game, user } = run;
  const path = (rest = '') => `duels${rest}`;
  const host = el('div', {});
  root.replaceChildren(host);

  let m = null; // партія
  let busy = false;
  let deadline = null; // коли (за годинником браузера) вийде час
  let hurried = -1; // раунд, на який уже надіслано наказ «час вийшов»
  let timer = null;
  const setup = { mode: 'xy', pace: 120, bot: 'training' };
  let values = {};
  let order = { type: null, target: null, at: null };
  let picked = 'hq';
  let gunKey = null;
  let zoomed = false;
  const tools = { ruler: false, protractor: false };
  let ruler = null;
  let chart = null;
  let unwatch = () => {};
  let clock = null; // вузол із часом: оновлюється щосекунди без перемальовування

  const who = (p) => `${p.name}${p.grade ? `, ${p.grade}${p.classLetter ? `-${p.classLetter}` : ''}` : ''}`;
  const button = (text, onclick, kind = '') => el(`button.btn${kind}`, { type: 'button', onclick }, text);
  const title = (text) => el('h1', { tabIndex: -1 }, text);

  // ----------------------------------------------------------- Зв'язок із сервером
  async function guard(work) {
    if (busy) return;
    busy = true;
    host.querySelectorAll('.btn-primary').forEach((b) => { b.disabled = true; });
    try { await work(); } catch (err) { toast(err.message); if (err.status === 409 && m) await refresh(true).catch(() => {}); } finally {
      busy = false;
      host.querySelectorAll('.btn-primary').forEach((b) => { b.disabled = false; });
    }
  }
  const act = (action) => guard(async () => { await adopt(await api(path(`/${m.id}/act`), { round: m.view.round, action })); });

  async function refresh(force) {
    const next = await api(path(`/${m.id}?rev=${force ? -1 : m.rev}`));
    if (next.same) { deadline = next.left === null ? null : Date.now() + next.left; return; }
    await adopt(next);
  }

  // Новий стан партії. Якщо змінилося лише те, що суперник готовий, не чіпаємо форму: гравець саме вводить числа.
  async function adopt(next) {
    const before = m;
    if (before && before.id === next.id && next.rev < before.rev) return;
    m = next;
    deadline = next.left === null || next.left === undefined ? null : Date.now() + next.left;
    const a = before?.id === next.id ? before.view : null;
    const b = next.view;
    if (a && b && a.phase === b.phase && a.round === b.round && a.ready === b.ready && b.phase === 'battle' && a.report?.round === b.report?.round) { header(); return; }
    const fought = a && b?.report && b.report.round !== a.report?.round;
    if (fought && chart && !calm()) await replay(b.report);
    if (!a || a.round !== b?.round || a.phase !== b.phase) {
      values = {};
      order = { type: null, target: null, at: null };
      ruler = null;
    }
    render(!a || a.phase !== b?.phase);
    if (fought) host.querySelector('.reports')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
  }

  async function replay(report) {
    chart.box.scrollIntoView({ block: 'nearest' });
    await Promise.all(report.shots.map((s) => chart.fly(s.from, s, '#1d1d1d')));
    await Promise.all(report.incoming.map((s) => chart.fly(s.from, s, '#7a1f14')));
  }

  async function loop() {
    if (!host.isConnected) { unwatch(); clearInterval(ticker); return; }
    try {
      if (!busy) { if (m) await refresh(); else await drawLobby(); }
    } catch (err) {
      if (err.status === 404 && m) { m = null; toast('Цю гру скасовано.'); await drawLobby(true).catch(() => {}); }
    }
    timer = setTimeout(loop, document.hidden ? 5000 : m ? 2000 : 4000);
  }

  function showTime() {
    if (!clock) return;
    const left = deadline === null ? null : Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    clock.textContent = left === null ? '∞' : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    clock.classList.toggle('hurry', left !== null && left <= 15);
  }

  // Час: коли він вийшов, надсилаємо те, що гравець устиг ввести.
  const ticker = setInterval(() => {
    showTime();
    const v = m?.view;
    if (!v || deadline === null || v.ready || v.phase === 'over' || Date.now() < deadline || busy || hurried === `${m.id}${v.phase}${v.round}`) return;
    hurried = `${m.id}${v.phase}${v.round}`;
    if (v.phase === 'placing') { act({ type: 'ready' }); return; }
    const full = { type: 'order', shots: shots(), camp: campOrder(), auto: true };
    guard(async () => {
      let next;
      try { next = await api(path(`/${m.id}/act`), { round: v.round, action: full }); } catch (err) {
        if (err.status !== 400) throw err;
        // Щось введено з помилкою: гравець на місці, тож раунд без пострілу не вважається пропуском.
        next = await api(path(`/${m.id}/act`), { round: v.round, action: { type: 'order', shots: [], camp: null } });
      }
      await adopt(next);
    });
  }, 500);

  // ----------------------------------------------------------- Лобі
  let lobbyBox = null;
  async function drawLobby(fresh) {
    const data = await api(path(`?game=${game.key}`));
    if (m) return;
    for (const [name, key] of [['--accent', 'accent'], ['--accent-dark', 'dark'], ['--accent-light', 'light']]) if (data.theme[key]) document.documentElement.style.setProperty(name, data.theme[key]);
    if (data.active) { await adopt(await api(path(`/${data.active}`))); return; }
    if (fresh || !lobbyBox?.isConnected) buildLobby(data);
    const mode = (o) => `${MODES[o.mode].name} · ${PACES[o.pace].split(': ')[1]}`;
    lobbyBox.replaceChildren(...(data.open.length
      ? data.open.map((o) => el('li', {}, el('span', {}, el('b', {}, who(o.host)), el('small.muted', {}, mode(o))), button('Прийняти виклик', () => enter({ id: o.id }), '.btn-primary')))
      : [el('li.muted', {}, 'Поки ніхто не чекає. Створіть гру самі або зіграйте з ботом.')]));
  }
  const enter = (by) => guard(async () => { await adopt(await api(path('/join'), { game: game.key, ...by })); });
  const create = (bot) => guard(async () => { await adopt(await api(path(), { game: game.key, mode: setup.mode, pace: setup.pace, bot })); });

  function radios(name, options, about) {
    return el('div.options', { role: 'radiogroup' }, Object.entries(options).map(([value, label]) => el('label.option', {},
      el('input', { type: 'radio', name, checked: String(setup[name]) === value, onchange: () => { setup[name] = name === 'pace' ? Number(value) : value; } }),
      el('span', {}, el('b', {}, label), about && el('small', {}, about(value))))));
  }

  function buildLobby(data) {
    unwatch();
    chart = null;
    clock = null;
    lobbyBox = el('ul.challenges', { 'aria-live': 'polite' });
    const code = el('input', { type: 'text', inputMode: 'numeric', maxLength: 4, placeholder: '0000', 'aria-label': 'Код гри', autocomplete: 'off' });
    actions.replaceChildren();
    host.replaceChildren(el('div.lobby', {},
      el('section.card', {}, title('Дві фортеці'),
        el('p', {}, 'Ви й суперник стоїте на різних берегах річки. Знімайте з карти координати ворожих об’єктів і стріляйте. Обидва стріляють одночасно, тож чекати черги не треба.'),
        data.record.games > 0 && el('p.muted', {}, `Ваших дуелей: ${data.record.games}, перемог: ${data.record.won}.`)),
      el('section.card', {}, el('h2', {}, 'Чекають на суперника'), lobbyBox,
        el('form.row.join', { onsubmit: (e) => { e.preventDefault(); enter({ code: code.value }); } }, el('span', {}, 'Або за кодом:'), code, el('button.btn', { type: 'submit' }, 'Приєднатися'))),
      el('section.card', {}, el('h2', {}, 'Нова гра'),
        el('h3', {}, 'Як наводити гармати'), radios('mode', Object.fromEntries(Object.entries(MODES).map(([k, x]) => [k, x.name])), (k) => MODES[k].about),
        el('h3', {}, 'Темп'), radios('pace', PACES),
        el('div.row', {}, button('⚔️ Викликати суперника', () => create(null), '.btn-primary')),
        el('h3', {}, 'Або потренуйтеся з ботом'), radios('bot', LEVELS, (k) => LEVEL_ABOUT[k]),
        el('div.row', {}, button('🤖 Грати з ботом', () => create(setup.bot)), el('span.muted.small', {}, 'З ботом час не обмежено.'))),
      rules(data),
      data.recent && recent(data.recent)));
  }

  const rules = (data) => el('details.card.rules', {}, el('summary', {}, 'Правила'),
    el('ul', {},
      el('li', {}, 'Кожна батарея стріляє раз за раунд. Постріл коштує бочку пороху.'),
      el('li', {}, 'Ядро ближче ніж за 120 м від об’єкта — пряме влучання (−2 міцності), до 300 м — уламки (−1).'),
      el('li', {}, 'Окрім пострілів, щораунду можна віддати один наказ табору: розвідка, ремонт, перевезення або порох.'),
      el('li', {}, 'Спершу рухається транспорт, потім падають ядра, і лише тоді виконуються накази.'),
      el('li', {}, `Перемагає той, хто знищить ворожу ставку. Якщо за ${data.rounds} раундів цього не сталося — хто завдав більше втрат.`),
      el('li', {}, 'Хто двічі поспіль не віддав наказу, програє.')),
    el('div.rule-objects', {}, data.rules.map((o) => el('p', {}, `${o.icon} `, el('b', {}, o.name.replace(' А', '')), `. ${o.about} `, el('span.muted', {}, `Якщо втратити: ${o.lost[0].toLowerCase()}${o.lost.slice(1)}`)))));

  // Учителю: хто з ким грав і як влучав.
  const REASON = { hq: 'ставку знищено', rounds: 'за балами', away: 'гравець пішов', surrender: 'здача' };
  const recent = (list) => el('section.card', {}, el('h2', {}, 'Дуелі учнів'),
    list.length ? el('div.table-wrap', {}, el('table', {}, el('thead', {}, el('tr', {}, ['Гравці', 'Рахунок', 'Влучання', 'Найчастіша помилка', 'Коли'].map((h) => el('th', {}, h)))),
      el('tbody', {}, list.map((g) => el('tr', {},
        el('td', { 'data-label': 'Гравці' }, g.players.map((p, i) => el('div', {}, g.winner === i ? el('b', {}, `🏆 ${who(p)}`) : who(p)))),
        el('td', { 'data-label': 'Рахунок' }, g.players.map((p) => p.score).join(' : '), el('small.muted', {}, g.status === 'playing' ? ` раунд ${g.round}` : ` ${REASON[g.reason] || ''}`)),
        el('td', { 'data-label': 'Влучання' }, g.players.map((p) => el('div', {}, `${p.hits} з ${p.shots}`))),
        el('td', { 'data-label': 'Найчастіша помилка' }, g.players.map((p) => el('div', {}, p.mistake || '—'))),
        el('td', { 'data-label': 'Коли' }, new Date(g.at).toLocaleString('uk-UA', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }))))))) : el('p.muted', {}, 'Ще ніхто не грав.'));

  function waiting() {
    clock = null;
    host.replaceChildren(el('section.card.center.waiting', {}, title(m.invited ? 'Чекаємо, чи прийме суперник реванш' : 'Чекаємо на суперника'),
      !m.invited && el('p', {}, 'Скажіть цей код або зачекайте: однокласники бачать ваш виклик у списку.'),
      !m.invited && el('p.code', {}, m.code),
      el('p.muted', {}, `${MODES[m.mode].name} · ${PACES[m.pace].split(': ')[1]} на раунд. Не закривайте сторінку.`),
      el('div.row', {}, button('Скасувати', () => guard(async () => { await api(path(`/${m.id}/cancel`), {}); m = null; await drawLobby(true); })))));
  }

  // ----------------------------------------------------------- Тренування: введене — лініями на карті
  // У грі з ботом лінії можна ввімкнути на будь-якому рівні; на тренувальному вони ввімкнені одразу.
  const linePrefs = {}; // рівень бота → вибір гравця; пам'ятаємо й після перезавантаження сторінки
  try { Object.assign(linePrefs, JSON.parse(localStorage.getItem('duel-lines'))); } catch { /* сховище недоступне */ }
  const linesOn = () => linePrefs[m.bot] ?? m.bot === 'training';
  function switchLines() {
    linePrefs[m.bot] = !linesOn();
    try { localStorage.setItem('duel-lines', JSON.stringify(linePrefs)); } catch { /* сховище недоступне */ }
    render();
    host.querySelector('.guide-switch .tool')?.focus({ preventScroll: true });
  }
  const canGuide = () => Boolean(m?.bot) && m.view?.phase === 'battle' && !m.view.ready;
  const guided = () => canGuide() && linesOn();
  const parse = (text) => { const s = String(text ?? '').replace(/[\s°]/g, '').replace(',', '.').replace(/(м|км)$/i, ''); return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null; };

  // Число на осі → частка карти. Початок відліку беремо з підписів сітки.
  function onAxis(v, axis, value) {
    const marks = v.map.grid.filter((g) => g.axis === axis);
    const [first, last] = [marks[0], marks.at(-1)];
    const km = v.mode === 'xy' ? value / 1000 : value;
    return first.at + ((km - Number(first.label)) / (Number(last.label) - Number(first.label))) * (last.at - first.at);
  }

  // Що показати для однієї гармати: лінії, точку й пояснення словами.
  function guide(v, g) {
    const [a, b] = ['a', 'b'].map((k) => parse(values[g.key]?.[k]));
    const H = 1 / v.map.aspect;
    const inside = (t) => t >= 0 && t <= 1;
    if (v.mode === 'polar') {
      const out = { ray: null, radius: null, point: null, note: '' };
      if (a !== null && a <= 360) out.ray = { dx: Math.sin((a * Math.PI) / 180), dy: -Math.cos((a * Math.PI) / 180) };
      if (b !== null && b > 0) out.radius = b / v.map.metres;
      if (a !== null && a > 360) out.note = 'Азимут — від 0° до 360°.';
      else if (b !== null && b < 100) out.note = 'Відстань — у метрах: сантиметри × 250.';
      else if (out.ray && out.radius) {
        const p = { x: g.x + out.ray.dx * out.radius, y: g.y + (out.ray.dy * out.radius) / H };
        if (inside(p.x) && inside(p.y)) out.point = p; else out.note = 'Точка за межами карти.';
      }
      return out;
    }
    // Прості: спочатку x — праворуч. Топографічні: спочатку X — вгору, на північ.
    const [east, north] = v.mode === 'plain' ? [a, b] : [b, a];
    const x = east === null ? null : onAxis(v, 'x', east);
    const y = north === null ? null : onAxis(v, 'y', north);
    const names = v.mode === 'plain' ? ['x', 'y'] : ['Y', 'X'];
    const range = (axis) => v.map.grid.filter((q) => q.axis === axis).map((q) => Number(q.label) * (v.mode === 'xy' ? 1000 : 1));
    const far = [x !== null && !inside(x) && ['x', names[0]], y !== null && !inside(y) && ['y', names[1]]].filter(Boolean);
    const note = far.map(([axis, name]) => { const r = range(axis); return `${name} на цій карті — від ${num(Math.min(...r))} до ${num(Math.max(...r))}.`; }).join(' ');
    return { x: x !== null && inside(x) ? x : null, y: y !== null && inside(y) ? y : null, point: x !== null && y !== null && !far.length ? { x, y } : null, note };
  }
  const num = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, '\u00a0');

  function drawGuides(v, H, px, text) {
    const parts = [];
    v.guns.forEach((g) => {
      const d = guide(v, g);
      const color = GUIDE[g.key];
      const line = { stroke: color, 'stroke-width': 2 * px, 'stroke-dasharray': `${7 * px} ${4 * px}`, fill: 'none' };
      const [gx, gy] = [g.x * W, g.y * H];
      const tag = (x, y, value, attrs) => text(x, y, value, { fill: color, 'font-size': 12.5 * px, ...attrs });
      const [a, b] = ['a', 'b'].map((k) => String(values[g.key]?.[k] ?? '').trim());
      if (d.ray) parts.push(svg('line', { ...line, x1: gx, y1: gy, x2: gx + d.ray.dx * 2 * W, y2: gy + d.ray.dy * 2 * W }));
      if (d.radius) parts.push(svg('circle', { ...line, cx: gx, cy: gy, r: d.radius * W, 'stroke-opacity': 0.7 }));
      if (d.x !== null && d.x !== undefined) parts.push(svg('line', { ...line, x1: d.x * W, x2: d.x * W, y1: 0, y2: H }), tag(Math.min(d.x * W + 5 * px, W - 60 * px), H - 10 * px - (g.key === 'bat2' ? 15 * px : 0), `${v.mode === 'plain' ? 'x' : 'Y'} = ${v.mode === 'plain' ? a : b}`));
      if (d.y !== null && d.y !== undefined) parts.push(svg('line', { ...line, y1: d.y * H, y2: d.y * H, x1: 0, x2: W }), tag((g.key === 'bat2' ? 100 : 6) * px, Math.max(9 * px, d.y * H - 9 * px), `${v.mode === 'plain' ? 'y' : 'X'} = ${v.mode === 'plain' ? b : a}`));
      if (d.point) {
        const [x, y] = [d.point.x * W, d.point.y * H];
        parts.push(svg('circle', { cx: x, cy: y, r: 7 * px, fill: '#fff', 'fill-opacity': 0.6, stroke: color, 'stroke-width': 2.4 * px }), svg('circle', { cx: x, cy: y, r: 2 * px, fill: color }),
          v.guns.length > 1 && tag(x + 10 * px, y + 12 * px, g.name.split(' ').at(-1), { 'font-size': 14 * px }));
      }
    });
    return svg('g', { class: 'guides', 'clip-path': 'url(#frame)' }, parts);
  }

  // ----------------------------------------------------------- Карта
  function drawMap(v) {
    const H = W / v.map.aspect;
    const unit = W / v.map.metres; // одиниць малюнка в метрі
    const picking = () => (v.phase === 'placing' && !v.ready) || (order.type === 'move' && !v.ready);
    const box = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: `chart${tools.ruler ? ' measuring' : ''}${picking() ? ' picking' : ''}`, role: 'img', 'aria-label': `Карта: ${v.map.name}` });
    const wrap = el(`div.chart-wrap${zoomed ? '.zoomed' : ''}`, {}, box);
    const P = (p) => [p.x * W, p.y * H];
    const gun = () => v.guns.find((g) => g.key === gunKey) || v.guns[0];

    // Знак об'єкта: точка — його справжнє місце, значок — поруч, щоб не заважав вимірювати.
    function pin(o, color, px, extra) {
      const [x, y] = P(o);
      const dead = o.dead || o.hp === 0;
      // Значок транспорту — з боку, протилежного руху, щоб не закривати стрілку.
      const up = !dead && o.course ? (o.course.dy < 0 ? 1 : -1) : y > 34 * px ? -1 : 1;
      return svg('g', { opacity: dead ? 0.5 : 1 },
        svg('line', { x1: x, y1: y, x2: x, y2: y + up * 14 * px, stroke: color, 'stroke-width': 2 * px }),
        svg('circle', { cx: x, cy: y + up * 23 * px, r: 11.5 * px, fill: extra?.active ? '#ffe9a8' : '#fff', stroke: color, 'stroke-width': (extra?.active ? 3.4 : 2.2) * px }),
        svg('text', { x, y: y + up * 23 * px, 'font-size': 13 * px, 'text-anchor': 'middle', 'dominant-baseline': 'central' }, o.icon),
        svg('circle', { cx: x, cy: y, r: 3.4 * px, fill: color, stroke: '#fff', 'stroke-width': 1.2 * px }),
        dead && svg('path', { d: `M${x - 7 * px} ${y - 7 * px}l${14 * px} ${14 * px}m0 ${-14 * px}l${-14 * px} ${14 * px}`, stroke: '#1c1c1c', 'stroke-width': 2.4 * px }),
        !dead && o.course && svg('path', { d: arrow(x, y, o.course, px), stroke: color, 'stroke-width': 2.4 * px, fill: 'none' }));
    }

    function paint() {
      const px = W / Math.max(120, (box.clientWidth || 700) - GUTTER.left);
      box.setAttribute('viewBox', `${-GUTTER.left * px} 0 ${W + GUTTER.left * px} ${H + GUTTER.bottom * px}`);
      const { parts, text } = frame(v.map, `library/${game.key}/`, H, px);
      parts.push(...labels(v.map, H, px, text));
      const zone = (attrs) => svg('g', { 'clip-path': 'url(#frame)' }, svg('circle', attrs));
      if (v.phase === 'placing') parts.push(svg('rect', { x: v.side === 0 ? W / 2 : 0, y: 0, width: W / 2, height: H, fill: '#7a1f14', 'fill-opacity': 0.13 }));
      v.map.buoys.forEach((b) => { const [x, y] = P(b); parts.push(svg('circle', { cx: x, cy: y, r: 4 * px, fill: '#f08a24', stroke: '#fff', 'stroke-width': 1.5 * px })); });
      v.smoke.forEach((c) => {
        const [x, y] = P(c);
        parts.push(zone({ cx: x, cy: y, r: c.r * W, fill: c.kind === 'smoke' ? '#5b5b5b' : '#7a1fa2', 'fill-opacity': 0.2, stroke: c.kind === 'smoke' ? '#444' : '#7a1fa2', 'stroke-width': 1.4 * px, 'stroke-dasharray': `${5 * px} ${4 * px}` }),
          text(x, y, c.kind === 'smoke' ? 'дим' : 'десь тут', { 'text-anchor': 'middle', 'font-size': 12 * px }));
      });
      if (tools.protractor && v.map.protractor && gun()) parts.push(protractor(P(gun()), px, ruler?.map(P)));
      const mine = Object.fromEntries(v.mine.map((o) => [o.key, o]));
      if (v.phase === 'placing' && picked === 'depot') { const [cx, cy] = P(mine.depot); parts.push(zone({ cx, cy, r: 600 * unit, fill: 'none', stroke: '#b3261e', 'stroke-width': 1.6 * px, 'stroke-dasharray': `${6 * px} ${4 * px}` })); }
      if (order.type === 'move' && order.target) { const [cx, cy] = P(mine[order.target]); parts.push(zone({ cx, cy, r: 1500 * unit, fill: '#1e7a3c', 'fill-opacity': 0.08, stroke: '#1e7a3c', 'stroke-width': 1.6 * px, 'stroke-dasharray': `${6 * px} ${4 * px}` })); }
      v.mine.forEach((o) => parts.push(pin(o, '#1d5fa8', px, { active: v.phase === 'placing' ? o.key === picked && !v.ready : v.phase === 'battle' && v.map.protractor && o.key === gun()?.key })));
      v.foe.filter((o) => o.known).forEach((o) => parts.push(pin(o, '#b3261e', px)));
      v.fired.forEach((f) => {
        const [x, y] = P(f);
        const r = 5 * px;
        parts.push(svg('path', { d: `M${x - r} ${y - r}L${x + r} ${y + r}M${x + r} ${y - r}L${x - r} ${y + r}`, stroke: f.hit ? '#1e7a3c' : '#1c1c1c', 'stroke-opacity': f.last ? 1 : 0.4, 'stroke-width': 2.2 * px }));
      });
      if (order.type === 'move' && order.at) { const [x, y] = P(order.at); parts.push(svg('circle', { cx: x, cy: y, r: 7 * px, fill: '#1e7a3c', stroke: '#fff', 'stroke-width': 2 * px }), text(x + 12 * px, y, 'сюди', { fill: '#145a2b' })); }
      if (guided()) parts.push(drawGuides(v, H, px, text));
      if (ruler) parts.push(...rulerLine(v.map, ruler, H, px, text));
      box.replaceChildren(...parts);
      return px;
    }

    const magnets = [...v.guns, ...v.foe.filter((o) => o.known)];
    box.addEventListener('pointerdown', (e) => {
      if (tools.ruler) {
        if (busy) return;
        e.preventDefault();
        box.setPointerCapture(e.pointerId);
        const p = pointIn(box, e, magnets);
        const from = v.guns.find((g) => g.x === p.x && g.y === p.y);
        if (from) gunKey = from.key;
        ruler = [p, p];
        paint();
      }
    });
    box.addEventListener('pointermove', (e) => {
      if (!tools.ruler || !box.hasPointerCapture?.(e.pointerId)) return;
      ruler = [ruler[0], pointIn(box, e, magnets)];
      paint();
    });
    box.addEventListener('click', (e) => {
      if (tools.ruler || busy || !picking()) return;
      const p = pointIn(box, e);
      if (v.phase === 'placing') {
        // Торкнулися своєї будівлі — обираємо її, порожнього місця — ставимо туди обрану.
        const r = box.getBoundingClientRect();
        const near = v.mine.filter((o) => !o.fixed).map((o) => [o.key, Math.min(...[0, 23].map((dy) => Math.hypot((o.x - p.x) * r.width, (o.y - p.y) * r.height - dy)))]).sort((a, b) => a[1] - b[1])[0];
        if (near[1] < 16 && near[0] !== picked) { picked = near[0]; render(); return; }
        act({ type: 'place', target: picked, at: p });
      } else if (order.target) { order.at = p; render(); } else toast('Спершу оберіть, що перевезти.');
    });

    unwatch();
    const watcher = new ResizeObserver(() => paint());
    watcher.observe(box);
    unwatch = () => watcher.disconnect();
    return { wrap, box, paint, fly: (a, b, color) => flight(box, P(a), P(b), paintOnce(), color) };
    // Під час польоту кількох ядер карту перемальовувати не можна: вона стерла б сусіднє ядро.
    function paintOnce() { return W / Math.max(120, box.clientWidth - GUTTER.left); }
  }

  function toolbar(v) {
    const tool = (icon, name, on, click) => el('button.tool', { type: 'button', 'aria-pressed': String(on), 'aria-label': name, title: name, onclick: click }, `${icon} `, el('span', {}, name));
    return el('div.toolbar', {}, el('span.muted', {}, `${v.map.name}, 1 : 25 000`), el('span.grow'),
      v.phase === 'battle' && tool('📏', 'Лінійка', tools.ruler, () => { tools.ruler = !tools.ruler; if (!tools.ruler) ruler = null; render(); }),
      v.phase === 'battle' && v.map.protractor && tool('🧭', 'Транспортир', tools.protractor, () => { tools.protractor = !tools.protractor; render(); }),
      tool('🔍', 'Збільшити', zoomed, () => { zoomed = !zoomed; render(); }));
  }

  // ----------------------------------------------------------- Бій
  let headBox = null;
  function header() {
    const v = m.view;
    const mood = (ready, idle = 'обмірковує…') => v.phase !== 'over' && !m.bot && el('small', {}, ready ? '✓ наказ віддано' : idle || '\u00a0');
    clock = el('b.clock', { role: 'timer' });
    const box = el('div.versus', {},
      el('span.me', {}, el('small', {}, who(m.me)), el('b', {}, String(v.score.mine)), mood(v.ready, '')),
      el('span', {}, el('small', {}, v.phase === 'battle' ? `Раунд ${v.round} з ${v.rounds}` : v.phase === 'placing' ? 'Розстановка' : 'Гру закінчено'), v.phase === 'over' ? el('b', {}, ':') : clock),
      el('span.foe', {}, el('small', {}, m.bot ? (m.bot === 'training' ? 'Бот-тренер' : `Бот · ${LEVELS[m.bot]}`) : who(m.foe)), el('b', {}, String(v.score.foe)), mood(v.foeReady)));
    showTime();
    if (headBox?.isConnected) headBox.replaceWith(box);
    headBox = box;
    return box;
  }

  const shots = () => (m.view.guns || []).map((g) => ({ gun: g.key, a: values[g.key]?.a ?? '', b: values[g.key]?.b ?? '' })).filter((s) => s.a.trim() || s.b.trim());
  const campOrder = () => (order.type && (order.type === 'scout' || order.type === 'powder' || (order.target && (order.type === 'repair' || order.at))) ? { type: order.type, target: order.target, at: order.at } : null);

  function orderForm(v) {
    const { fields } = MODES[v.mode];
    const loaded = Math.min(v.guns.length, v.powder.value);
    const gunRow = (g) => {
      const input = (key, label) => el('label.aim-field', {}, el('span', {}, label), el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', maxLength: 9, value: values[g.key]?.[key] ?? '',
        onfocus: () => { if (gunKey !== g.key) { gunKey = g.key; if (v.map.protractor) chart.paint(); } },
        oninput: (e) => { values[g.key] = { ...values[g.key], [key]: e.target.value }; if (guided()) { chart.paint(); note.textContent = guide(v, g).note; } } }));
      const note = el('p.guide-note.small', { role: 'status' }, guided() ? guide(v, g).note : '');
      return el('fieldset.gun', {}, el('legend', {}, `💣 ${g.name}`, guided() && el('i.swatch', { style: `background:${GUIDE[g.key]}` })), el('div.aim-row', {}, input('a', fields[0]), input('b', fields[1])), guided() && note);
    };
    const canRepair = v.mine.filter((o) => o.hp > 0 && o.hp < o.max);
    const canMove = v.mine.filter((o) => o.hp > 0 && !o.fixed);
    const list = order.type === 'repair' ? canRepair : order.type === 'move' ? canMove : null;
    return el('form.card.aim', { onsubmit: (e) => { e.preventDefault(); submit(v); } },
      el('p', {}, '🛢 Порох: ', el('b', {}, `${v.powder.value} з ${v.powder.max}`), ` (+${v.powder.income} за раунд)`),
      loaded < v.guns.length && el('p.note', {}, loaded ? `Пороху вистачить лише на ${loaded} постріл.` : 'Пороху немає: цього раунду стріляти нічим.'),
      canGuide() && el('div.guide-switch', {}, el('button.tool', { type: 'button', 'aria-pressed': String(linesOn()), onclick: switchLines }, '📐 Лінії координат'),
        el('span.muted.small', {}, linesOn() ? 'вводьте числа й дивіться, де вони на карті' : 'вимкнено: натисніть, щоб бачити введене на карті')),
      v.guns.map(gunRow),
      el('fieldset.camp', {}, el('legend', {}, 'Наказ табору (один)'),
        el('div.camp-row', {}, Object.entries(CAMP).map(([type, name]) => el('button.tool', { type: 'button', disabled: Boolean(v.camp[type]), title: v.camp[type] ? `Неможливо: ${v.camp[type]}` : CAMP_ABOUT[type], 'aria-pressed': String(order.type === type), onclick: () => {
          order = order.type === type ? { type: null, target: null, at: null } : { type, target: type === 'repair' ? canRepair[0].key : null, at: null };
          if (type === 'move' && order.type) { tools.ruler = false; ruler = null; }
          render();
        } }, name))),
        Object.values(v.camp).some(Boolean) && el('p.muted.small', {}, Object.entries(v.camp).filter(([, why]) => why).map(([t, why]) => `${CAMP[t].split(' ').slice(1).join(' ')}: ${why}`).filter((x, i, all) => !/голодні/.test(x) || i === all.findIndex((y) => /голодні/.test(y))).map((x) => (/голодні/.test(x) ? 'Козаки голодні: наказ можливий лише наступного раунду' : x)).join('. ').concat('.')),
        order.type && el('p.small', {}, CAMP_ABOUT[order.type]),
        list && el('label.aim-field', {}, el('span', {}, order.type === 'repair' ? 'Що лагодити' : 'Що перевезти'), el('select', { onchange: (e) => { order.target = e.target.value || null; order.at = null; render(); } },
          order.type === 'move' && el('option', { value: '' }, 'Оберіть…'), list.map((o) => el('option', { value: o.key, selected: o.key === order.target }, `${o.name}${order.type === 'repair' ? ` (${o.hp} з ${o.max})` : o.known ? ' — ворог знає, де це' : ''}`))))),
      el('button.btn.btn-primary.fire', { type: 'submit' }, '💥 Вогонь!'));
  }

  function submit(v) {
    const camp = campOrder();
    if (order.type && !camp) { toast(order.target ? 'Торкніться на карті місця, куди перевезти.' : 'Оберіть, що перевезти.'); return; }
    const list = shots();
    if (!list.length && v.powder.value > 0 && !window.confirm('Координати не введено. Закінчити раунд без пострілів?')) return;
    act({ type: 'order', shots: list, camp });
  }

  const HOW = { direct: 'пряме влучання', near: 'зачеплено уламками', blast: 'пошкоджено вибухом' };
  const effects = (list, whose) => list.map((e) => el('li', {}, `${e.name}: ${e.destroyed ? 'знищено' : HOW[e.how]}.`, whose === 'mine' && e.text ? ` ${e.text}` : ''));
  function report(v) {
    const r = v.report;
    if (!r) return null;
    return el('div.reports', {},
      r.skipped && el('section.feedback.wrong', {}, el('p', {}, 'Ви не встигли віддати наказ. Ще один пропуск поспіль — і гру програно.')),
      r.shots.map((s) => el(`section.feedback.${s.effects.length ? 'right' : 'wrong'}`, {},
        el('p.verdict', {}, `${s.effects.length ? '✓' : '✗'} ${s.name}: ${s.text.replace(/ (?=\d{3}\b|м\b)/g, '\u00a0')}`),
        s.effects.length ? el('ul', {}, effects(s.effects)) : el('p', {}, s.hint || 'Ядро впало на руїни: ціль уже знищено.'))),
      (r.incoming.length > 0 || r.camp) && el('section.feedback', {},
        r.camp && el('p', {}, '⛺ ', r.camp),
        r.incoming.length > 0 && el('p', {}, r.incoming.some((s) => s.effects.length) ? 'Ворог влучив:' : `Ворог ${r.incoming.length > 1 ? 'двічі ' : ''}схибив.`),
        r.incoming.some((s) => s.effects.length) && el('ul', {}, r.incoming.flatMap((s) => effects(s.effects, 'mine')))));
  }

  function forces(v) {
    const pips = (o) => el('span.pips', { title: `Міцність ${o.hp} з ${o.max}` }, '■'.repeat(o.hp), '□'.repeat(o.max - o.hp));
    const row = (o, state) => el(`li${o.hp === 0 || o.dead ? '.dead' : ''}`, { title: o.about }, el('span', {}, `${o.icon} ${o.name}`), state);
    return el('div.forces', {},
      el('section.card', {}, el('h2', {}, 'Ваші сили'), el('ul', {}, v.mine.map((o) => row(o, o.hp ? el('span', {}, o.known && el('span', { title: 'Ворог знає, де це' }, '👁 '), pips(o)) : 'знищено'))), el('p.muted.small', {}, '👁 — ворог знає, де це.')),
      el('section.card', {}, el('h2', {}, 'Сили ворога'), el('ul', {}, v.foe.map((o) => row(o, o.dead ? 'знищено' : o.known ? pips(o) : el('span.muted', {}, 'не знайдено'))))));
  }

  const howto = (v, open) => el('details.howto', { open }, el('summary', {}, 'Як визначити координати'), el('ul', {}, MODES[v.mode].howto.map((t) => el('li', {}, t))));

  function placing(v) {
    const chosen = v.mine.find((o) => o.key === picked);
    return el('section.card.aim', {}, title('Розставте свої будівлі'),
      v.ready ? el('p', {}, 'Готово. Щойно суперник закінчить, почнеться бій.') : [
        el('p', {}, 'Оберіть будівлю й торкніться місця на своєму березі. Обоз і чайка рухаються самі.'),
        el('div.camp-row', {}, v.mine.filter((o) => !o.fixed).map((o) => el('button.tool', { type: 'button', 'aria-pressed': String(o.key === picked), onclick: () => { picked = o.key; render(); } }, `${o.icon} ${o.name}`))),
        el('p.small', {}, chosen.about),
        el('div.row', {}, button('Готово', () => act({ type: 'ready' }), '.btn-primary'), button('🎲 Розставити інакше', () => act({ type: 'shuffle' }))),
      ]);
  }

  function over(v) {
    const { win, reason, stats, foeStats } = v.result;
    const why = {
      hq: win === null ? 'Обидві ставки знищено одночасно.' : win ? 'Ворожу ставку знищено.' : 'Вашу ставку знищено.',
      rounds: win === null ? 'Раунди скінчилися, втрати однакові.' : `Раунди скінчилися. ${win ? 'Ви завдали' : 'Суперник завдав'} більших втрат.`,
      away: win === null ? 'Обоє залишили гру.' : win ? 'Суперник залишив гру.' : 'Ви двічі поспіль не віддали наказу.',
      surrender: win ? 'Суперник здався.' : 'Ви здалися.',
    }[reason];
    const top = Object.entries(stats.mistakes).sort((a, b) => b[1] - a[1])[0];
    const rate = (s) => `${s.hits} з ${s.shots}${s.shots ? ` (${Math.round((s.hits / s.shots) * 100)}%)` : ''}`;
    return el(`article.card.story.end-${win === null ? 'ok' : win ? 'win' : 'lose'}`, {}, title(win === null ? 'Нічия' : win ? 'Перемога!' : 'Поразка'), el('p', {}, why),
      el('p', {}, 'Ваші влучання: ', el('b', {}, rate(stats)), `, з них прямих — ${stats.direct}. У суперника: ${rate(foeStats)}.`),
      top && el('p', {}, 'Найчастіша ваша помилка: ', el('b', {}, top[0]), ` (${top[1]} ${plural(top[1], 'раз', 'рази', 'разів')}).`),
      el('p.muted', {}, 'На карті тепер видно всі ворожі об’єкти.'),
      el('div.row', {}, button(m.next ? '⚔️ Прийняти реванш' : '⚔️ Реванш', () => guard(async () => { await adopt(await api(path(`/${m.id}/rematch`), {})); }), '.btn-primary'),
        button('Нова гра', () => guard(async () => { m = null; await drawLobby(true); })), el('a.btn', { href: back() }, 'До ігор')));
  }

  function render(moved) {
    const v = m.view;
    actions.replaceChildren(...(m.status === 'playing' ? [el('button.btn.btn-light', { type: 'button', 'aria-label': 'Здатися', onclick: () => { if (window.confirm('Здатися? Перемогу буде зараховано суперникові.')) act({ type: 'surrender' }); } }, '🏳', el('span', {}, ' Здатися'))] : []));
    if (m.status === 'waiting') { waiting(); return; }
    const focus = document.activeElement?.closest?.('.camp') ? order.type : null;
    if (!v.guns.some((g) => g.key === gunKey)) gunKey = v.guns[0]?.key;
    chart = drawMap(v);
    const side = el('div.duel-side', {}, header(),
      v.phase === 'over' && over(v),
      v.phase === 'placing' && placing(v),
      v.phase !== 'placing' && report(v),
      v.phase === 'battle' && (v.ready ? el('section.card.center', {}, el('p', {}, 'Наказ віддано. Чекаємо на суперника…')) : orderForm(v)),
      v.phase === 'battle' && howto(v, v.round === 1));
    host.replaceChildren(el(`div.duel${guided() ? '.guided' : ''}`, {}, el('section.duel-map', {}, toolbar(v), chart.wrap), side), forces(v));
    chart.paint();
    if (focus) host.querySelector('.camp [aria-pressed=true]')?.focus({ preventScroll: true });
    if (moved) { window.scrollTo({ top: 0 }); host.querySelector('h1')?.focus({ preventScroll: true }); }
  }

  if (user?.role !== 'admin' && user?.grade && user.grade < 8) setup.mode = 'plain';
  drawLobby(true).catch((err) => toast(err.message)).finally(() => { clearTimeout(timer); timer = setTimeout(loop, 2000); });
}
