// Екран «Гармати»: карта, прилади, введення координат, політ ядер. Куди впало ядро, вирішує сервер.
import { ending } from '../ending.js';

const NS = 'http://www.w3.org/2000/svg';
const W = 1000;
// Поля для підписів сітки, у пікселях екрана.
const GUTTER = { left: 34, bottom: 24 };
const svg = (tag, attrs = {}, ...children) => {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v);
  node.append(...children.flat(Infinity).filter(Boolean));
  return node;
};
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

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
      const halo = { 'paint-order': 'stroke', stroke: '#fff', 'stroke-width': 3.5 * px, 'stroke-linejoin': 'round' };
      const text = (x, y, label, attrs = {}) => svg('text', { x, y, 'font-size': 13 * px, 'font-weight': 700, fill: '#1d2b33', 'dominant-baseline': 'central', ...halo, ...attrs }, label);
      const { image } = v.map;
      const parts = [svg('clipPath', { id: 'frame' }, svg('rect', { x: 0, y: 0, width: W, height: H })), svg('image', { href: `library/${current.game.key}/${image.src}`, x: image.x * W, y: image.y * H, width: image.w * W, height: image.h * H, preserveAspectRatio: 'none' })];

      // Малюнок ширший за вікно карти — закриваємо зайве полями.
      parts.push(svg('path', { d: `M${-GUTTER.left * px} 0H0V${H}H${W}V${H + GUTTER.bottom * px}H${-GUTTER.left * px}Z`, fill: '#fff' }), svg('rect', { x: 0, y: 0, width: W, height: H, fill: 'none', stroke: '#33424c', 'stroke-width': 1.5 * px }));
      for (const g of v.map.grid) {
        const at = g.at * (g.axis === 'x' ? W : H);
        const line = g.axis === 'x' ? { x1: at, x2: at, y1: 0, y2: H } : { y1: at, y2: at, x1: 0, x2: W };
        parts.push(svg('line', { ...line, stroke: g.strong ? '#17496b' : '#3f6f8e', 'stroke-opacity': g.strong ? 0.95 : 0.5, 'stroke-width': (g.strong ? 2.6 : 1) * px }));
      }
      for (const g of v.map.grid) {
        if (g.axis === 'x') parts.push(text(Math.min(g.at * W, W - 11 * px), H + 13 * px, g.label, { 'text-anchor': 'middle', stroke: 'none' }));
        else parts.push(text(-5 * px, Math.max(8 * px, Math.min(g.at * H, H - 6 * px)), g.label, { 'text-anchor': 'end', stroke: 'none' }));
      }

      if (tools.protractor && v.map.protractor) parts.push(drawProtractor(P(gun(v)), px));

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

      if (ruler) {
        const [a, b] = ruler.map(P);
        const cm = v.map.cm ? Math.hypot((ruler[0].x - ruler[1].x) * v.map.cm, ((ruler[0].y - ruler[1].y) * v.map.cm) / v.map.aspect) : 0;
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        parts.push(svg('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: '#7a1fa2', 'stroke-width': 2 * px }),
          ...[a, b].map((q) => svg('circle', { cx: q[0], cy: q[1], r: 3 * px, fill: '#7a1fa2' })),
          cm > 0.05 && text(mid[0], mid[1] - 13 * px, `${cm.toFixed(1).replace('.', ',')} см`, { 'text-anchor': 'middle', fill: '#5d1480', 'font-size': 15 * px }));
      }
      box.replaceChildren(...parts);
      return { px, enemy };
    }

    const arrow = (x, y, c, px) => {
      const [a, b] = [x + c.dx * 13 * px, y + c.dy * 13 * px];
      const [m, n] = [x + c.dx * 34 * px, y + c.dy * 34 * px];
      const [sx, sy] = [-c.dy * 5 * px, c.dx * 5 * px];
      return `M${a} ${b}L${m} ${n}M${m - c.dx * 8 * px + sx} ${n - c.dy * 8 * px + sy}L${m} ${n}L${m - c.dx * 8 * px - sx} ${n - c.dy * 8 * px - sy}`;
    };

    function drawProtractor([cx, cy], px) {
      const R = Math.max(118 * px, 210);
      const at = (deg, r) => [cx + Math.sin((deg * Math.PI) / 180) * r, cy - Math.cos((deg * Math.PI) / 180) * r];
      const parts = [svg('circle', { cx, cy, r: R, fill: '#fff', 'fill-opacity': 0.28, stroke: '#33424c', 'stroke-width': 1.2 * px })];
      for (let deg = 0; deg < 360; deg += 5) {
        const long = deg % 30 === 0 ? 14 : deg % 10 === 0 ? 9 : 5;
        const [a, b] = [at(deg, R), at(deg, R - long * px)];
        parts.push(svg('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: '#33424c', 'stroke-width': (deg % 10 ? 0.8 : 1.4) * px }));
        if (deg % 30 === 0) {
          const [x, y] = at(deg, R - 25 * px);
          parts.push(svg('text', { x, y, 'font-size': 11.5 * px, 'font-weight': 700, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: '#1d2b33', 'paint-order': 'stroke', stroke: '#fff', 'stroke-width': 3 * px }, `${deg}`));
        }
      }
      // Промінь від гармати продовжуємо до шкали: ціль може бути ближче, ніж край транспортира.
      const [a, b] = ruler ? ruler.map(P) : [];
      const length = ruler ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
      if (length > 10 * px && Math.hypot(a[0] - cx, a[1] - cy) < 2) {
        parts.push(svg('line', { x1: cx, y1: cy, x2: cx + ((b[0] - a[0]) / length) * R, y2: cy + ((b[1] - a[1]) / length) * R, stroke: '#7a1fa2', 'stroke-width': 1.4 * px, 'stroke-dasharray': `${5 * px} ${4 * px}` }));
      }
      return svg('g', { 'clip-path': 'url(#frame)' }, parts);
    }

    // Лінійка: тягнемо відрізок; біля гармати чи цілі кінець «прилипає».
    const pointAt = (e) => {
      const r = box.getBoundingClientRect();
      const size = { x: r.width - GUTTER.left, y: r.height - GUTTER.bottom };
      const p = { x: (e.clientX - r.left - GUTTER.left) / size.x, y: (e.clientY - r.top) / size.y };
      const magnets = [...v.positions, v.enemy];
      const near = magnets.find((m) => Math.hypot((m.x - p.x) * size.x, (m.y - p.y) * size.y) < 14);
      return near ? { x: near.x, y: near.y } : { x: Math.max(0, Math.min(1, p.x)), y: Math.max(0, Math.min(1, p.y)) };
    };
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
      const [a, b] = [P(from), P(to)];
      const lift = Math.hypot(a[0] - b[0], a[1] - b[1]) * 0.28;
      const ball = svg('circle', { r: 5 * px, fill: color });
      box.append(ball);
      const time = 750;
      const t0 = performance.now();
      await new Promise((ok) => {
        const frame = (now) => {
          const t = Math.min(1, (now - t0) / time);
          ball.setAttribute('cx', a[0] + (b[0] - a[0]) * t);
          ball.setAttribute('cy', a[1] + (b[1] - a[1]) * t - 4 * lift * t * (1 - t));
          ball.setAttribute('r', (5 + 5 * Math.sin(Math.PI * t)) * px);
          if (t < 1 && box.isConnected) requestAnimationFrame(frame); else ok();
        };
        requestAnimationFrame(frame);
      });
      ball.remove();
      box.append(svg('circle', { cx: b[0], cy: b[1], r: 16 * px, class: 'boom', fill: '#f08a24' }), svg('circle', { cx: b[0], cy: b[1], r: 8 * px, class: 'boom', fill: '#ffd76a' }));
      await wait(380);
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
