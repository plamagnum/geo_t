// Сцени: як показати змінні програми картинкою. Кожна сцена малює один стан
// ({ vars, prev, phase }): phase — idle (до запуску), play (анімація кроків), success, fail.
(function () {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isList = (v) => Array.isArray(v);

  // Що з'явилося і що зникло між двома списками (за значеннями, з повторами).
  function diff(prev, cur) {
    const left = isList(prev) ? [...prev] : [];
    const added = new Set();
    (isList(cur) ? cur : []).forEach((x, i) => {
      const j = left.findIndex((y) => JSON.stringify(y) === JSON.stringify(x));
      if (j >= 0) left.splice(j, 1);
      else added.add(i);
    });
    return { added, removed: isList(prev) ? left : [] };
  }

  // Python-індекс (з від'ємними) → звичайний, або null.
  function pyIndex(i, len) {
    if (!Number.isInteger(i)) return null;
    const k = i < 0 ? i + len : i;
    return k >= 0 && k < len ? k : null;
  }

  function train(el, level, { vars, prev, phase }) {
    const cfg = level.scene;
    const list = isList(vars[cfg.list]) ? vars[cfg.list] : [];
    const { added, removed } = diff(prev?.[cfg.list], list);
    const icon = (name) => cfg.icons?.[name] || '🚃';
    const cursor = cfg.cursor ? pyIndex(vars[cfg.cursor], list.length) : null;
    const wagons = list.map((w, i) => `
      <div class="wagon${i === 0 ? ' engine' : ''}${added.has(i) && phase === 'play' ? ' appear' : ''}${i === cursor && phase === 'play' ? ' cursor' : ''}">
        <div class="wagon-icon">${esc(icon(w))}</div>
        <div class="wagon-name">${esc(w)}</div>
        <div class="wagon-index">[${i}]</div>
      </div>`).join('');
    const drop = removed.length && phase === 'play'
      ? `<div class="dropped">${removed.map((w) => `<span class="leave">${esc(icon(w))} ${esc(w)}</span>`).join(' ')} — відчеплено</div>`
      : '';
    el.innerHTML = `
      <div class="scene-train ${phase}">
        <div class="sky">☁️ <span class="sun">☀️</span> ☁️</div>
        <div class="train-row">${wagons || '<div class="muted">Потяга ще немає</div>'}</div>
        <div class="rails"></div>
        ${drop}
        ${phase === 'success' ? '<div class="scene-note ok">Потяг вирушає! 🚂💨</div>' : ''}
        ${phase === 'fail' ? '<div class="scene-note bad">Диспетчер не випускає потяг 🚦</div>' : ''}
      </div>`;
  }

  function route(el, level, { vars, prev, phase }) {
    const cfg = level.scene;
    const list = isList(vars[cfg.list]) ? vars[cfg.list] : [];
    const before = isList(prev?.[cfg.list]) ? prev[cfg.list] : [];
    const stops = list.map((name, i) => `
      <div class="stop${before.length && before[i] !== name ? ' changed' : ''}">
        <div class="stop-dot"></div>
        <div class="stop-name">${esc(name)}</div>
        <div class="wagon-index">[${i}]</div>
      </div>`).join('');
    el.innerHTML = `
      <div class="scene-route ${phase}">
        <div class="route-line">${stops}</div>
        <div class="route-train">🚆</div>
        ${phase === 'success' ? `<div class="scene-note ok">Потяг прибуває до станції ${esc(list[list.length - 1] || '')}! 🎉</div>` : ''}
        ${phase === 'fail' ? '<div class="scene-note bad">Маршрут неправильний — потяг стоїть 🚦</div>' : ''}
      </div>`;
  }

  function boxes(el, level, { vars, phase }) {
    const cfg = level.scene;
    const src = isList(vars[cfg.source]) ? vars[cfg.source] : [];
    const dst = isList(vars[cfg.target]) ? vars[cfg.target] : null;
    const taken = new Set((dst || []).map((x) => JSON.stringify(x)));
    el.innerHTML = `
      <div class="scene-boxes ${phase}">
        <div class="shelf-title">Склад: ${esc(cfg.source)}</div>
        <div class="shelf">${src.map((b, i) => `
          <div class="box${taken.has(JSON.stringify(b)) ? ' picked' : ''}"><span>📦</span><b>${esc(b)}</b><div class="wagon-index">[${i}]</div></div>`).join('')}
        </div>
        <div class="truck-row">
          <div class="truck">🚚</div>
          <div class="truck-load">${dst ? (dst.length ? dst.map((b) => `<div class="box small"><span>📦</span><b>${esc(b)}</b></div>`).join('') : '<span class="muted">порожньо</span>') : `<span class="muted">${esc(cfg.target)} ще не створено</span>`}</div>
        </div>
        ${phase === 'success' ? '<div class="scene-note ok">Вантажівка поїхала з потрібними ящиками! 🚚💨</div>' : ''}
        ${phase === 'fail' ? '<div class="scene-note bad">Комірник: «Це не ті ящики!» 📋</div>' : ''}
      </div>`;
  }

  function grid(el, level, { vars, phase }) {
    const cfg = level.scene;
    const g = isList(vars[cfg.grid]) ? vars[cfg.grid] : [];
    const r = pyIndex(vars[cfg.row], g.length);
    const c = r != null && isList(g[r]) ? pyIndex(vars[cfg.col], g[r].length) : null;
    const rows = g.map((rowList, i) => `
      <tr><th>${i}</th>${(isList(rowList) ? rowList : []).map((cell, j) => {
        const here = i === r && j === c;
        const cls = here ? (phase === 'success' ? ' found' : phase === 'fail' ? ' wrong' : ' here') : '';
        return `<td class="cell${cls}"><span>${esc(cell)}</span>${here ? '<i class="robot">🤖</i>' : ''}</td>`;
      }).join('')}</tr>`).join('');
    const head = g.length && isList(g[0]) ? `<tr><th></th>${g[0].map((_, j) => `<th>${j}</th>`).join('')}</tr>` : '';
    el.innerHTML = `
      <div class="scene-grid ${phase}">
        <table class="island">${head}${rows}</table>
        <div class="grid-side">
          ${r == null || c == null ? '<div class="robot-wait">🤖 чекає координат</div>' : `<div>🤖 у клітинці [${r}][${c}]</div>`}
          ${phase === 'success' ? '<div class="scene-note ok">Скарб знайдено! 💎</div>' : ''}
          ${phase === 'fail' ? '<div class="scene-note bad">Тут порожньо… 🕳️</div>' : ''}
        </div>
      </div>`;
  }

  function counter(el, level, { vars, phase }) {
    const cfg = level.scene;
    const list = isList(vars[cfg.list]) ? vars[cfg.list] : [];
    const k = Number.isInteger(vars[cfg.counter]) ? vars[cfg.counter] : null;
    const total = vars[cfg.total];
    el.innerHTML = `
      <div class="scene-counter ${phase}">
        <div class="queue">${list.map((p, i) => `<span class="person${k != null && i < k ? ' counted' : ''}">${esc(p)}</span>`).join('')}</div>
        <div class="counter-row">
          <div class="counter-box"><div class="muted small">лічильник ${esc(cfg.counter)}</div><b>${k == null ? '—' : esc(k)}</b></div>
          <div class="counter-box"><div class="muted small">${esc(cfg.total)}</div><b>${total == null ? '—' : esc(total)}</b></div>
        </div>
        ${phase === 'success' ? '<div class="scene-note ok">Провідник: «Усі на місці, рушаємо!» 🎉</div>' : ''}
        ${phase === 'fail' ? '<div class="scene-note bad">Кількість не збігається 🤔</div>' : ''}
      </div>`;
  }

  // Числа стовпчиками (сортування): висота пропорційна значенню, переставлені — підсвічено.
  function bars(el, level, { vars, prev, phase }) {
    const cfg = level.scene;
    const list = isList(vars[cfg.list]) ? vars[cfg.list].filter((x) => typeof x === 'number') : [];
    const before = isList(prev?.[cfg.list]) ? prev[cfg.list] : null;
    const max = Math.max(1, ...list);
    const min = Math.min(...list, max);
    const h = (v) => 30 + ((v - min) / Math.max(1, max - min)) * 110;
    const people = ['🧑', '👧', '👦', '👩', '🧒', '👨'];
    el.innerHTML = `
      <div class="scene-bars ${phase}">
        <div class="bars-row">${list.map((v, i) => `
          <div class="bar-col${before && before[i] !== v ? ' moved' : ''}">
            <div class="bar-person">${people[(v * 7) % people.length]}</div>
            <div class="bar" style="height:${h(v).toFixed(0)}px"><b>${esc(v)}</b></div>
            <div class="wagon-index">[${i}]</div>
          </div>`).join('') || '<div class="muted">Список порожній</div>'}
        </div>
        ${cfg.unit ? `<div class="muted small">зріст, ${esc(cfg.unit)}</div>` : ''}
        ${phase === 'success' ? '<div class="scene-note ok">Шеренга готова! 🏅</div>' : ''}
        ${phase === 'fail' ? '<div class="scene-note bad">Учитель: «Ще раз — від найвищого!» 📣</div>' : ''}
      </div>`;
  }

  // Контроль квитків: черга, хто зараз біля дверей, і хто вже у вагоні.
  function gate(el, level, { vars, phase }) {
    const cfg = level.scene;
    const queue = isList(vars[cfg.queue]) ? vars[cfg.queue] : [];
    const allowed = isList(vars[cfg.allowed]) ? vars[cfg.allowed] : null;
    const current = vars[cfg.current];
    const at = queue.indexOf(current);
    const done = phase === 'success' || phase === 'fail';
    const people = queue.map((name, i) => {
      const inside = allowed && allowed.includes(name);
      const checked = done || (at >= 0 && i < at) || inside;
      const cls = inside ? ' in' : checked && allowed ? ' out' : i === at ? ' here' : '';
      const mark = inside ? '🎫' : checked && allowed ? '⛔' : i === at ? '🔎' : '🙂';
      return `<div class="gate-person${cls}"><span>${mark}</span><b>${esc(name)}</b></div>`;
    }).join('');
    el.innerHTML = `
      <div class="scene-gate ${phase}">
        <div class="gate-queue">${people}</div>
        <div class="gate-wagon"><span class="gate-door">🚃</span>
          <div>${allowed ? (allowed.length ? allowed.map((n) => `<span class="pill">${esc(n)}</span>`).join(' ') : '<span class="muted">у вагоні порожньо</span>') : '<span class="muted">посадка ще не почалась</span>'}</div>
        </div>
        ${phase === 'success' ? '<div class="scene-note ok">Посадку завершено, потяг рушає! 🚆</div>' : ''}
        ${phase === 'fail' ? '<div class="scene-note bad">У вагоні не ті пасажири 🤔</div>' : ''}
      </div>`;
  }

  const SCENES = { train, route, boxes, grid, counter, bars, gate };

  function render(el, level, state) {
    const fn = SCENES[level.scene?.type];
    if (fn) fn(el, level, { vars: state.vars || {}, prev: state.prev || null, phase: state.phase || 'idle' });
    else el.innerHTML = '';
  }

  window.Scenes = { render };
})();
