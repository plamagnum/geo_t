// Проходження ігор: створити, зробити хід, завершити, повідомити сайт.
const Run = require('./models/Run');
const { games, describe } = require('./registry');

const SITE_API = (process.env.GEO_API_URL || 'http://backend:3000').replace(/\/$/, '');
const fail = (status, message) => Object.assign(new Error(message), { status });

function gameOf(key) {
  const game = games.get(String(key));
  if (!game) throw fail(404, 'Гру не знайдено');
  return game;
}

function playable(key) {
  const game = gameOf(key);
  if (!game.engine.create) throw fail(400, 'Ця гра запускається без збереження');
  return game;
}

const owner = (user) => ({
  userId: user.id, name: user.name || '', role: user.role || 'student', grade: user.grade ?? null, classLetter: user.classLetter || '', school: user.school || '',
});

const create = (user, game, ref = null) => Run.create({ ...owner(user), game: game.key, ref, state: game.engine.create(game.data) });

// Вільна гра: незавершену продовжуємо; fresh — почати спочатку (стару незавершену прибираємо).
async function startFree(user, key, { fresh = false } = {}) {
  const game = playable(key);
  const open = { userId: user.id, game: game.key, ref: null, status: 'playing' };
  if (fresh) await Run.deleteMany(open);
  else {
    const run = await Run.findOne(open).sort({ updatedAt: -1 });
    if (run) return run;
  }
  return create(user, game);
}

// Гра за завданням: одна на роботу, повторний запит повертає ту саму.
async function startAssigned(user, key, ref) {
  const game = playable(key);
  const existing = await Run.findOne({ ref });
  if (existing) return existing;
  try {
    return await create(user, game, ref);
  } catch (err) {
    if (err.code === 11000) return Run.findOne({ ref });
    throw err;
  }
}

async function load(id, user) {
  const run = /^[a-f\d]{24}$/i.test(String(id)) ? await Run.findById(id) : null;
  if (!run || (run.userId !== user.id && user.role !== 'admin')) throw fail(404, 'Гру не знайдено');
  return run;
}

function view(run, extra = {}) {
  const game = gameOf(run.game);
  return { id: String(run._id), game: describe(game), assigned: Boolean(run.ref), status: run.status, percent: run.percent, view: game.engine.view(game.data, run.state), ...extra };
}

// Хід. step — номер ходу, який бачить учень: подвійний клік чи друга вкладка не зроблять двох ходів.
async function act(run, step, action) {
  const game = gameOf(run.game);
  if (run.status !== 'playing') throw fail(409, 'Гру вже закінчено');
  if (step !== run.step) throw fail(409, 'Хід уже зроблено');
  const state = game.engine.act(game.data, run.state, action);
  const update = { state, step: state.step };
  if (state.done) {
    const result = game.engine.result(game.data, state);
    Object.assign(update, { status: 'finished', result, percent: result.percent, finishedAt: new Date() });
  }
  const next = await Run.findOneAndUpdate({ _id: run._id, step, status: 'playing' }, { $set: update }, { new: true });
  if (!next) throw fail(409, 'Хід уже зроблено');
  return next;
}

// Сайт не вірить нам на слово: дізнавшись про завершення, він сам забирає результат внутрішнім API.
async function notify(run) {
  if (!run.ref || run.status !== 'finished' || run.notified) return null;
  try {
    const res = await fetch(`${SITE_API}/api/internal/games/finished`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ submission: run.ref }),
      signal: AbortSignal.timeout(5000),
    });
    // 404 — роботу на сайті вже видалено, нагадувати немає про що.
    if (!res.ok && res.status !== 404) throw new Error(`сайт відповів ${res.status}`);
    await Run.updateOne({ _id: run._id }, { $set: { notified: true } });
    return res.ok ? (await res.json()).mark ?? null : null;
  } catch (err) {
    console.error('[ОЦІНКА]', String(run._id), err.message);
    return null;
  }
}

// Якщо сайт був недоступний — нагадуємо, доки не прийме. Заодно прибираємо покинуті вільні ігри.
async function housekeeping() {
  const waiting = await Run.find({ ref: { $type: 'string' }, status: 'finished', notified: false }).limit(50);
  for (const run of waiting) await notify(run);
  await Run.deleteMany({ ref: null, status: 'playing', updatedAt: { $lt: new Date(Date.now() - 30 * 86400_000) } });
}

module.exports = { startFree, startAssigned, load, view, act, notify, housekeeping, gameOf, fail };
