const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const routes = require('./routes');
const internal = require('./internal');
const { games } = require('./registry');
const { housekeeping } = require('./runs');
const matches = require('./matches');

const PORT = Number(process.env.PORT) || 3000;
const INTERNAL_PORT = Number(process.env.INTERNAL_PORT) || 3001;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/games';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', Number(process.env.TRUST_PROXY || 1));

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'same-origin');
  next();
});

app.get('/api/health', (req, res) => res.json({ ok: mongoose.connection.readyState === 1, games: games.size }));
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, routes);

// Готові HTML-ігри. CSP sandbox ізолює сторінку, навіть якщо відкрити її окремою вкладкою:
// вона не має доступу до кук і сховища сайту, а default-src закриває мережу.
app.get('/page/:key', (req, res) => {
  const game = games.get(req.params.key);
  if (game?.engine.key !== 'page') return res.status(404).type('text').send('Гру не знайдено');
  res.set('Cache-Control', 'no-cache');
  res.set('Content-Security-Policy', "sandbox allow-scripts allow-pointer-lock; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; frame-ancestors 'self'");
  return res.type('html').send(game.data);
});

// Малюнки гри. Лише зображення: дані з правильними відповідями назовні не віддаються.
app.get('/library/:key/:file', (req, res) => {
  const game = games.get(req.params.key);
  if (!game || !/^[\w-]+\.(svg|png|jpg|webp)$/.test(req.params.file)) return res.status(404).end();
  res.set('Cache-Control', 'no-cache');
  res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  if (Object.hasOwn(game.images, req.params.file)) return res.type('svg').send(game.images[req.params.file]);
  return res.sendFile(req.params.file, { root: game.dir }, (err) => { if (err && !res.headersSent) res.status(404).end(); });
});

app.use(express.static(path.join(__dirname, '../public'), {
  setHeaders: (res) => res.set('Cache-Control', 'no-cache'),
}));

async function start() {
  await mongoose.connect(MONGO_URI);
  console.log('[DB] Підключено до MongoDB');
  app.listen(PORT, () => console.log(`[SERVER] Ігри (${games.size}) на http://localhost:${PORT}`));
  internal.listen(INTERNAL_PORT, () => console.log(`[SERVER] Внутрішній API на порту ${INTERNAL_PORT}`));
  const tidy = () => Promise.all([housekeeping(), matches.housekeeping()]).catch((err) => console.error('[ПРИБИРАННЯ]', err.message));
  tidy();
  setInterval(tidy, 60_000).unref();
}

if (require.main === module) {
  start().catch((err) => {
    console.error('[SERVER]', err);
    process.exit(1);
  });
}

module.exports = app;
