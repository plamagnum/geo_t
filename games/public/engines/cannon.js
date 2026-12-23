// Екран «Гармати»: карта, прилади, введення координат, політ ядер. Куди впало ядро, вирішує сервер.
import { ending } from '../ending.js';
import { W, GUTTER, svg, calm, arrow, frame, labels, protractor, rulerLine, pointIn, flight } from '../chart.js';

export function start({ root, actions, run, el, api, toast, back }) {
  let current = run;
  let busy = false;
  let position = run.view.position;
  let values = {};
  let zoomed = false;
  const tools = { ruler: false, protractor: false };
  let ruler = null; // відрізок лінійки, у частках карти
  let unwatch = () => {};

  const gun = (v) => v.positions[position] || v.positions[0];

  // ----------------------------------------------------------- Карта
  function drawMap(v, { animate } = {}) {
    const H = W / v.map.aspect;
    const box = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: `chart${tools.ruler ? ' measuring' : ''}`, role: 'img', 'aria-label': `Карта: ${v.map.name}` });
    const P = (p) => [p.x * W, p.y * H];
    const wrap = el(`div.chart-wrap${zoomed ? '.zoomed' : ''}`, {}, box);

    // Розміри підписів і знаків — у пікселях екрана, тож на телефоні вони лишаються читабельними.
    function paint() {
      const px = W / Math.max(120, (box.clientWidth || 700) - GUTTER.left);
      box.setAttribute('viewBox', `${-GUTTER.left * px} 0 ${W + GUTTER.left * px} ${H + GUTTER.bottom * px}`);
      const { parts, text } = frame(v.map, `library/${current.game.key}/`, H, px);
      parts.push(...labels(v.map, H, px, text));

      if (tools.protractor && v.map.protractor) parts.push(protractor(P(gun(v)), px, ruler?.map(P)));

      v.botShots.forEach((s) => { const [x, y] = P(s); parts.push(svg('circle', { cx: x, cy: y, r: 5 * px, fill: s.hit ? '#b3261e' : '#6b5a4a', 'fill-opacity': 0.55 })); });
      v.shots.forEach((s, i) => {
        const [x, y] = P(s);
        const r = 6 * px;
        parts.push(svg('path', { d: `M${x - r} ${y - r}L${x + r} ${y + r}M${x + r} ${y - r}L${x - r} ${y + r}`, stroke: '#1c1c1c', 'stroke-width': 2.4 * px }), text(x + 9 * px, y - 9 * px, String(i + 1), { 'font-size': 11 * px }));
      });

      v.positions.forEach((p, i) => {
        const [x, y] = P(p);
        const active = i === position;
        parts.push(svg('g', { class: 'mine' }, svg('circle', { cx: x, cy: y, r: (active ? 7 : 5) * px, fill: active ? '#1e7a3c' : '#7fae8d', stroke: '#fff', 'stroke-width': 2 * px }), text(x + 11 * px, y, p.name || 'Ви', { fill: '#145a2b', 'font-size': 14 * px })));
      });

      const [ex, ey] = P(v.enemy);
      const enemy = svg('g', { class: 'enemy' },
        v.course && svg('path', { d: arrow(ex, ey, v.course, px), stroke: '#b3261e', 'stroke-width': 2.6 * px, fill: 'none' }),
        svg('circle', { cx: ex, cy: ey, r: 8 * px, fill: 'none', stroke: '#b3261e', 'stroke-width': 2.4 * px }),
        svg('circle', { cx: ex, cy: ey, r: 2.4 * px, fill: '#b3261e' }));
      parts.push(enemy);

      if (ruler) parts.push(...rulerLine(v.map, ruler, H, px, text));
      box.replaceChildren(...parts);
      return { px, enemy };
    }

    // Лінійка: тягнемо відрізок; біля гармати чи цілі кінець «прилипає».
    const pointAt = (e) => pointIn(box, e, [...v.positions, v.enemy]);
    box.addEventListener('pointerdown', (e) => {
      if (!tools.ruler || busy) return;
      e.preventDefault();
      box.setPointerCapture(e.pointerId);
      const p = pointAt(e);
      ruler = [p, p];
      paint();
    });
    box.addEventListener('pointermove', (e) => {
      if (!tools.ruler || !box.hasPointerCapture?.(e.pointerId)) return;
      ruler = [ruler[0], pointAt(e)];
      paint();
    });

    // Політ ядер: спершу наше, потім ворожого бота.
    async function fly(from, to, color) {
      const { px } = paint();
      await flight(box, P(from), P(to), px, color);
    }

    unwatch();
    const watcher = new ResizeObserver(() => { if (!animate) paint(); });
    watcher.observe(box);
    unwatch = () => watcher.disconnect();
    return { wrap, paint, fly };
  }

  // ----------------------------------------------------------- Панель
  const status = (v) => el('div.duel-status', {},
    el('span', { title: 'Укріплення: кожне влучання ворога забирає одне' }, el('small', {}, 'Укріплення'), el('b', {}, '🛡'.repeat(v.walls.value) + '▫'.repeat(v.walls.max - v.walls.value))),
    el('span', {}, el('small', {}, 'Ціль'), el('b', {}, `${v.target.n} з ${v.target.total}`)),
    el('span', {}, el('small', {}, 'Бали'), el('b', {}, `${v.points.value} з ${v.points.max}`)));

  const howto = (v, open) => el('details.howto', { open }, el('summary', {}, 'Як визначити'), el('ul', {}, v.mission.howto.map((t) => el('li', {}, t))));

  function field(key, label, attrs = {}) {
    return el('label.aim-field', {}, el('span', {}, label), el('input', { type: 'text', inputMode: 'decimal', autocomplete: 'off', value: values[key] ?? '', maxLength: 9, oninput: (e) => { values[key] = e.target.value; }, ...attrs }));
  }
  function choice(key, options, onpick) {
    return el('div.toggle', { role: 'group' }, options.map(([value, label]) => el('button', { type: 'button', 'aria-pressed': String(values[key] === value), onclick: (e) => {
      values[key] = value;
      e.currentTarget.parentNode.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget)));
      onpick?.(value);
    } }, label)));
  }

  function aimForm(v) {
    const { mode } = v.mission;
    const rows = [];
    if (mode === 'geo') {
      rows.push(el('div.aim-row', {}, field('lat', 'Широта, °'), choice('ns', [['N', 'пн. ш.'], ['S', 'пд. ш.']])));
      rows.push(el('div.aim-row', {}, field('lon', 'Довгота, °'), choice('ew', [['W', 'зх. д.'], ['E', 'сх. д.']])));
    } else if (mode === 'xy') {
      rows.push(el('div.aim-row', {}, field('x', 'X, м'), field('y', 'Y, м')));
    } else {
      if (v.positions.length > 1) {
        values.position ??= position;
        rows.push(el('div.aim-field', {}, el('span', {}, 'Позиція гармати'), choice('position', v.positions.map((p, i) => [i, p.name]), (i) => { position = i; ruler = null; chart.paint(); })));
      }
      rows.push(el('div.aim-row', {}, field('azimuth', 'Азимут, °'), field('distance', 'Відстань, м')));
    }
    return el('form.card.aim', { onsubmit: (e) => { e.preventDefault(); shoot(); } },
      v.course && el('p.course', {}, v.course.text),
      rows,
      el('button.btn.btn-primary.fire', { type: 'submit' }, '💥 Вогонь!'),
      el('p.muted.small', {}, `Постріл ${v.shots.length + 1} з 3. Влучання зараз — ${v.worth} ${v.worth === 1 ? 'бал' : 'бали'}.`));
  }

  function lastShot(v) {
    const { last } = v;
    if (!last) return null;
    const title = last.hit ? '✓ Влучання!' : last.ruined ? '✗ Укріплення зруйновано' : last.escaped ? '✗ Ціль відійшла' : '✗ Мимо';
    return el(`section.feedback.${last.hit ? 'right' : 'wrong'}`, {},
      el('p.verdict', {}, title, last.points ? ` +${last.points}` : ''),
      el('p', {}, 'Ви стріляли: ', el('b', {}, last.text), last.shot.out ? ' — це за межами карти.' : last.text.endsWith('.') ? '' : '.'),
      last.hint && el('p', {}, last.hint),
      last.bot && el('p.note', {}, last.bot.text),
      last.correct && !last.hit && el('p', {}, 'Правильно: ', el('b', {}, last.correct)),
      last.why && el('p', {}, last.why),
      last.profiles && el('div.profiles', {}, profiles(last.profiles)));
  }

  // Профілі місцевості від кожної позиції до цілі в одному вертикальному масштабі.
  function profiles(all) {
    const min = Math.min(...all.flatMap((p) => p.heights)) - 6;
    const max = Math.max(...all.flatMap((p) => p.heights)) + 8;
    return all.map((p) => {
      const n = p.heights.length - 1;
      const X = (i) => (i / n) * 280 + 10;
      const Y = (h) => 84 - ((h - min) / (max - min)) * 74;
      const line = p.heights.map((h, i) => `${X(i).toFixed(1)} ${Y(h).toFixed(1)}`).join('L');
      return el('figure', {}, svg('svg', { viewBox: '0 0 300 90', role: 'img', 'aria-label': `Профіль від позиції ${p.name}: ціль ${p.open ? 'видно' : 'закрито'}` },
        svg('path', { d: `M${X(0)} 88L${line}L${X(n)} 88Z`, fill: '#e3cfa4', stroke: '#8a5a24', 'stroke-width': 1.2 }),
        svg('line', { x1: X(0), y1: Y(p.heights[0] + 3), x2: X(n), y2: Y(p.heights[n] + 3), stroke: p.open ? '#1e7a3c' : '#b3261e', 'stroke-width': 1.8, 'stroke-dasharray': p.open ? null : '5 4' }),
        svg('circle', { cx: X(0), cy: Y(p.heights[0] + 3), r: 4, fill: '#1e7a3c' }),
        svg('circle', { cx: X(n), cy: Y(p.heights[n] + 3), r: 4, fill: '#b3261e' })),
      el('figcaption', {}, `${p.name}: ${p.open ? 'шлях вільний' : 'пагорб затуляє ціль'}`));
    });
  }

  function toolbar(v) {
    const button = (label, on, click) => {
      const [icon, name] = label.split(' ');
      return el('button.tool', { type: 'button', 'aria-pressed': String(on), 'aria-label': name, title: name, onclick: click }, `${icon} `, el('span', {}, name));
    };
    return el('div.toolbar', {},
      el('span.muted', {}, v.map.name), el('span.grow'),
      v.map.cm && button('📏 Лінійка', tools.ruler, () => { tools.ruler = !tools.ruler; if (!tools.ruler) ruler = null; render(); }),
      v.map.protractor && button('🧭 Транспортир', tools.protractor, () => { tools.protractor = !tools.protractor; render(); }),
      button('🔍 Збільшити', zoomed, () => { zoomed = !zoomed; render(); }));
  }

  // ----------------------------------------------------------- Екран
  let chart = null;

  function briefing(v) {
    const m = v.mission;
    return el('div.briefing', {}, el('article.card.story', {},
      el('p.place', {}, `Завдання ${m.index + 1} з ${m.total}`),
      el('h1', { tabIndex: -1 }, m.title),
      m.brief.map((t) => el('p', {}, t)),
      howto(v, true),
      el('p.rival', {}, el('b', {}, `Проти вас — ${m.bot.name}. `), m.bot.about),
      el('p.muted.small', {}, `Цілей: ${v.target.total}. Влучання першим пострілом — 3 бали, другим — 2, третім — 1. Після кожного промаху ворог стріляє у відповідь.`),
      el('button.btn.btn-primary', { type: 'button', onclick: next }, 'До гармат!')));
  }

  function render(moved) {
    const v = current.view;
    const style = document.documentElement.style;
    for (const [name, value] of [['--accent', v.theme.accent], ['--accent-dark', v.theme.dark], ['--accent-light', v.theme.light]]) if (value) style.setProperty(name, value);
    const restart = !current.assigned && !v.ending && v.step > 0;
    actions.replaceChildren(...(restart ? [el('button.btn.btn-light', { type: 'button', onclick: () => { if (window.confirm('Почати гру спочатку? Набрані бали не збережуться.')) again(); } }, '↻', el('span', {}, ' Спочатку'))] : []));

    if (v.phase === 'brief') {
      unwatch();
      root.replaceChildren(briefing(v));
    } else {
      chart = drawMap(v);
      const lastOne = v.target.n === v.target.total || v.last?.ruined;
      const side = el('div.duel-side', {}, status(v), lastShot(v),
        v.phase === 'aim' && aimForm(v),
        v.phase === 'aim' && howto(v, false),
        v.phase === 'report' && !v.ending && el('button.btn.btn-primary', { type: 'button', onclick: next }, lastOne ? 'Наступне завдання' : 'Наступна ціль'));
      const field = el('section.duel-map', {}, toolbar(v), chart.wrap);
      const end = v.ending && el('div.duel-end', {},
        el(`article.card.story.end-${v.ending.kind}`, {}, el('h1', { tabIndex: -1 }, v.ending.title), el('p', {}, v.ending.text)),
        ending({ current, el, api, back, again, answers: v.answers, score: [el('b', {}, `${v.points.value} з ${v.points.max}`), ' балів'] }));
      root.replaceChildren(el('div.duel', {}, field, side), ...(end ? [end] : []));
      chart.paint();
    }
    if (moved) {
      window.scrollTo({ top: 0 });
      root.querySelector('h1')?.focus({ preventScroll: true });
    }
  }

  // Після помилки: якщо дія не відбулася — лишаємо введене, інакше беремо стан із сервера.
  async function send(action) {
    const { id, view } = current;
    try {
      return await api(`runs/${id}/act`, { step: view.step, action });
    } catch (err) {
      toast(err.message);
      if (err.status === 400) return null;
      try { current = await api(`runs/${id}`); } catch { /* лишаємо як є */ }
      render();
      return null;
    }
  }
  async function guard(work) {
    if (busy) return;
    busy = true;
    root.querySelectorAll('button.btn-primary').forEach((b) => { b.disabled = true; });
    try { await work(); } finally {
      busy = false;
      root.querySelectorAll('button.btn-primary').forEach((b) => { b.disabled = false; });
    }
  }

  const shoot = () => guard(async () => {
    const before = current.view;
    const done = await send({ type: 'fire', ...values, position: before.positions.length > 1 ? position : undefined });
    if (!done) return;
    const { last } = done.view;
    if (!calm()) {
      chart.wrap.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      await chart.fly(gun(before), last.shot, '#1d1d1d');
      if (last.bot) await chart.fly(last.movedTo || before.enemy, last.bot, '#7a1f14');
    }
    current = done;
    ruler = null;
    render();
    root.querySelector('.feedback')?.scrollIntoView({ block: 'nearest', behavior: calm() ? 'auto' : 'smooth' });
  });

  const next = () => guard(async () => {
    const done = await send({ type: 'next' });
    if (!done) return;
    current = done;
    values = {};
    position = done.view.position;
    ruler = null;
    if (!done.view.map.cm) tools.ruler = false;
    render(true);
  });

  const again = () => guard(async () => {
    try {
      current = await api('runs', { game: current.game.key, fresh: true });
      values = {};
      position = 0;
      render(true);
    } catch (err) { toast(err.message); }
  });

  render(false);
}
