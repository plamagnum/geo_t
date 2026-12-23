const express = require('express');
const Run = require('./models/Run');
const runs = require('./runs');
const matches = require('./matches');
const { catalog } = require('./registry');
const { requireUser, requireTeacher } = require('./auth');

const router = express.Router();
router.use(express.json({ limit: '16kb' }));
router.use(requireUser);

const ah = (fn) => (req, res) => fn(req, res).catch((err) => {
  if (!err.status) console.error('[API]', err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Щось пішло не так. Спробуйте ще раз.' });
});

// Каталог з моїми результатами.
router.get('/catalog', ah(async (req, res) => {
  const mine = await Run.aggregate([
    { $match: { userId: req.user.id } },
    { $group: { _id: '$game', best: { $max: '$percent' }, plays: { $sum: { $cond: [{ $eq: ['$status', 'finished'] }, 1, 0] } }, open: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'playing'] }, { $eq: ['$ref', null] }] }, 1, 0] } } } },
  ]);
  const byGame = new Map(mine.map((m) => [m._id, { best: m.best, plays: m.plays, open: m.open > 0 }]));
  res.json({ games: catalog().map((g) => ({ ...g, mine: byGame.get(g.key) || null })) });
}));

router.get('/games/:key', ah(async (req, res) => {
  const game = catalog().find((g) => g.key === req.params.key);
  if (!game) throw runs.fail(404, 'Гру не знайдено');
  res.json({ game, user: req.user });
}));

router.post('/runs', ah(async (req, res) => {
  const run = await runs.startFree(req.user, req.body?.game, { fresh: req.body?.fresh === true });
  res.status(201).json(runs.view(run));
}));

router.get('/runs/:id', ah(async (req, res) => {
  res.json(runs.view(await runs.load(req.params.id, req.user)));
}));

router.post('/runs/:id/act', ah(async (req, res) => {
  const run = await runs.load(req.params.id, req.user);
  if (run.userId !== req.user.id) throw runs.fail(403, 'Це гра іншого учня');
  const next = await runs.act(run, req.body?.step, req.body?.action);
  const mark = await runs.notify(next);
  res.json(runs.view(next, { mark }));
}));

// Дуелі: партія на двох. Браузер раз на кілька секунд питає стан; rev — остання версія, яку він бачив.
router.get('/duels', ah(async (req, res) => {
  res.json(await matches.lobby(req.user, req.query.game));
}));
router.post('/duels', ah(async (req, res) => {
  res.status(201).json(await matches.create(req.user, req.body || {}));
}));
router.post('/duels/join', ah(async (req, res) => {
  res.json(await matches.join(req.user, req.body || {}));
}));
router.get('/duels/:id', ah(async (req, res) => {
  res.json(await matches.poll(req.user, req.params.id, Number(req.query.rev)));
}));
router.post('/duels/:id/act', ah(async (req, res) => {
  res.json(await matches.act(req.user, req.params.id, req.body?.round, req.body?.action));
}));
router.post('/duels/:id/cancel', ah(async (req, res) => {
  res.json(await matches.cancel(req.user, req.params.id));
}));
router.post('/duels/:id/rematch', ah(async (req, res) => {
  res.status(201).json(await matches.rematch(req.user, req.params.id));
}));

// Рекорди: найкращий результат кожного учня. Учень бачить гравців своєї школи, учитель — усіх.
router.get('/games/:key/records', ah(async (req, res) => {
  const filter = { game: String(req.params.key), status: 'finished', role: 'student' };
  if (req.user.role !== 'admin') filter.school = req.user.school;
  const rows = await Run.aggregate([
    { $match: filter },
    { $sort: { percent: -1, finishedAt: 1 } },
    { $group: { _id: '$userId', name: { $first: '$name' }, grade: { $first: '$grade' }, classLetter: { $first: '$classLetter' }, percent: { $first: '$percent' }, at: { $first: '$finishedAt' } } },
    { $sort: { percent: -1, at: 1 } },
    { $limit: 10 },
  ]);
  res.json({ rows: rows.map((r) => ({ name: r.name, grade: r.grade, classLetter: r.classLetter, percent: r.percent, me: r._id === req.user.id })) });
}));

// Учителю: учні й рішення, у яких помиляються найчастіше.
router.get('/teacher/stats', requireTeacher, ah(async (req, res) => {
  const game = String(req.query.game || '');
  const filter = { game, role: 'student' };
  if (req.query.grade) filter.grade = Number(req.query.grade);
  if (req.query.letter) filter.classLetter = String(req.query.letter);
  if (req.query.school) filter.school = String(req.query.school);
  const [list, classes] = await Promise.all([
    Run.find(filter).select('userId name grade classLetter ref status percent result finishedAt createdAt').sort({ createdAt: 1 }).limit(5000).lean(),
    Run.aggregate([{ $match: { game, role: 'student', grade: { $ne: null } } }, { $group: { _id: { grade: '$grade', letter: '$classLetter' } } }, { $sort: { '_id.grade': 1, '_id.letter': 1 } }]),
  ]);
  const students = new Map();
  const decisions = new Map();
  for (const run of list) {
    if (!students.has(run.userId)) students.set(run.userId, { userId: run.userId, name: run.name, grade: run.grade, classLetter: run.classLetter, plays: 0, playing: 0, best: null, first: null, ending: '', lastAt: null });
    const s = students.get(run.userId);
    if (run.status !== 'finished') { s.playing += 1; continue; }
    // Помилки рахуємо з першого проходження: далі учень уже читав пояснення.
    if (!s.plays) {
      s.first = run.percent;
      for (const a of run.result?.answers || []) {
        if (!decisions.has(a.scene)) decisions.set(a.scene, { scene: a.scene, title: a.title, question: a.question, total: 0, right: 0, wrong: {} });
        const d = decisions.get(a.scene);
        d.total += 1;
        if (a.right) d.right += 1;
        else d.wrong[a.mistake || a.picked] = (d.wrong[a.mistake || a.picked] || 0) + 1;
      }
    }
    s.plays += 1;
    s.lastAt = run.finishedAt;
    if (s.best === null || run.percent > s.best) { s.best = run.percent; s.ending = run.result?.ending || ''; }
  }
  res.json({
    students: [...students.values()].sort((a, b) => (a.grade - b.grade) || a.classLetter.localeCompare(b.classLetter, 'uk') || a.name.localeCompare(b.name, 'uk')),
    decisions: [...decisions.values()]
      .map(({ wrong, ...d }) => ({ ...d, percent: Math.round((d.right / d.total) * 100), wrong: Object.entries(wrong).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([text, count]) => ({ text, count })) }))
      .sort((a, b) => a.percent - b.percent),
    classes: classes.map((c) => c._id),
  });
}));

module.exports = router;
