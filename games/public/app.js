// Спільна оболонка ігор: вхід, запуск, помилки. Саму гру малює екран рушія (engines/<ключ>.js).
//   #/play/<гра>  — вільна гра (незавершена продовжується)
//   #/run/<id>    — конкретне проходження (так відкриваються завдання вчителя)
const root = document.getElementById('root');
const titleBox = document.getElementById('game-title');
const actions = document.getElementById('actions');
const back = document.getElementById('back');
const toastBox = document.getElementById('toast');

// el('p.note', { onclick }, 'текст', вузол…) — текст завжди вставляється як текст, не як HTML.
export function el(spec, props = {}, ...children) {
  const [tag, ...classes] = spec.split('.');
  const node = document.createElement(tag || 'div');
  if (classes.length) node.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k in node && k !== 'list') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

let toastTimer = 0;
export function toast(message) {
  toastBox.textContent = message;
  toastBox.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastBox.hidden = true; }, 5000);
}

export async function api(path, body) {
  let res;
  try {
    res = await fetch(`api/${path}`, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error('Немає зв’язку. Перевірте інтернет і спробуйте ще раз.'), { status: 0 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Сервер відповів ${res.status}`), { status: res.status });
  return data;
}

function message(text, ...buttons) {
  root.className = 'page';
  root.replaceChildren(el('div.card.center', {}, el('p', {}, text), el('div.row', {}, buttons)));
}

function showError(err) {
  if (err.status === 401) {
    message('Щоб грати, увійдіть на сайті уроків.', el('a.btn.btn-primary', { href: `/login?next=${encodeURIComponent(location.pathname + location.hash)}` }, 'Увійти'));
  } else {
    message(err.message, el('button.btn', { type: 'button', onclick: open }, 'Спробувати ще раз'));
  }
}

function setGame(game, user) {
  titleBox.textContent = `${game.icon} ${game.title}`;
  document.title = game.title;
  if (user?.role === 'admin') back.href = '/admin/games';
}

async function open() {
  const [, kind, id] = location.hash.split('/');
  actions.replaceChildren();
  document.documentElement.removeAttribute('style');
  try {
    if (kind === 'play' && id) {
      const { game, user } = await api(`games/${encodeURIComponent(id)}`);
      setGame(game, user);
      const run = ['page', 'duel'].includes(game.engine) ? { game, user } : await api('runs', { game: id });
      await start(run);
    } else if (kind === 'run' && id) {
      const run = await api(`runs/${encodeURIComponent(id)}`);
      const { game, user } = await api(`games/${encodeURIComponent(run.game.key)}`);
      setGame(game, user);
      if (run.assigned) back.href = user.role === 'admin' ? '/admin/results' : '/student';
      if (run.assigned) back.querySelector('span').textContent = user.role === 'admin' ? 'Результати' : 'Завдання';
      await start(run);
    } else {
      location.replace('/');
    }
  } catch (err) {
    showError(err);
  }
}

async function start(run) {
  const screen = await import(`./engines/${run.game.engine}.js`);
  root.className = 'page';
  root.replaceChildren();
  screen.start({ root, actions, run, el, api, toast, back: () => back.href });
}

window.addEventListener('hashchange', open);
open();
