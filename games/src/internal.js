// Внутрішній API для бекенда сайту. Слухає окремий порт (3001), який nginx назовні не відкриває,
// тож дістатися до нього можна лише з мережі Docker.
const express = require('express');
const Run = require('./models/Run');
const Match = require('./models/Match');
const runs = require('./runs');
const { catalog } = require('./registry');

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

const ah = (fn) => (req, res) => fn(req, res).catch((err) => {
  if (!err.status) console.error('[INTERNAL]', err);
  res.status(err.status || 500).json({ error: err.message });
});

app.get('/games', (req, res) => res.json({ games: catalog() }));

app.post('/runs', ah(async (req, res) => {
  const { user, game, ref } = req.body || {};
  if (!user?.id || !ref) throw runs.fail(400, 'Потрібні user і ref');
  const run = await runs.startAssigned(user, game, String(ref));
  res.json({ id: String(run._id), status: run.status });
}));

app.get('/runs/by-ref/:ref', ah(async (req, res) => {
  const run = await Run.findOne({ ref: req.params.ref }).lean();
  if (!run) throw runs.fail(404, 'Гру не знайдено');
  res.json({ id: String(run._id), game: run.game, status: run.status, step: run.step, startedAt: run.createdAt, finishedAt: run.finishedAt, result: run.result });
}));

// Найкращі результати вільної гри (для золота в арені).
app.get('/best/:userId', ah(async (req, res) => {
  const best = await Run.aggregate([
    { $match: { userId: req.params.userId, ref: null, status: 'finished' } },
    { $group: { _id: '$game', percent: { $max: '$percent' }, at: { $max: '$finishedAt' } } },
  ]);
  const info = new Map(catalog().map((g) => [g.key, g]));
  res.json({ best: best.filter((b) => info.has(b._id)).map((b) => ({ game: b._id, title: info.get(b._id).title, subject: info.get(b._id).subject, percent: b.percent, at: b.at })) });
}));

// Роботу, завдання чи учня видалено на сайті.
app.post('/runs/delete', ah(async (req, res) => {
  const refs = Array.isArray(req.body?.refs) ? req.body.refs.map(String) : [];
  const filter = req.body?.user ? { userId: String(req.body.user) } : { ref: { $in: refs } };
  const { deletedCount } = await Run.deleteMany(filter);
  if (req.body?.user) await Match.deleteMany({ 'players.userId': String(req.body.user) });
  res.json({ deleted: deletedCount });
}));

module.exports = app;
