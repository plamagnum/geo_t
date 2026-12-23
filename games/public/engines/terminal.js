import { ending } from '../ending.js';

// Екран «термінала». Команди виконує сервер над вигаданими файлами; тут — лише введення й показ.
export function start({ root, actions, run, el, api, toast, back }) {
  let current = run;
  let busy = false;
  let recall = 0; // скільки кроків назад за історією команд
  const narrow = () => window.matchMedia('(max-width: 900px)').matches;

  // `команда` і **важливе** в текстах справи.
  const rich = (text) => text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).filter(Boolean).map((p) => (p[0] === '`' ? el('code', {}, p.slice(1, -1)) : p.startsWith('**') ? el('b', {}, p.slice(2, -2)) : p));

  // ------------------------------------------------------------- Термінал
  const log = el('div.term-log', { role: 'log', 'aria-label': 'Вивід термінала', tabIndex: 0 });
  const prompt = el('label.term-prompt', { htmlFor: 'cmd' });
  const input = el('input.term-input', { id: 'cmd', type: 'text', maxLength: 300, autocomplete: 'off', autocapitalize: 'off', spellcheck: false, enterKeyHint: 'send', 'aria-label': 'Команда' });
  input.setAttribute('autocorrect', 'off');
  const line = el('form.term-line', { onsubmit: (e) => { e.preventDefault(); if (input.value.trim()) send({ type: 'cmd', line: input.value }); } }, prompt, input, el('button.term-run', { type: 'submit' }, '⏎', el('span', {}, ' Виконати')));
  const chips = el('div.term-chips', { 'aria-label': 'Швидке введення' });
  const term = el('section.term', { onclick: () => { if (!String(window.getSelection()) && !narrow()) input.focus(); } }, el('div.term-bar', { 'aria-hidden': 'true' }, el('i'), el('i'), el('i'), el('span', {}, 'Термінал')), log, line);
  const side = el('div.term-side', {});
  const wrap = el('div.terminal', {}, side, el('div.term-main', {}, term, chips));

  function put(text) {
    input.value = text;
    input.focus();
    input.setSelectionRange(text.length, text.length);
  }

  const history = () => current.view.log.filter((l) => l.cmd !== undefined).map((l) => l.cmd);

  // Доповнення назви клавішею Tab: спершу з поточної теки, шляхи з «/» — за списком тек.
  function complete() {
    const v = current.view;
    const word = /[^\s|]*$/.exec(input.value)[0];
    if (!word) return;
    const options = word.startsWith('/') ? v.dirs.filter((d) => d !== '/').map((d) => `${d}/`) : v.names;
    const found = options.filter((n) => n.startsWith(word) && n !== word);
    if (!found.length) return;
    let common = found[0];
    for (const f of found) while (!f.startsWith(common)) common = common.slice(0, -1);
    if (common.length > word.length) put(input.value.slice(0, -word.length) + common);
    else toast(`Варіанти: ${found.slice(0, 8).join('  ')}`);
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && !e.shiftKey && /[^\s|]$/.test(input.value)) { e.preventDefault(); complete(); } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const all = history();
      recall = Math.min(all.length, Math.max(0, recall + (e.key === 'ArrowUp' ? 1 : -1)));
      e.preventDefault();
      put(recall ? all[all.length - recall] : '');
    } else recall = 0;
  });

  function drawTerminal(v) {
    log.replaceChildren(...v.log.map((l) => (l.system
      ? el('div.sys', {}, l.out.join('\n'))
      : el('div', {}, el('div.cmd', {}, el('span', {}, l.prompt), ` ${l.cmd}`), l.out.length ? el(l.error ? 'div.err' : 'div', {}, l.out.join('\n')) : null))));
    log.scrollTop = log.scrollHeight;
    prompt.replaceChildren(el('bdi', { dir: 'ltr' }, v.prompt));
    const chip = (text, kind, click) => el(`button.chip${kind}`, { type: 'button', onclick: click }, text);
    chips.replaceChildren(
      ...v.chapter.commands.map((c) => chip(c.trim(), '', () => put(c.trimStart().startsWith('|') ? `${input.value.trimEnd()}${c}` : c))),
      ...v.names.slice(0, 10).map((n) => chip(n, '.file', () => put(`${input.value}${/^\S*$/.test(input.value) && input.value ? ' ' : ''}${n}`))));
  }

  // ------------------------------------------------------------- Завдання
  function feedback(last) {
    if (!last) return null;
    const head = { right: `✓ ${last.title}: правильно${last.points ? `, +${last.points}` : ''}`, wrong: `✗ Не так: ${last.shown || ''}`, lost: `${last.title}: розв'язок показано` }[last.kind];
    return el(`section.feedback.${last.kind === 'right' ? 'right' : 'wrong'}`, { role: 'status' },
      el('p.verdict', {}, head),
      last.hint && el('p', {}, rich(last.hint)),
      last.correct && el('p', {}, 'Правильно: ', el('b', {}, last.correct)),
      el('p', {}, rich(last.text)));
  }

  function form(t) {
    if (t.kind === 'choice') return el('div.choices', {}, t.options.map((o) => el('button.choice', { type: 'button', onclick: () => send({ type: 'answer', value: o.id }) }, el('span', {}, rich(o.text)))));
    if (t.kind !== 'text') return el('p.muted', {}, 'Виконайте командою в терміналі.');
    const field = el('input', { type: 'text', id: 'answer', maxLength: 200, placeholder: t.placeholder, autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
    return el('form.answer', { onsubmit: (e) => { e.preventDefault(); if (field.value.trim()) send({ type: 'answer', value: field.value }); } },
      el('label', { htmlFor: 'answer' }, 'Ваша відповідь'), el('div.row', {}, field, el('button.btn.btn-primary', { type: 'submit' }, 'Перевірити')));
  }

  function drawTask(v) {
    const t = v.task;
    const typed = side.querySelector('#answer')?.value;
    const steps = el('ol.steps', { 'aria-label': 'Розділи' }, v.chapters.map((c, i) => el(`li.${c.state}`, { title: c.title, 'aria-current': c.state === 'now' ? 'step' : null }, el('span', {}, c.state === 'done' ? '✓' : String(i + 1)), c.title)));
    const card = el('section.card.task-card', {},
      el('p.place', {}, `${v.chapter.title}: завдання ${t.n} з ${t.total}`),
      el('h1', { tabIndex: -1 }, t.title),
      el('p', {}, rich(t.text)),
      form(t),
      t.hints.length ? el('div.hints', {}, t.hints.map((h) => el('p', {}, '💡 ', rich(h)))) : null,
      el('div.task-foot', {},
        el('span.muted', {}, t.scored ? `Можна отримати балів: ${t.worth}` : 'Навчальне завдання, без балів'),
        t.canHint && el('button.btn', { type: 'button', onclick: () => send({ type: 'hint' }) }, t.scored ? '💡 Підказка (−1 бал)' : '💡 Підказка')));
    side.replaceChildren(el('div.card.score-row', {}, steps, el('p', {}, 'Бали: ', el('b', {}, `${v.points.value} з ${v.points.max}`))), ...[feedback(v.last), card].filter(Boolean));
    return typed;
  }

  async function send(action) {
    if (busy) return;
    busy = true;
    const before = current.view;
    const fromTerminal = action.type === 'cmd';
    try {
      current = await api(`runs/${current.id}/act`, { step: before.step, action });
      if (fromTerminal) { input.value = ''; recall = 0; }
      render(before, fromTerminal);
    } catch (err) {
      toast(err.message);
      // Хід міг зробитися в іншій вкладці або відповідь загубилася — показуємо стан із сервера.
      if (err.status === 409 || !err.status) { try { current = await api(`runs/${current.id}`); render(before, fromTerminal); } catch { /* лишаємо як є */ } }
    } finally { busy = false; }
  }

  async function again() {
    if (busy) return;
    busy = true;
    try {
      current = await api('runs', { game: current.game.key, fresh: true });
      render(null);
    } catch (err) { toast(err.message); } finally { busy = false; }
  }

  function finale(v) {
    const e = v.ending;
    root.replaceChildren(el('div.term-end', {},
      feedback(v.last),
      el(`article.card.story.end-${e.kind}`, {}, el('h1', { tabIndex: -1 }, e.title), e.text.map((t) => el('p', {}, t))),
      ending({ current, el, api, back, again, answers: v.answers, score: [el('b', {}, `${v.points.value} з ${v.points.max}`), ' балів'], note: 'Зеленим позначено завдання, розв’язані з першої спроби й без підказок.' })));
    window.scrollTo({ top: 0 });
    root.querySelector('h1').focus({ preventScroll: true });
  }

  function render(before, fromTerminal) {
    const v = current.view;
    const style = document.documentElement.style;
    for (const [name, key] of [['--accent', 'accent'], ['--accent-dark', 'dark'], ['--accent-light', 'light']]) if (v.theme[key]) style.setProperty(name, v.theme[key]);
    actions.replaceChildren(...(!current.assigned && !v.ending && v.step > 0 ? [el('button.btn.btn-light', { type: 'button', onclick: () => { if (window.confirm('Почати справу спочатку? Пройдене не збережеться.')) again(); } }, '↻', el('span', {}, ' Спочатку'))] : []));
    if (v.ending) { finale(v); return; }
    if (!wrap.isConnected) root.replaceChildren(wrap);
    const moved = !before || before.task?.title !== v.task.title || before.task.worth !== v.task.worth || before.last !== v.last && JSON.stringify(before.last) !== JSON.stringify(v.last);
    // Звичайна команда змінює лише термінал: картка завдання й почата відповідь лишаються на місці.
    if (moved) {
      const typed = drawTask(v);
      const field = side.querySelector('#answer');
      if (field && typed && before?.task?.title === v.task.title) field.value = typed;
    }
    drawTerminal(v);
    if (!before) { if (!narrow()) input.focus(); return; }
    if (moved && narrow()) window.scrollTo({ top: 0 });
    if (fromTerminal || !narrow()) (moved && !fromTerminal && v.last?.kind === 'wrong' && side.querySelector('#answer') || input).focus({ preventScroll: true });
  }

  render(null);
}
