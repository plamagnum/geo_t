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

// Запит до внутрішнього API сайту. Помилка має status і текст від сайту (для 403/404).
async function geoRequest(path, { method = 'GET', body } = {}) {
  if (!API_URL) throw new Error('GEO_API_URL не задано');
  const res = await fetch(`${API_URL}/api/internal/arena${path}`, {
    method,
    headers: { Authorization: `Bearer ${SECRET}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Сайт уроків відповів ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

const fetchProgress = (geoUserId) => geoRequest(`/progress/${encodeURIComponent(geoUserId)}`);

// Запитання за золото: учитель вибирає їх на сайті, там же перевіряються відповіді.
const fetchQuiz = (geoUserId, skip = '') =>
  geoRequest(`/quiz/${encodeURIComponent(geoUserId)}${skip ? `?skip=${encodeURIComponent(skip)}` : ''}`);
const answerQuiz = (geoUserId, questionId, answer) =>
  geoRequest(`/quiz/${encodeURIComponent(geoUserId)}/${encodeURIComponent(questionId)}`, { method: 'POST', body: { answer } });

// Нагорода за оцінку (12-бальна шкала). За оцінки нижче 4 нагороди немає.
// Для порівняння: перемога над першим ботом дає 40 XP і 25 золота.
const MIN_MARK = 4;
// scale — частка нагороди (сайт надсилає 0,5 за вільні ігри, видані не як завдання).
function rewardFor(mark, scale = 1) {
  if (!Number.isFinite(mark) || mark < MIN_MARK) return { gold: 0, xp: 0 };
  const k = scale > 0 && scale <= 1 ? scale : 1;
  return { gold: Math.round(mark * 5 * k), xp: Math.round(mark * 10 * k) };
}

module.exports = { ssoEnabled, verifyTicket, fetchProgress, fetchQuiz, answerQuiz, rewardFor, MIN_MARK, LOGIN_URL, SITE_URL };
