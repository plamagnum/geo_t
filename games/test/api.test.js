// API модуля разом зі справжньою MongoDB і підставним сайтом уроків.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const mongoose = require('mongoose');

const USERS = {
  ann: { id: 'u1', name: 'Анна', role: 'student', grade: 6, classLetter: 'А', school: 's1', active: true },
  bob: { id: 'u2', name: 'Богдан', role: 'student', grade: 6, classLetter: 'Б', school: 's1', active: true },
  eva: { id: 'u3', name: 'Єва', role: 'student', grade: 7, classLetter: 'А', school: 's2', active: true },
  boss: { id: 'u9', name: 'Учитель', role: 'admin', active: true },
};
const site = { notified: [], down: false };
const siteServer = http.createServer((req, res) => {
  const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.url === '/api/auth/me') return send(200, { user: USERS[(req.headers.cookie || '').replace('geo_token=', '')] || null });
  if (req.url === '/api/internal/games/finished') {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    return req.on('end', () => { if (site.down) return send(503, {}); site.notified.push(JSON.parse(raw).submission); return send(200, { mark: 12 }); });
  }
  return send(404, {});
});

let base; let inner; let runs; let quest; const servers = [siteServer];
const listen = (app) => new Promise((ok) => { const s = app.listen(0, () => ok(s)); servers.push(s); });
const url = (s) => `http://127.0.0.1:${s.address().port}`;

before(async () => {
  await new Promise((ok) => { siteServer.listen(0, ok); });
  process.env.GEO_API_URL = url(siteServer);
  const app = require('../src/server');
  runs = require('../src/runs');
  quest = require('../src/registry').games.get('volcano').data;
  await mongoose.connect(process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/games_test');
  await mongoose.connection.dropDatabase();
  await require('../src/models/Run').init();
  base = url(await listen(app));
  inner = url(await listen(require('../src/internal')));
});
after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
  servers.forEach((s) => { s.closeAllConnections(); s.close(); });
});

