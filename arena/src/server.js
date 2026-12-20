require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const { connectDB } = require('./config/db');
const { seedInitialData } = require('./services/seed');
const { startEventsCleanup } = require('./services/events');
const authRoutes = require('./routes/auth');
const gameRoutes = require('./routes/game');
const shopRoutes = require('./routes/shop');
const pvpRoutes = require('./routes/pvp');
const groupRoutes = require('./routes/group');
const adminRoutes = require('./routes/admin');
const studyRoutes = require('./routes/study');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
// Справжня IP-адреса гравця для статистики. Перед ареною nginx контейнера сайту, на сервері ще й
// nginx сервера; обидва в приватних мережах Docker, тож за замовчуванням довіряємо приватним адресам.
// TRUST_PROXY можна задати явно (число проксі або список мереж, як у Express).
const trustProxy = process.env.TRUST_PROXY;
app.set('trust proxy', trustProxy ? (/^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy) : 'loopback, linklocal, uniquelocal');

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'combats-arena' });
});

app.use('/api/auth', authRoutes);
app.use('/api/game', gameRoutes);
app.use('/api/shop', shopRoutes);
app.use('/api/pvp', pvpRoutes);
app.use('/api/group', groupRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/study', studyRoutes);

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// На сервері (NODE_ENV=production) не запускаємося зі стандартними секретами.
function checkProductionSecrets() {
  if (process.env.NODE_ENV !== 'production') return;
  const missing = ['JWT_SECRET', 'ADMIN_PASSWORD'].filter((name) => !process.env[name]);
  if (missing.length > 0) {
    console.error(`[FATAL] Задайте змінні середовища: ${missing.join(', ')}`);
    process.exit(1);
  }
  const shared = process.env.GEO_SHARED_SECRET || '';
  if (shared && shared.length < 32) {
    console.error('[FATAL] GEO_SHARED_SECRET має містити щонайменше 32 символи');
    process.exit(1);
  }
}

async function start() {
  checkProductionSecrets();
  try {
    await connectDB();
    await seedInitialData();
    startEventsCleanup();
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`[SERVER] Combats Arena запущено на http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('[FATAL] Не вдалося запустити сервер:', err);
    process.exit(1);
  }
}

start();
