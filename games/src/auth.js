// Вхід через сайт уроків: ігри відкриваються на тому самому домені (/games/),
// тож браузер надсилає cookie сайту. Сервер питає сайт, хто це (GET /api/auth/me).
const SITE_API = (process.env.GEO_API_URL || 'http://backend:3000').replace(/\/$/, '');
const COOKIE = 'geo_token';
const CACHE_MS = 60 * 1000;
const cache = new Map();

function tokenOf(req) {
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE) return v.join('=');
  }
  return null;
}

async function siteUser(req) {
  const token = tokenOf(req);
  if (!token) return null;
  const hit = cache.get(token);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.user;
  const res = await fetch(`${SITE_API}/api/auth/me`, { headers: { cookie: `${COOKIE}=${token}` } });
  if (!res.ok) throw new Error(`сайт відповів ${res.status}`);
  const data = await res.json();
  const user = data.user && data.user.active !== false
    ? {
        id: String(data.user.id),
        name: data.user.name || data.user.login || '',
        role: data.user.role === 'admin' ? 'admin' : 'student',
        grade: data.user.grade ?? null,
        classLetter: data.user.classLetter || '',
        school: data.user.school ? String(data.user.school._id || data.user.school.id || data.user.school) : '',
      }
    : null;
  if (cache.size > 2000) cache.clear();
  cache.set(token, { user, at: Date.now() });
  return user;
}

async function requireUser(req, res, next) {
  try {
    const user = await siteUser(req);
    if (!user) return res.status(401).json({ error: 'Увійдіть на сайті уроків', loginUrl: process.env.GEO_LOGIN_URL || '/login' });
    req.user = user;
    return next();
  } catch (err) {
    console.error('[AUTH]', err.message);
    return res.status(502).json({ error: 'Сайт уроків зараз недоступний. Спробуйте за хвилину.' });
  }
}

function requireTeacher(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ error: 'Лише для вчителя' });
  return next();
}

module.exports = { siteUser, requireUser, requireTeacher, tokenOf };