async function call(who, path, body, root = base) {
  const res = await fetch(root + path, { method: body ? 'POST' : 'GET', headers: { ...(who ? { cookie: `geo_token=${who}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
}
// Грає до кінця; wrong — у скількох перших рішеннях помилитися.
async function playOut(who, run, wrong = 0) {
  let cur = run;
  let left = wrong;
  while (cur.status === 'playing') {
    const scene = quest.scenes[cur.view.scene.id];
    let choice = cur.view.scene.choices[0].id;
    if (scene.question) {
      choice = left > 0 ? scene.choices.findIndex((c) => !c.right) : scene.choices.findIndex((c) => c.right);
      left -= 1;
    }
    const res = await call(who, `/api/runs/${cur.id}/act`, { step: cur.view.step, action: { choice } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    cur = res.body;
  }
  return cur;
}

test('без входу — 401 з адресою входу', async () => {
  assert.equal((await call(null, '/api/catalog')).status, 401);
});

test('вільна гра: продовження, хід лише раз, чужа гра закрита, рекорди своєї школи', async () => {
  const first = (await call('ann', '/api/runs', { game: 'volcano' })).body;
  assert.equal((await call('ann', '/api/runs', { game: 'volcano' })).body.id, first.id, 'незавершена гра продовжується');
  assert.ok(!('answers' in first.view));
  const act = { step: 0, action: { choice: 0 } };
  const twice = await Promise.all([call('ann', `/api/runs/${first.id}/act`, act), call('ann', `/api/runs/${first.id}/act`, act)]);
  assert.deepEqual(twice.map((r) => r.status).sort(), [200, 409], 'подвійний клік — один хід');
  assert.equal((await call('bob', `/api/runs/${first.id}`)).status, 404);
  assert.equal((await call('bob', `/api/runs/${first.id}/act`, { step: 1, action: { choice: 0 } })).status, 404);
  assert.equal((await call('boss', `/api/runs/${first.id}`)).status, 200, 'учитель може подивитися');
  assert.equal((await call('boss', `/api/runs/${first.id}/act`, { step: 1, action: { choice: 0 } })).status, 403);

  const done = await playOut('ann', (await call('ann', `/api/runs/${first.id}`)).body);
  assert.deepEqual([done.percent, done.view.scene.ending, done.mark, done.view.answers.length], [100, 'win', null, 10]);
  assert.equal((await call('ann', `/api/runs/${first.id}/act`, { step: done.view.step, action: { choice: 0 } })).status, 409);
  await playOut('bob', (await call('bob', '/api/runs', { game: 'volcano' })).body, 2);
  await playOut('eva', (await call('eva', '/api/runs', { game: 'volcano' })).body, 1);
  await playOut('boss', (await call('boss', '/api/runs', { game: 'volcano' })).body);
  assert.deepEqual((await call('ann', '/api/games/volcano/records')).body.rows.map((r) => [r.name, r.percent, r.me]), [['Анна', 100, true], ['Богдан', 80, false]]);
  assert.equal((await call('boss', '/api/games/volcano/records')).body.rows.length, 3);
  assert.deepEqual(site.notified, [], 'про вільну гру сайт не сповіщаємо');
  assert.deepEqual((await call('ann', '/api/catalog')).body.games.find((g) => g.key === 'volcano').mine, { best: 100, plays: 1, open: false });
});

test('статистика — лише вчителю; рахує перше проходження', async () => {
  assert.equal((await call('ann', '/api/teacher/stats?game=volcano')).status, 403);
  const all = (await call('boss', '/api/teacher/stats?game=volcano')).body;
  assert.equal(all.students.length, 3);
  const pack = all.decisions.find((d) => d.scene === 'pack');
  assert.deepEqual([pack.total, pack.right, pack.wrong.reduce((n, w) => n + w.count, 0)], [3, 1, 2]);
  assert.equal((await call('boss', '/api/teacher/stats?game=volcano&grade=6&letter=%D0%91')).body.students.length, 1);
});

test('завдання: одна гра на роботу, сайт дізнається про завершення, навіть якщо був недоступний', async () => {
  const user = USERS.ann;
  const start = () => call(null, '/runs', { user, game: 'volcano', ref: 'sub1' }, inner);
  const [a, b] = await Promise.all([start(), start()]);
  assert.equal(a.body.id, b.body.id);
  const run = (await call('ann', `/api/runs/${a.body.id}`)).body;
  assert.equal(run.assigned, true);
  assert.notEqual((await call('ann', '/api/runs', { game: 'volcano' })).body.id, run.id, 'вільна гра не чіпає завдання');
  site.down = true;
  const done = await playOut('ann', run, 1);
  assert.deepEqual([done.percent, done.mark], [90, null]);
  site.down = false;
  await runs.housekeeping();
  await runs.housekeeping();
  assert.deepEqual(site.notified, ['sub1']);
  const res = (await call(null, '/runs/by-ref/sub1', undefined, inner)).body;
  assert.deepEqual([res.status, res.result.percent, res.result.right], ['finished', 90, 9]);
  const again = await call(null, '/runs', { user, game: 'volcano', ref: 'sub2' }, inner);
  assert.equal((await playOut('ann', (await call('ann', `/api/runs/${again.body.id}`)).body)).mark, 12);
  assert.equal((await call(null, '/runs/delete', { refs: ['sub1', 'sub2'] }, inner)).body.deleted, 2);
  assert.equal((await call(null, '/runs/by-ref/sub1', undefined, inner)).status, 404);
  assert.deepEqual((await call(null, '/best/u2', undefined, inner)).body.best.map((x) => [x.game, x.percent]), [['volcano', 80]]);
});

test('HTML-гра ізольована; дані з відповідями й внутрішній API назовні не доступні', async () => {
  const page = await fetch(`${base}/page/kepler9`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /^sandbox allow-scripts allow-pointer-lock; default-src 'none'/);
  assert.equal((await call('ann', '/api/runs', { game: 'kepler9' })).status, 400);
  assert.equal((await fetch(`${base}/library/volcano/profile.svg`)).status, 200);
  for (const path of ['/library/volcano/quest.json', '/library/volcano/..%2Fvolcano%2Fquest.json', '/library/kepler9/page.html', '/page/volcano', '/runs/by-ref/sub1', '/internal/games', '/library/nope/a.svg', '/library/volcano/none.svg']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
});

test('гармата: карту будує сервер, помилки для вчителя рахуються за видом, а не за числами', async () => {
  const map = await fetch(`${base}/library/cannon-fort/map-yar.svg`);
  assert.deepEqual([map.status, map.headers.get('content-type').split(';')[0]], [200, 'image/svg+xml']);
  assert.match(await map.text(), /^<svg/);
  assert.equal((await fetch(`${base}/library/cannon-sea/world.svg`)).status, 200);
  for (const file of ['cannon.json', 'constructor.svg', 'map-nema.svg']) assert.equal((await fetch(`${base}/library/cannon-fort/${file}`)).status, 404);

  let run = (await call('ann', '/api/runs', { game: 'cannon-sea' })).body;
  const act = async (action) => { const r = await call('ann', `/api/runs/${run.id}/act`, { step: run.view.step, action }); if (r.status === 200) run = r.body; return r; };
  await act({ type: 'next' });
  const bad = await act({ type: 'fire', lat: 'сто', lon: 5, ns: 'N', ew: 'E' });
  assert.deepEqual([bad.status, bad.body.error], [400, 'Введіть число: широта']);
  // Полюс не буває правильною відповіддю: усі постріли мимо, гра доходить до кінця з нулем.
  while (run.status === 'playing') await act(run.view.phase === 'aim' ? { type: 'fire', lat: 90, lon: 0, ns: 'N', ew: 'E' } : { type: 'next' });
  assert.deepEqual([run.percent, run.view.ending.kind, run.view.answers.length], [0, 'lose', 11]);
  const { decisions } = (await call('boss', '/api/teacher/stats?game=cannon-sea')).body;
  assert.deepEqual(decisions.map((d) => d.total).sort(), [2, 3, 3, 3]);
  assert.ok(decisions.flatMap((d) => d.wrong).every((w) => !/\d/.test(w.text)));
});

test('термінал: файл справи не віддається, пароль не потрапляє в базу й відповіді', async () => {
  assert.equal((await fetch(`${base}/library/hacker/case.json`)).status, 404);
  const run = (await call('ann', '/api/runs', { game: 'hacker' })).body;
  const r = await call('ann', `/api/runs/${run.id}/act`, { step: 0, action: { type: 'cmd', line: 'passwd o.koval Taiemnyi-parol-77' } });
  assert.equal(r.status, 200);
  assert.ok(!JSON.stringify(r.body).includes('Taiemnyi'));
  assert.equal((await call('ann', `/api/runs/${run.id}/act`, { step: 1, action: { type: 'cmd', line: { $gt: '' } } })).status, 400);
});

test('дуель: виклик, код, одночасні ходи, час, реванш', async () => {
  const Match = require('../src/models/Match');
  const matches = require('../src/matches');
  await Match.init();
  const G = { game: 'two-forts' };
  const host = { ...G, mode: 'xy', pace: 120 };
  assert.equal((await call('ann', '/api/duels', { ...host, pace: 5 })).status, 400);
  assert.equal((await call('ann', '/api/duels', { ...G, pace: 60, mode: 'nema' })).status, 400);
  assert.equal((await call('ann', '/api/duels', { ...host, bot: 'constructor' })).status, 400);
  assert.equal((await call('ann', '/api/runs', G)).status, 400, 'звичайного проходження в дуелі немає');
  const made = (await call('ann', '/api/duels', host)).body;
  assert.deepEqual([made.status, made.view, /^\d{4}$/.test(made.code)], ['waiting', null, true]);
  assert.equal((await call('ann', '/api/duels', host)).body.id, made.id, 'другий виклик не створюється');

  // Виклик видно лише своїй школі й учителю; чужий за кодом не приєднається.
  const open = async (who) => (await call(who, '/api/duels?game=two-forts')).body.open.length;
  assert.deepEqual([await open('ann'), await open('bob'), await open('eva'), await open('boss')], [0, 1, 0, 1]);
  assert.equal((await call('eva', '/api/duels/join', { ...G, code: made.code })).status, 404);
  assert.equal((await call('bob', '/api/duels/join', { ...G, code: { $gt: '' } })).status, 400);
  assert.equal((await call('bob', `/api/duels/${made.id}`)).status, 404, 'чужу гру не підгледіти');
  const joined = (await call('bob', '/api/duels/join', { ...G, code: made.code })).body;
  assert.deepEqual([joined.status, joined.me.name, joined.foe.name, joined.view.phase], ['playing', 'Богдан', 'Анна', 'placing']);
  assert.equal((await call('boss', '/api/duels/join', { ...G, id: made.id })).status, 404);
  assert.equal((await call('ann', `/api/duels/${made.id}/cancel`, {})).status, 409);

  // Обидва натискають одночасно: жоден хід не губиться.
  const act = (who, round, action, id = made.id) => call(who, `/api/duels/${id}/act`, { round, action });
  const both = await Promise.all(['ann', 'bob'].map((w) => act(w, 0, { type: 'ready' })));
  assert.deepEqual(both.map((r) => r.status), [200, 200]);
  const state = async (who, rev) => (await call(who, `/api/duels/${made.id}?rev=${rev ?? -1}`)).body;
  let cur = await state('ann');
  assert.deepEqual([cur.view.phase, cur.view.round], ['battle', 1]);
  assert.ok(cur.left > 110_000);
  assert.equal((await state('ann', cur.rev)).same, true);
  await Promise.all(['ann', 'bob'].map((w) => act(w, 1, { type: 'order', shots: [], camp: { type: 'scout' } })));
  cur = await state('bob');
  assert.equal(cur.view.round, 2);
  assert.match(cur.view.report.camp, /Розвідники/);
  assert.equal((await act('ann', 1, { type: 'order', shots: [] })).status, 409, 'запізнілий наказ не потрапляє в новий раунд');

  // Анна мовчить два раунди — технічна поразка.
  for (const round of [2, 3]) {
    assert.equal((await act('bob', round, { type: 'order', shots: [], camp: null })).status, 200);
    await Match.updateOne({ _id: made.id }, { $set: { deadline: new Date(Date.now() - 10_000) } });
    cur = await state('bob');
  }
  assert.deepEqual([cur.status, cur.view.result.win, cur.view.result.reason], ['finished', true, 'away']);
  assert.deepEqual((await call('bob', '/api/duels?game=two-forts')).body.record, { games: 1, won: 1 });

  const again = await Promise.all(['ann', 'bob'].map((w) => call(w, `/api/duels/${made.id}/rematch`, {})));
  assert.ok(again.every((r) => r.status === 201 || r.status === 200), JSON.stringify(again.map((r) => r.body.error)));
  assert.equal(await Match.countDocuments({ status: { $ne: 'finished' } }), 1);
  const next = await Match.findOne({ status: { $ne: 'finished' } });
  if (next.status === 'waiting') await call(next.players[0].userId === 'u1' ? 'bob' : 'ann', `/api/duels/${made.id}/rematch`, {});
  assert.equal((await Match.findById(next._id)).status, 'playing');
  await act('ann', 0, { type: 'surrender' }, String(next._id));

  const list = (await call('boss', '/api/duels?game=two-forts')).body.recent;
  assert.deepEqual([list.length, list[0].players.length], [2, 2]);
  assert.equal((await call('ann', '/api/duels?game=two-forts')).body.recent, undefined);

  // Учителя з каталогу дуель не цікавить як завдання.
  assert.equal((await call('ann', '/api/catalog')).body.games.find((g) => g.key === 'two-forts').graded, false);
  await call(null, '/runs/delete', { user: 'u1' }, inner);
  assert.equal(await Match.countDocuments({ 'players.userId': 'u1' }), 0);
  await matches.housekeeping();
});

test('дуель з ботом: бот відповідає одразу, гра доходить до кінця', async () => {
  let m = (await call('eva', '/api/duels', { game: 'two-forts', mode: 'plain', pace: 60, bot: 'training' })).body;
  assert.deepEqual([m.status, m.foe.bot, m.bot, m.view.foeReady], ['playing', true, 'training', true]);
  const act = async (action) => { const r = await call('eva', `/api/duels/${m.id}/act`, { round: m.view.round, action }); assert.equal(r.status, 200, JSON.stringify(r.body)); m = r.body; };
  await act({ type: 'ready' });
  for (let i = 0; m.status === 'playing'; i += 1) { assert.ok(i < 20); await act({ type: 'order', shots: [{ gun: m.view.guns[0].key, a: '4,5', b: '2' }].slice(0, m.view.powder.value), camp: null }); }
  assert.equal(m.view.result.win, false);
  assert.equal((await call('eva', `/api/duels/${m.id}/rematch`, {})).body.status, 'playing');
});
