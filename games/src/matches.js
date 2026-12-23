// Партії на двох: виклик, приєднання, ходи, час на раунд, реванш. Правила гри — у рушії duel.
const Match = require('./models/Match');
const { games, describe } = require('./registry');
const { fail } = require('./runs');

const PACES = [60, 120, 180];
const GRACE = 3000; // запас на повільний інтернет після того, як час вийшов
const FRESH = 20_000; // виклик видно в списку, доки творець на сторінці
const KEEP_DAYS = 180;

function gameOf(key) {
  const game = games.get(String(key));
  if (!game || game.engine.key !== 'duel') throw fail(404, 'Гру не знайдено');
  return game;
}
const isTeacher = (user) => user.role === 'admin';
const person = (user) => ({ userId: user.id, name: user.name || '', role: user.role || 'student', grade: user.grade ?? undefined, classLetter: user.classLetter || '' });
const seat = (match, user) => match.players.findIndex((p) => p.userId === user.id);
const label = (p) => ({ name: p.userId ? p.name : 'Бот', grade: p.grade ?? null, classLetter: p.classLetter || '', bot: !p.userId });
const timer = (match) => new Date(Date.now() + match.pace * 1000);

function view(match, user) {
  const game = gameOf(match.game);
  const me = seat(match, user);
  return {
    id: String(match._id), rev: match.rev, status: match.status, code: match.status === 'waiting' ? match.code : '', mode: match.mode, pace: match.pace, bot: match.bot, invited: Boolean(match.invited),
    game: describe(game),
    me: label(match.players[me]), foe: match.players[1 - me] ? label(match.players[1 - me]) : null,
    left: match.deadline && !match.bot ? Math.max(0, match.deadline.getTime() - Date.now()) : null,
    next: match.next || null,
    view: match.status === 'waiting' ? null : game.engine.view(game.data, match.state, me),
  };
}

async function load(id, user) {
  const match = /^[a-f\d]{24}$/i.test(String(id)) ? await Match.findById(id) : null;
  if (!match || seat(match, user) < 0) throw fail(404, 'Гру не знайдено');
  return match;
}

// Обидва гравці можуть діяти водночас, тож зміна записується, лише якщо партію за цей час ніхто не змінив;
// інакше читаємо свіжий стан і повторюємо. change повертає нові поля або null — змінювати нічого.
async function mutate(match, change) {
  let current = match;
  for (let i = 0; i < 6; i += 1) {
    const fields = change(current);
    if (!fields) return current;
    const next = await Match.findOneAndUpdate({ _id: current._id, rev: current.rev }, { $set: fields, $inc: { rev: 1 } }, { new: true });
    if (next) return next;
    current = await Match.findById(current._id);
    if (!current) throw fail(404, 'Гру не знайдено');
  }
  throw fail(409, 'Не вдалося зберегти хід. Спробуйте ще раз.');
}

// Новий стан партії: бот відповідає одразу, для нового раунду час іде з початку.
function moved(match, state) {
  const { engine, data } = gameOf(match.game);
  const next = match.bot && !state.done ? engine.bot(data, state, 1, match.bot) : state;
  const fields = { state: next };
  if (next.done) Object.assign(fields, { status: 'finished', finishedAt: new Date(), deadline: null });
  else if (next.round !== match.state.round || next.phase !== match.state.phase) fields.deadline = timer(match);
  return fields;
}

// З ботом час не обмежено: можна спокійно розібратися з картою.
const expired = (match) => match.status === 'playing' && match.deadline && !match.bot && Date.now() > match.deadline.getTime() + GRACE;
function settle(match) {
  return mutate(match, (m) => {
    if (!expired(m)) return null;
    const { engine, data } = gameOf(m.game);
    return moved(m, engine.timeout(data, m.state));
  });
}

const activeOf = (user, game) => Match.findOne({ 'players.userId': user.id, game, status: { $in: ['waiting', 'playing'] } }).sort({ createdAt: -1 });

