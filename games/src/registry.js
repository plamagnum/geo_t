// Бібліотека ігор: кожна тека library/<ключ>/ з файлом game.json — окрема гра.
// Гра з помилкою в даних не потрапляє в каталог (решта працює), а помилка — у журналі сервера.
const fs = require('fs');
const path = require('path');
const engines = require('./engines');

const LIBRARY = path.join(__dirname, '../library');
const KEY = /^[a-z0-9_-]{1,40}$/;

function loadGame(dir) {
  const key = path.basename(dir);
  const errors = [];
  if (!KEY.test(key)) errors.push('назва теки: латинські літери, цифри, - і _');
  const info = JSON.parse(fs.readFileSync(path.join(dir, 'game.json'), 'utf8'));
  for (const field of ['title', 'icon', 'description', 'engine']) if (!info[field]) errors.push(`game.json: немає поля ${field}`);
  const engine = Object.hasOwn(engines, info.engine) ? engines[info.engine] : null;
  if (!engine) return { game: null, errors: [...errors, `game.json: немає рушія «${info.engine}»`] };
  const raw = fs.readFileSync(path.join(dir, engine.file), 'utf8');
  const data = engine.file.endsWith('.json') ? JSON.parse(raw) : raw;
  errors.push(...engine.validate(data));
  const images = errors.length || !engine.images ? {} : engine.images(data);
  return { game: { key, dir, info, engine, data, images }, errors };
}

function loadLibrary(root = LIBRARY) {
  const games = new Map();
  const errors = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    try {
      const loaded = loadGame(path.join(root, entry.name));
      if (loaded.errors.length) errors.push(...loaded.errors.map((e) => `${entry.name}: ${e}`));
      else games.set(entry.name, loaded.game);
    } catch (err) {
      errors.push(`${entry.name}: ${err.message}`);
    }
  }
  const sorted = [...games.values()].sort((a, b) => (a.info.order ?? 100) - (b.info.order ?? 100) || a.info.title.localeCompare(b.info.title, 'uk'));
  return { games: new Map(sorted.map((g) => [g.key, g])), errors };
}

const { games, errors } = loadLibrary();
errors.forEach((e) => console.error('[ГРИ]', e));

const describe = (g) => ({
  key: g.key,
  title: g.info.title,
  icon: g.info.icon,
  description: g.info.description,
  subject: g.info.subject || '',
  grades: g.info.grades || [],
  topics: g.info.topics || [],
  minutes: g.info.minutes || null,
  engine: g.engine.key,
  graded: g.engine.graded,
});

module.exports = { games, errors, describe, loadLibrary, catalog: () => [...games.values()].map(describe) };
