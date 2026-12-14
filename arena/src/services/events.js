const ArenaEvent = require('../models/ArenaEvent');
const User = require('../models/User');

// IP (з урахуванням TRUST_PROXY) і браузер того, хто надіслав запит.
function clientOf(req) {
  if (!req) return { ip: '', ua: '' };
  return {
    ip: String(req.ip || '').replace(/^::ffff:/, '').slice(0, 64),
    ua: String((req.get && req.get('user-agent')) || '').slice(0, 400),
  };
}

// Запис події. req — запит того, хто діяв (для другого учасника PvP — null, без IP).
// Помилка запису не повинна ламати гру.
function logEvent(req, user, type, data = {}) {
  if (!user) return Promise.resolve();
  const { ip, ua } = clientOf(req);
  return ArenaEvent.create({
    user: user._id || user,
    username: user.username || '',
    type,
    result: data.result || '',
    gold: Math.round(Number(data.gold) || 0),
    xp: Math.round(Number(data.xp) || 0),
    item: data.item ? { id: data.item._id || null, name: data.item.name || '', slot: data.item.slot || '' } : undefined,
    details: String(data.details || '').slice(0, 300),
    ip,
    ua,
  }).catch((err) => console.error('[EVENTS]', err.message));
}

// Остання активність гравця: оновлюємо не частіше ніж раз на 2 хвилини.
async function touchUser(req, user, force = false) {
  if (!user) return;
  const now = Date.now();
  if (!force && user.lastSeenAt && now - user.lastSeenAt.getTime() < 120000) return;
  const { ip, ua } = clientOf(req);
  user.lastSeenAt = new Date(now);
  await User.updateOne({ _id: user._id }, { $set: { lastSeenAt: user.lastSeenAt, lastIp: ip, lastUa: ua } }, { timestamps: false })
    .catch((err) => console.error('[EVENTS]', err.message));
}

const RETENTION_DAYS = Math.max(1, Number(process.env.LOG_RETENTION_DAYS || 180));

// IP-адреси й браузери — персональні дані: у старих подіях їх стираємо, саму подію (золото, бій) лишаємо.
async function cleanupEvents(days = RETENTION_DAYS) {
  const cutoff = new Date(Date.now() - days * 86400000);
  const [events, users] = await Promise.all([
    ArenaEvent.updateMany({ createdAt: { $lt: cutoff }, $or: [{ ip: { $ne: '' } }, { ua: { $ne: '' } }] }, { $set: { ip: '', ua: '' } }),
    User.updateMany({ lastSeenAt: { $lt: cutoff }, lastIp: { $nin: ['', null] } }, { $set: { lastIp: '', lastUa: '' } }, { timestamps: false }),
  ]);
  return { events: events.modifiedCount, users: users.modifiedCount };
}

function startEventsCleanup() {
  const run = () => cleanupEvents().catch((err) => console.error('[EVENTS] Очищення:', err.message));
  run();
  setInterval(run, 6 * 3600000).unref();
}

module.exports = { clientOf, logEvent, touchUser, cleanupEvents, startEventsCleanup, RETENTION_DAYS };