async function lobby(user, key) {
  const game = gameOf(key);
  const active = await activeOf(user, game.key);
  const filter = { game: game.key, status: 'waiting', invited: null, seenAt: { $gt: new Date(Date.now() - FRESH) }, 'players.userId': { $ne: user.id } };
  if (!isTeacher(user)) filter.school = user.school || '';
  const open = await Match.find(filter).select('players mode pace').sort({ createdAt: 1 }).limit(40).lean();
  const mine = await Match.find({ 'players.userId': user.id, game: game.key, status: 'finished' }).select('players state.winner bot').sort({ finishedAt: -1 }).limit(200).lean();
  const won = (list) => list.filter((m) => m.state.winner !== null && m.players[m.state.winner].userId === user.id).length;
  const real = mine.filter((m) => !m.bot);
  return {
    active: active ? String(active._id) : null,
    open: open.map((m) => ({ id: String(m._id), host: label(m.players[0]), mode: m.mode, pace: m.pace })),
    record: { games: real.length, won: won(real) },
    rules: Object.values(game.data.objects).map(({ name, icon, about, lost }) => ({ name, icon, about, lost })).filter((o, i, all) => all.findIndex((x) => x.about === o.about) === i),
    rounds: game.data.rounds,
    theme: game.data.theme || {},
    ...(isTeacher(user) ? { recent: await recent(game) } : {}),
  };
}

// Учителю: останні партії між учнями й те, у чому помилялися.
async function recent(game) {
  const list = await Match.find({ game: game.key, status: { $in: ['playing', 'finished'] }, 'players.role': 'student' }).sort({ createdAt: -1 }).limit(60).lean();
  return list.map((m) => ({
    id: String(m._id), status: m.status, at: m.createdAt, mode: m.mode, round: m.state.round, winner: m.state.winner, reason: m.state.reason,
    players: m.players.map((p, i) => {
      const { shots, hits, mistakes } = m.state.sides[i].stats;
      const top = Object.entries(mistakes).sort((a, b) => b[1] - a[1])[0];
      return { ...label(p), shots, hits, score: game.engine.score(game.data, m.state.sides[1 - i]), mistake: top ? top[0] : '' };
    }),
  }));
}

async function create(user, { game: key, mode, pace, bot }) {
  const game = gameOf(key);
  if (!PACES.includes(pace)) throw fail(400, 'Оберіть час на раунд');
  if (bot !== undefined && bot !== null && !game.engine.LEVELS.includes(bot)) throw fail(400, 'Оберіть рівень бота');
  const active = await activeOf(user, game.key);
  if (active) return view(active, user);
  return view(await open(user, game, { mode, pace, bot: bot || null }), user);
}

async function open(user, game, { mode, pace, bot, invited = null }) {
  const doc = { game: game.key, school: user.school || '', mode, pace, bot, invited, players: [person(user)], state: game.engine.create(game.data, { mode }) };
  if (bot) Object.assign(doc, { status: 'playing', code: 'bot', players: [...doc.players, { userId: null, name: 'Бот', role: 'bot' }] }, moved({ ...doc, state: { ...doc.state, phase: '' } }, doc.state));
  for (let i = 0; i < 20; i += 1) {
    try { return await Match.create({ ...doc, code: bot ? 'bot' : String(1000 + Math.floor(Math.random() * 9000)) }); } catch (err) { if (err.code !== 11000) throw err; }
  }
  throw fail(503, 'Забагато відкритих ігор. Спробуйте за хвилину.');
}

