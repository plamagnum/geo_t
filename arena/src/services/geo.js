const jwt = require('jsonwebtoken');

// Зв'язок із сайтом «Мої уроки» (geo_t).
//  - Вхід: сайт видає квиток (JWT на 60 с, підписаний спільним секретом GEO_SHARED_SECRET),
//    арена перевіряє його й видає власний токен. Окремий пароль в арені не потрібен.
//  - Нагороди: арена запитує в сайту найкращі оцінки учня (внутрішній API, той самий секрет)
//    і нараховує золото й досвід за кожне завдання.
const SECRET = process.env.GEO_SHARED_SECRET || '';
const API_URL = (process.env.GEO_API_URL || '').replace(/\/+$/, '');
const LOGIN_URL = process.env.GEO_LOGIN_URL || '/go/arena';
const SITE_URL = process.env.GEO_SITE_URL || '/';

const ssoEnabled = () => SECRET.length >= 32;

// Квиток одноразовий: використані jti пам'ятаємо, доки квиток не прострочиться.
const usedTickets = new Map();
function rememberTicket(jti, exp) {
  const now = Date.now();
  for (const [key, until] of usedTickets) if (until < now) usedTickets.delete(key);
  if (usedTickets.has(jti)) return false;
  usedTickets.set(jti, exp * 1000);
  return true;
}

function verifyTicket(ticket) {
  const payload = jwt.verify(String(ticket || ''), SECRET, { algorithms: ['HS256'], audience: 'arena', issuer: 'geo' });
  if (!payload.sub || !payload.jti || !rememberTicket(payload.jti, payload.exp)) {
    throw new Error('Квиток уже використано');
  }
  return payload;
}

async function fetchProgress(geoUserId) {
  if (!API_URL) throw new Error('GEO_API_URL не задано');
  const res = await fetch(`${API_URL}/api/internal/arena/progress/${encodeURIComponent(geoUserId)}`, {
    headers: { Authorization: `Bearer ${SECRET}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`Сайт уроків відповів ${res.status}`);
  return res.json();
}

// Нагорода за оцінку (12-бальна шкала). За оцінки нижче 4 нагороди немає.
// Для порівняння: перемога над першим ботом дає 40 XP і 25 золота.
const MIN_MARK = 4;
function rewardFor(mark) {
  if (!Number.isFinite(mark) || mark < MIN_MARK) return { gold: 0, xp: 0 };
  return { gold: mark * 5, xp: mark * 10 };
}

module.exports = { ssoEnabled, verifyTicket, fetchProgress, rewardFor, MIN_MARK, LOGIN_URL, SITE_URL };
