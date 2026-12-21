const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const routes = require('./routes');

const PORT = Number(process.env.PORT) || 3000;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/codelab';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', Number(process.env.TRUST_PROXY || 1));

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'same-origin');
  next();
});

app.get('/api/health', (req, res) => res.json({ ok: mongoose.connection.readyState === 1 }));
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, routes);

// Python у браузері: файли Pyodide з версією в адресі — кешуємо надовго.
const PYODIDE_DIR = path.dirname(require.resolve('pyodide/package.json'));
const PYODIDE_VERSION = require('pyodide/package.json').version;
const PYODIDE_FILES = new Set(['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']);
app.get(`/pyodide/${PYODIDE_VERSION}/:file`, (req, res) => {
  if (!PYODIDE_FILES.has(req.params.file)) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  if (req.params.file.endsWith('.mjs')) res.type('text/javascript');
  return res.sendFile(path.join(PYODIDE_DIR, req.params.file));
});
app.get('/pyodide-version.js', (req, res) => {
  res.type('text/javascript').set('Cache-Control', 'no-cache');
  res.send(`self.PYODIDE_PATH = 'pyodide/${PYODIDE_VERSION}/';\n`);
});

app.use(express.static(path.join(__dirname, '../public'), {
  setHeaders: (res) => res.set('Cache-Control', 'no-cache'),
}));

async function start() {
  await mongoose.connect(MONGO_URI);
  console.log('[DB] Підключено до MongoDB');
  app.listen(PORT, () => console.log(`[SERVER] Python-майстерня на http://localhost:${PORT}`));
}

if (require.main === module) {
  start().catch((err) => {
    console.error('[SERVER]', err);
    process.exit(1);
  });
}

module.exports = app;