async function join(user, { game: key, id, code }) {
  const game = gameOf(key);
  const filter = { game: game.key, status: 'waiting' };
  if (id) {
    if (!/^[a-f\d]{24}$/i.test(String(id))) throw fail(404, 'Гру не знайдено');
    filter._id = String(id);
  } else {
    if (!/^\d{4}$/.test(String(code ?? '').trim())) throw fail(400, 'Код гри — чотири цифри');
    filter.code = String(code).trim();
  }
  const match = await Match.findOne(filter);
  // Грають учні однієї школи; учитель може зіграти з будь-ким.
  const allowed = match && (match.school === (user.school || '') || isTeacher(user) || match.players[0].role === 'admin') && (!match.invited || match.invited === user.id);
  if (!allowed) throw fail(404, id ? 'Цю гру вже почали без вас або скасували' : 'Гри з таким кодом немає');
  if (seat(match, user) >= 0) return view(match, user);
  const active = await activeOf(user, game.key);
  if (active?.status === 'playing') throw fail(409, 'Спершу закінчіть свою поточну гру');
  const next = await mutate(match, (m) => {
    if (m.status !== 'waiting') throw fail(409, 'Цю гру вже почали без вас або скасували');
    return { players: [...m.players.map((p) => p.toObject?.() ?? p), person(user)], status: 'playing', deadline: timer(m) };
  });
  if (active) await Match.deleteOne({ _id: active._id, status: 'waiting' });
  return view(next, user);
}

async function poll(user, id, rev) {
  let match = await load(id, user);
  if (match.status === 'waiting') await Match.updateOne({ _id: match._id }, { $set: { seenAt: new Date() } });
  match = await settle(match);
  if (match.rev === rev) return { same: true, rev, left: match.deadline && !match.bot ? Math.max(0, match.deadline.getTime() - Date.now()) : null };
  return view(match, user);
}

// round — раунд, на який дивиться гравець: наказ, що запізнився, не потрапить у наступний раунд.
async function act(user, id, round, action) {
  const match = await settle(await load(id, user));
  const me = seat(match, user);
  const next = await mutate(match, (m) => {
    if (m.status !== 'playing') throw fail(409, m.status === 'waiting' ? 'Суперник ще не приєднався' : 'Гру вже закінчено');
    if (m.state.round !== round) throw fail(409, 'Час вийшов: почався наступний раунд');
    const { engine, data } = gameOf(m.game);
    return moved(m, engine.act(data, m.state, me, action));
  });
  return view(next, user);
}

async function cancel(user, id) {
  const { deletedCount } = await Match.deleteOne({ _id: (await load(id, user))._id, status: 'waiting' });
  if (!deletedCount) throw fail(409, 'Суперник уже приєднався');
  return { ok: true };
}

// Реванш: перший, хто натиснув, створює нову гру, другий до неї приєднується.
async function rematch(user, id) {
  const match = await load(id, user);
  const game = gameOf(match.game);
  if (match.status !== 'finished') throw fail(409, 'Гру ще не закінчено');
  const active = await activeOf(user, game.key);
  if (active && String(active._id) !== match.next) return view(active, user);
  if (match.next) {
    const next = await Match.findById(match.next);
    if (next && seat(next, user) >= 0) return view(next, user);
    if (next?.status === 'waiting') return join(user, { game: match.game, id: match.next });
  }
  const other = match.players[1 - seat(match, user)];
  const fresh = await open(user, game, { mode: match.mode, pace: match.pace, bot: match.bot, invited: match.bot ? null : other.userId });
  if (!match.bot) {
    const saved = await Match.updateOne({ _id: match._id, next: match.next }, { $set: { next: String(fresh._id) }, $inc: { rev: 1 } });
    // Обоє натиснули одночасно: лишається гра того, хто встиг першим.
    if (!saved.modifiedCount) {
      await Match.deleteOne({ _id: fresh._id });
      const { next } = await Match.findById(match._id);
      return join(user, { game: match.game, id: next });
    }
  }
  return view(fresh, user);
}

async function housekeeping() {
  const ago = (ms) => new Date(Date.now() - ms);
  await Match.deleteMany({ status: 'waiting', seenAt: { $lt: ago(10 * 60_000) } });
  await Match.deleteMany({ status: 'playing', updatedAt: { $lt: ago(86400_000) } });
  await Match.deleteMany({ status: 'finished', finishedAt: { $lt: ago(KEEP_DAYS * 86400_000) } });
  // Обоє закрили сторінку: дограти нікому, тож час рахує сервер.
  const stuck = await Match.find({ status: 'playing', bot: null, deadline: { $lt: ago(GRACE) } }).limit(100);
  for (const match of stuck) await settle(match);
}

module.exports = { lobby, create, join, poll, act, cancel, rematch, housekeeping };
