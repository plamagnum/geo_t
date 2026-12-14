const express = require('express');
const bcrypt = require('bcryptjs');
const User = require('../models/User');
const { signToken, requireAuth } = require('../middleware/auth');
const { logEvent, touchUser } = require('../services/events');
const { ssoEnabled, verifyTicket, LOGIN_URL, SITE_URL } = require('../services/geo');

const router = express.Router();

// Налаштування для клієнта: чи вхід лише через сайт уроків.
router.get('/config', (req, res) => {
  res.json({ sso: ssoEnabled(), loginUrl: LOGIN_URL, siteUrl: SITE_URL });
});

// Нікнейм для нового персонажа з логіна на сайті; якщо зайнятий — з номером.
async function freeUsername(login) {
  const base = String(login || 'player').replace(/\s+/g, '').slice(0, 24).padEnd(3, '_');
  if (!(await User.exists({ username: base }))) return base;
  for (let n = 2; n < 1000; n += 1) {
    const name = `${base.slice(0, 20)}_${n}`;
    if (!(await User.exists({ username: name }))) return name;
  }
  return `${base.slice(0, 15)}_${Date.now().toString(36)}`;
}

// Вхід через сайт уроків: квиток → власний токен арени. Персонаж створюється під час першого входу.
router.post('/sso', async (req, res) => {
  if (!ssoEnabled()) return res.status(404).json({ error: 'Вхід через сайт уроків вимкнено' });
  let ticket;
  try {
    ticket = verifyTicket(req.body.ticket);
  } catch (err) {
    return res.status(401).json({ error: 'Посилання для входу недійсне або застаріло. Відкрийте арену з сайту ще раз.' });
  }
  try {
    const role = ticket.role === 'admin' ? 'admin' : 'player';
    let user = await User.findOne({ geoUserId: ticket.sub });
    // Учитель отримує адміністратора арени з тим самим логіном, якщо той ще не прив'язаний.
    if (!user && role === 'admin') {
      user = await User.findOne({ username: ticket.login, role: 'admin', geoUserId: { $exists: false } });
    }
    if (!user) {
      user = new User({ username: await freeUsername(ticket.login), passwordHash: '!sso', role });
      user.recalcVitals(true);
    }
    user.geoUserId = ticket.sub;
    user.role = role;
    user.realName = String(ticket.name || '').slice(0, 120);
    user.className = ticket.grade ? `${ticket.grade}${ticket.classLetter ? `-${ticket.classLetter}` : ''}` : '';
    const isNew = user.isNew;
    await user.save();
    await user.populateGear();
    logEvent(req, user, isNew ? 'register' : 'sso', { details: user.className ? `${user.realName}, ${user.className}` : user.realName });
    touchUser(req, user, true);
    return res.json({ token: signToken(user), user: user.toSafeJSON() });
  } catch (err) {
    return res.status(500).json({ error: 'Помилка входу', details: err.message });
  }
});

// Спрощена реєстрація: лише логін та пароль
router.post('/register', async (req, res) => {
  try {
    if (ssoEnabled()) {
      return res.status(403).json({ error: 'Персонаж створюється сам під час входу через сайт уроків' });
    }
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');

    if (username.length < 3 || username.length > 24) {
      return res.status(400).json({ error: 'Нікнейм має містити від 3 до 24 символів' });
    }
    if (password.length < 4) {
      return res.status(400).json({ error: 'Пароль має містити щонайменше 4 символи' });
    }

    const existing = await User.findOne({ username });
    if (existing) {
      return res.status(409).json({ error: 'Персонаж із таким нікнеймом уже існує' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = new User({
      username,
      passwordHash,
      role: 'player',
    });
    user.recalcVitals(true);
    await user.save();
    await user.populateGear();

    const token = signToken(user);
    logEvent(req, user, 'register');
    touchUser(req, user, true);
    return res.status(201).json({ token, user: user.toSafeJSON() });
  } catch (err) {
    return res.status(500).json({ error: 'Помилка реєстрації', details: err.message });
  }
});

// Вхід
router.post('/login', async (req, res) => {
  try {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');

    const user = await User.findOne({ username });
    if (!user) {
      return res.status(401).json({ error: 'Невірний нікнейм або пароль' });
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({ error: 'Невірний нікнейм або пароль' });
    }
    // З входом через сайт уроків паролем входить лише адміністратор (запасний вхід).
    if (ssoEnabled() && user.role !== 'admin') {
      return res.status(403).json({ error: 'Учні входять в арену через сайт уроків' });
    }

    await user.populateGear();
    const token = signToken(user);
    logEvent(req, user, 'login');
    touchUser(req, user, true);
    return res.json({ token, user: user.toSafeJSON() });
  } catch (err) {
    return res.status(500).json({ error: 'Помилка входу', details: err.message });
  }
});

// Профіль поточного гравця
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user.toSafeJSON() });
});

module.exports = router;
