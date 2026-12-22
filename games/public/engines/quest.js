// Екран текстового квесту. Усе, що тут видно, надіслав сервер: правильних відповідей серед цього немає.
export function start({ root, actions, run, el, api, toast, back }) {
  let current = run;
  let busy = false;

  const signed = (n) => `${n > 0 ? '+' : '−'}${Math.abs(n)}`;
  const deltaChip = (d) => (d.item
    ? el(`span.delta.${d.diff > 0 ? 'gain' : 'loss'}`, {}, `${d.icon} ${d.diff > 0 ? 'Здобуто' : 'Втрачено'}: ${d.item}`)
    : el(`span.delta.${d.diff > 0 ? 'gain' : 'loss'}`, {}, `${d.icon} ${d.label} ${signed(d.diff)}`));

  function meter(m) {
    const part = m.value / m.max;
    const level = part <= 0.25 ? 'crit' : part <= 0.5 ? 'warn' : 'ok';
    return el('div.meter', {},
      el('div.meter-row', {}, el('span', {}, `${m.icon} ${m.label}`), el('b', {}, String(m.value))),
      el('div.meter-track', { role: 'progressbar', 'aria-label': m.label, 'aria-valuemin': 0, 'aria-valuemax': m.max, 'aria-valuenow': m.value },
        el(`div.meter-fill.${level}`, { style: `width:${Math.round(part * 100)}%` })));
  }

  // Що дав попередній вибір: правильно чи ні, пояснення, зміни запасів.
  function feedback(last) {
    if (!last || (!last.check && !last.notes.length && !last.deltas.length)) return null;
    const box = el(`section.feedback${last.check ? (last.right ? '.right' : '.wrong') : ''}`, {});
    if (last.check) {
      box.append(el('p.verdict', {}, last.right ? '✓ Правильно' : '✗ Неправильно'));
      if (!last.right) box.append(el('p', {}, 'Правильна відповідь: ', el('b', {}, last.correct)));
      box.append(el('p', {}, last.why));
    }
    last.notes.forEach((n) => box.append(el('p.note', {}, n)));
    if (last.deltas.length) box.append(el('div.deltas', {}, last.deltas.map(deltaChip)));
    return box;
  }

  function panel(v) {
    const parts = [];
    if (v.track) {
      const track = el('div.track', {}, el('img', { src: `library/${current.game.key}/${v.track.image}`, alt: v.track.alt }));
      if (v.track.marker) track.append(el('span.track-marker', { style: `left:${v.track.marker.x}%;top:${v.track.marker.y}%`, title: 'Ви тут' }, v.track.marker.icon));
      else track.append(el('span.track-fog', {}, '🌫 Де ми — невідомо'));
      parts.push(track);
    }
    if (v.gauges.length) parts.push(el('div.gauges', {}, v.gauges.map((g) => el('div.gauge', {}, el('span', {}, `${g.icon} ${g.label}`), el('b', {}, g.value)))));
    if (v.meters.length) parts.push(el('div.meters', {}, v.meters.map(meter)));
    parts.push(el('div.items', {},
      el('p.panel-title', {}, 'Рюкзак'),
      v.items.length ? v.items.map((i) => el('details.item', {}, el('summary', {}, `${i.icon} ${i.name}`), el('p', {}, i.about))) : el('p.muted', {}, 'Поки порожній')));
    return el('aside.panel', { 'aria-label': 'Прилади й запаси' }, parts);
  }

  const paragraph = (t) => el('p', {}, t);

  function story(v) {
    const s = v.scene;
    const box = el(`article.card.story${s.ending ? `.end-${s.ending}` : ''}`, {},
      el('p.place', {}, s.place),
      el('h1', { tabIndex: -1 }, s.title),
      s.text.map(paragraph));
    if (s.table) {
      box.append(el('div.table-wrap', {}, el('table', {},
        el('thead', {}, el('tr', {}, s.table.head.map((h) => el('th', {}, h)))),
        el('tbody', {}, s.table.rows.map((r) => el('tr', {}, r.map((c, i) => el('td', { 'data-label': s.table.head[i] }, c))))))));
    }
    if (s.image) {
      box.append(el('figure', {}, el('img', { src: `library/${current.game.key}/${s.image.src}`, alt: s.image.alt }), s.image.caption && el('figcaption', {}, s.image.caption)));
    }
    return box;
  }

  function choices(v) {
    const s = v.scene;
    const box = el('section.choices', { 'aria-label': 'Що робити' });
    if (s.question) box.append(el('p.question', {}, el('span.badge', {}, `Рішення ${v.progress.answered + 1} з ${v.progress.total}`), ' ', s.question));
    s.choices.forEach((c) => box.append(el('button.choice', { type: 'button', disabled: Boolean(c.locked), onclick: () => choose(c.id) }, el('span', {}, c.text), c.locked && el('small', {}, c.locked))));
    return box;
  }

  function finale(v) {
    const p = v.progress;
    const box = el('section.card.finale', {},
      el('p.score', {}, el('b', {}, `${p.right} з ${p.total}`), ' правильних рішень'),
      current.mark !== undefined && current.mark !== null && el('p', {}, 'Оцінка за спробу: ', el('b.mark', {}, String(current.mark))),
      p.answered < p.total && el('p.muted', {}, `До ${p.total - p.answered} рішень дійти не вдалося, тому їх не зараховано.`),
      el('div.row', {},
        !current.assigned && el('button.btn.btn-primary', { type: 'button', onclick: again }, '↻ Зіграти ще раз'),
        el('a.btn', { href: back() }, current.assigned ? 'До завдань' : 'До ігор')));
    const review = el('section.card.review', {}, el('h2', {}, 'Ваші рішення'), v.answers.length ? el('ol', {}, v.answers.map((a) => el(`li.${a.right ? 'right' : 'wrong'}`, {},
      el('p', {}, el('b', {}, a.question)),
      el('p', {}, a.right ? '✓ ' : '✗ ', a.picked),
      !a.right && el('p', {}, 'Правильно: ', el('b', {}, a.correct)),
      el('p.muted', {}, a.why)))) : el('p.muted', {}, 'Жодного рішення не було.'));
    const records = el('section.card.records', { hidden: true });
    api(`games/${current.game.key}/records`).then(({ rows }) => {
      if (!rows.length) return;
      records.hidden = false;
      records.append(el('h2', {}, 'Найкращі результати'), el('ol', {}, rows.map((r) => el(r.me ? 'li.me' : 'li', {}, `${r.name}${r.grade ? `, ${r.grade}${r.classLetter ? `-${r.classLetter}` : ''}` : ''} — ${r.percent}%`))));
    }).catch(() => {});
    return [box, review, records];
  }

  async function choose(id) {
    if (busy) return;
    busy = true;
    root.querySelectorAll('.choice').forEach((b) => { b.disabled = true; });
    try {
      current = await api(`runs/${current.id}/act`, { step: current.view.step, action: { choice: id } });
      render(true);
    } catch (err) {
      toast(err.message);
      // Хід міг зробитися в іншій вкладці або відповідь загубилася — показуємо стан із сервера.
      try { current = await api(`runs/${current.id}`); } catch { /* лишаємо як є */ }
      render(false);
    } finally {
      busy = false;
    }
  }

  async function again() {
    if (busy) return;
    busy = true;
    try {
      current = await api('runs', { game: current.game.key, fresh: true });
      render(true);
    } catch (err) { toast(err.message); } finally { busy = false; }
  }

  function render(moved) {
    const v = current.view;
    const style = document.documentElement.style;
    if (v.theme.accent) style.setProperty('--accent', v.theme.accent);
    if (v.theme.dark) style.setProperty('--accent-dark', v.theme.dark);
    if (v.theme.light) style.setProperty('--accent-light', v.theme.light);
    const restart = !current.assigned && !v.scene.ending && v.step > 0;
    actions.replaceChildren(...(restart ? [el('button.btn.btn-light', { type: 'button', onclick: () => { if (window.confirm('Почати квест спочатку? Пройдене не збережеться.')) again(); } }, '↻', el('span', {}, ' Спочатку'))] : []));
    const main = el('div.quest-main', {}, feedback(v.last), story(v), v.scene.ending ? finale(v) : choices(v));
    root.replaceChildren(el('div.quest', {}, panel(v), main));
    if (moved) {
      window.scrollTo({ top: 0 });
      root.querySelector('h1').focus({ preventScroll: true });
    }
  }

  render(false);
}
